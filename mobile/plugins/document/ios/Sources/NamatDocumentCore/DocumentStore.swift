import Foundation

/// A document as the page gets it. `folder` and `file` say where the app's copy for the page is.
public struct DocumentInfo: Equatable {
    public let ref: String
    public let name: String
    public let size: Int
    public let folder: String
    public let file: String
    public let canOverwrite: Bool
    public let isLasting: Bool
    /// Of the content of the copy, hex.
    public let sha256: String
}

/// Opening, finding again and saving documents that stay where they are. Used on one serial queue only.
public final class DocumentStore {
    private let files: AppFiles
    private let registry: Registry
    /// The very URLs the system gave in this run, which carry the permission to use them.
    private var session: [String: URL] = [:]
    private struct Copy {
        /// The page has not said yet that it has this document, which arrived by itself.
        var awaitsReceipt: Bool
        /// The page has let go of it meanwhile.
        var released = false
    }

    /// The folders of the copies this store made and still has.
    private var copies: [String: Copy] = [:]

    public init(files: AppFiles) {
        self.files = files
        self.registry = Registry(file: files.registry)
    }

    // MARK: - Opening

    /// `inPlace`: the URL is the document itself and not a copy made for this app.
    /// `arrived`: it was sent to the app, and its copy stays until the page has said it has it.
    /// `coming` is told the name before the first byte is read: a file of a cloud may have to be fetched first.
    public func open(_ url: URL, inPlace: Bool, arrived: Bool = false,
                     coming: ((String) -> Void)? = nil) throws -> DocumentInfo {
        coming?(url.lastPathComponent)
        let accessing = url.startAccessingSecurityScopedResource()
        defer { if accessing { url.stopAccessingSecurityScopedResource() } }
        do {
            let info = try coordinatedRead(url) { current -> DocumentInfo in
                let name = current.lastPathComponent
                let copy = try files.makeOpenCopy(of: current, name: name)
                let ref = inPlace ? remember(current, scoped: url, name: name) : (ref: UUID().uuidString, lasting: false)
                return try describe(ref: ref.ref, name: name, copy: copy,
                                    canOverwrite: inPlace && isWritable(current), isLasting: ref.lasting)
            }
            if arrived { copies[info.folder]?.awaitsReceipt = true }
            if !inPlace { removeIfOurs(url) }
            return info
        } catch {
            throw DocumentError.from(error, otherwise: .unreadable)
        }
    }

    /// nil: the document is not there any more.
    public func reopen(_ ref: String) throws -> DocumentInfo? {
        guard let url = locate(ref) else { return nil }
        let accessing = url.startAccessingSecurityScopedResource()
        defer { if accessing { url.stopAccessingSecurityScopedResource() } }
        do {
            return try coordinatedRead(url) { current -> DocumentInfo? in
                let name = current.lastPathComponent
                let copy = try files.makeOpenCopy(of: current, name: name)
                refresh(ref, at: current, scoped: url, name: name)
                return try describe(ref: ref, name: name, copy: copy, canOverwrite: isWritable(current), isLasting: true)
            }
        } catch {
            if isMissing(error) { return nil }
            throw DocumentError.from(error, otherwise: .unreadable)
        }
    }

    /// Registers the place where the system's dialog put a document that came from `stage`.
    public func adopt(_ destination: URL, stage: URL) throws -> DocumentInfo {
        let accessing = destination.startAccessingSecurityScopedResource()
        defer { if accessing { destination.stopAccessingSecurityScopedResource() } }
        do {
            let name = destination.lastPathComponent
            let copy = try files.makeOpenCopy(of: stage, name: name)
            let ref = remember(destination, scoped: destination, name: name)
            return try describe(ref: ref.ref, name: name, copy: copy,
                                canOverwrite: isWritable(destination), isLasting: ref.lasting)
        } catch {
            throw DocumentError.from(error)
        }
    }

    /// A picture for the page. It is the app's own copy and is not found again later.
    public func holdPicture(_ source: URL) throws -> (name: String, folder: String) {
        let folder = UUID().uuidString
        let directory = files.open.appendingPathComponent(folder, isDirectory: true)
        do {
            try Space.require(try AppFiles.size(of: source), at: files.root)
            let file = try Pictures.forPage(source, in: directory)
            copies[folder] = Copy(awaitsReceipt: false)
            return (file.lastPathComponent, folder)
        } catch {
            try? FileManager.default.removeItem(at: directory)
            throw DocumentError.from(error, otherwise: .unreadable)
        }
    }

    // MARK: - Saving

    /// nil: this document cannot be written. The old content is untouched whenever this does not return a document.
    public func overwrite(_ ref: String, with stage: URL, beforeSwap: (() throws -> Void)? = nil) throws -> DocumentInfo? {
        guard let url = locate(ref) else { return nil }
        let accessing = url.startAccessingSecurityScopedResource()
        defer { if accessing { url.stopAccessingSecurityScopedResource() } }
        guard FileManager.default.fileExists(atPath: url.path), isWritable(url) else { return nil }
        let name = url.lastPathComponent
        var copy: (folder: String, file: URL)?
        do {
            // The page's copy first: once the document is replaced, nothing may fail any more.
            copy = try files.makeOpenCopy(of: stage, name: name)
            let size = try AppFiles.size(of: copy!.file)
            let sha256 = try Digest.sha256(of: copy!.file)
            var coordination: NSError?
            var outcome: Result<Void, Error> = .success(())
            var written = url
            NSFileCoordinator().coordinate(writingItemAt: url, options: .forReplacing, error: &coordination) { current in
                written = current
                outcome = Result { try Replace.atomically(current, with: stage, beforeSwap: beforeSwap) }
            }
            if let coordination = coordination { throw coordination }
            try outcome.get()
            refresh(ref, at: written, scoped: url, name: name)
            copies[copy!.folder] = Copy(awaitsReceipt: false)
            return DocumentInfo(ref: ref, name: name, size: size, folder: copy!.folder,
                                file: copy!.file.lastPathComponent, canOverwrite: true,
                                isLasting: registry.entry(ref) != nil, sha256: sha256)
        } catch {
            if let copy = copy { try? FileManager.default.removeItem(at: files.open.appendingPathComponent(copy.folder)) }
            if DocumentError.isRefused(error as NSError) { return nil }
            throw DocumentError.from(error)
        }
    }

    /// The file of a copy the store made and still has, or nil.
    public func copy(at address: String, origin: URL) -> URL? {
        guard let folder = DocumentURL.openFolder(of: address, origin: origin), copies[folder] != nil,
              let url = URL(string: address), let file = DocumentURL.file(path: url.path, root: files.root),
              FileManager.default.fileExists(atPath: file.path) else { return nil }
        return file
    }

    // MARK: - Letting go

    /// The page is done with one copy. One whose receipt is still to come is only marked: a page that ends between the
    /// two must not lose the document. `false`: this is no copy of the store.
    @discardableResult
    public func release(folder: String) -> Bool {
        guard let copy = copies[folder] else { return false }
        if copy.awaitsReceipt {
            copies[folder]?.released = true
        } else {
            discard(folder: folder)
        }
        return true
    }

    /// The page has a document that arrived by itself. Without effect on other copies.
    public func received(folder: String) {
        guard let copy = copies[folder], copy.awaitsReceipt else { return }
        copies[folder]?.awaitsReceipt = false
        if copy.released { discard(folder: folder) }
    }

    public func discard(folder: String) {
        if copies.removeValue(forKey: folder) != nil {
            try? FileManager.default.removeItem(at: files.open.appendingPathComponent(folder))
        }
    }

    /// The page started anew. What the old one held it will never release, and with parts it may have held whole
    /// documents: they go. A copy that still awaits its receipt stays for the new page, which has let go of nothing.
    public func pageStarted() {
        for (folder, copy) in copies {
            if copy.awaitsReceipt {
                copies[folder]?.released = false
            } else {
                discard(folder: folder)
            }
        }
    }

    public func forget(_ refs: [String]?) throws {
        if let refs = refs {
            refs.forEach { session.removeValue(forKey: $0) }
        } else {
            session.removeAll()
        }
        do {
            try registry.forget(refs)
        } catch {
            throw DocumentError.from(error)
        }
    }

    // MARK: - Helpers

    /// The bookmark first: it follows a file that was renamed or moved. A file in the bin counts as gone.
    private func locate(_ ref: String) -> URL? {
        var found: URL?
        if let entry = registry.entry(ref) {
            var stale = false
            found = try? URL(resolvingBookmarkData: entry.bookmark, options: [], relativeTo: nil,
                             bookmarkDataIsStale: &stale)
        }
        guard let url = found ?? session[ref], !url.pathComponents.contains(".Trash") else { return nil }
        return url
    }

    private func remember(_ url: URL, scoped: URL, name: String) -> (ref: String, lasting: Bool) {
        // A document whose place cannot be kept can still be saved until the app ends.
        if let bookmark = try? url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil),
           let ref = try? registry.remember(.init(bookmark: bookmark, path: url.standardizedFileURL.path, name: name)) {
            session[ref] = scoped
            return (ref, true)
        }
        let ref = UUID().uuidString
        session[ref] = scoped
        return (ref, false)
    }

    private func refresh(_ ref: String, at url: URL, scoped: URL, name: String) {
        session[ref] = scoped
        if let bookmark = try? url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil) {
            try? registry.update(ref, .init(bookmark: bookmark, path: url.standardizedFileURL.path, name: name))
        }
    }

    private func describe(ref: String, name: String, copy: (folder: String, file: URL),
                          canOverwrite: Bool, isLasting: Bool) throws -> DocumentInfo {
        let size: Int
        let sha256: String
        do {
            size = try AppFiles.size(of: copy.file)
            sha256 = try Digest.sha256(of: copy.file)
        } catch {
            try? FileManager.default.removeItem(at: files.open.appendingPathComponent(copy.folder))
            throw error
        }
        copies[copy.folder] = Copy(awaitsReceipt: false)
        return DocumentInfo(ref: ref, name: name, size: size, folder: copy.folder, file: copy.file.lastPathComponent,
                            canOverwrite: canOverwrite, isLasting: isLasting, sha256: sha256)
    }

    private func isWritable(_ url: URL) -> Bool {
        var current = url
        current.removeAllCachedResourceValues()
        return (try? current.resourceValues(forKeys: [.isWritableKey]).isWritable) ?? false
    }

    private func isMissing(_ error: Error) -> Bool {
        let ns = error as NSError
        return (ns.domain == NSCocoaErrorDomain && (ns.code == NSFileNoSuchFileError || ns.code == NSFileReadNoSuchFileError))
            || (ns.domain == NSPOSIXErrorDomain && ns.code == Int(ENOENT))
    }

    /// Copies the system put into the app's own folders (Documents/Inbox, tmp) are removed once they are read.
    private func removeIfOurs(_ url: URL) {
        let home = URL(fileURLWithPath: NSHomeDirectory()).resolvingSymlinksInPath().path + "/"
        if url.resolvingSymlinksInPath().path.hasPrefix(home) {
            try? FileManager.default.removeItem(at: url)
        }
    }

    /// Coordinated, so that a file of a cloud that is not on the device yet is fetched first.
    private func coordinatedRead<T>(_ url: URL, _ read: (URL) throws -> T) throws -> T {
        var coordination: NSError?
        var outcome: Result<T, Error>?
        NSFileCoordinator().coordinate(readingItemAt: url, options: [], error: &coordination) { current in
            outcome = Result { try read(current) }
        }
        if let coordination = coordination { throw coordination }
        guard let result = outcome else { throw DocumentError(.unreadable, "The file could not be read") }
        return try result.get()
    }
}
