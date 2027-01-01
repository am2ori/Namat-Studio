import NamatDocumentCore
import UIKit

/// What lives as long as the app: its files and what was sent to it. The app hands it the documents from outside.
public final class NamatDocuments {
    public static let shared = NamatDocuments()

    /// All file work, one thing after the other and never on the main thread.
    let queue = DispatchQueue(label: "studio.namat.pdf.files", qos: .userInitiated)
    /// Drafts and kept texts, which touch no document: a page that starts while a save is at work reads them without
    /// waiting for it, and so can show what it knows. Never waits for `queue`.
    let notes = DispatchQueue(label: "studio.namat.pdf.notes", qos: .userInitiated)
    let files: AppFiles
    let store: DocumentStore
    let stages: Stages
    let drafts: Drafts
    let kept: Kept
    /// Main thread.
    var arrivals = Arrivals<DocumentInfo>()
    /// Main thread. Counts the pages: a new one after a reload or after the system ended the page's process.
    var page = 0
    weak var plugin: NamatDocumentPlugin?

    private init() {
        let manager = FileManager.default
        let support = manager.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        files = AppFiles(root: support.appendingPathComponent("Namat", isDirectory: true))
        do {
            try files.prepare()
        } catch {
            // Every function that needs the folders then fails with its own reason.
            NSLog("Namat: the app's folders could not be made: \(error)")
        }
        store = DocumentStore(files: files)
        stages = Stages(folder: files.stages)
        drafts = Drafts(root: files.drafts)
        kept = Kept(folder: files.kept)
        protectFromBackup()
    }

    /// The web view keeps the drawn signatures in its own storage, so that storage stays out of the backup too.
    public func protectFromBackup() {
        let library = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0]
        let webKit = library.appendingPathComponent("WebKit", isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: webKit, withIntermediateDirectories: true)
            try AppFiles.excludeFromBackup(webKit)
            try AppFiles.excludeFromBackup(files.root)
        } catch {
            NSLog("Namat: a folder could not be left out of the backup: \(error)")
        }
    }

    /// The light or dark the person chose in the app, as the page keeps it (src/mobile/keptChoices.ts), so that the
    /// window has it before the page is there. Nothing chosen: the system's.
    public func keptStyle() -> UIUserInterfaceStyle {
        switch notes.sync(execute: { try? kept.kept("namat_mobile_theme") }) {
        case "dark": return .dark
        case "light": return .light
        default: return .unspecified
        }
    }

    /// For the notes a debug build keeps for the tests: what the system handed to the app and its scene. Nothing otherwise.
    public static func note(_ message: @autoclosure () -> String) {
        TestHooks.trace(message())
    }

    /// Documents from "open in" and "share to", at the start of the app or while it runs.
    public func receive(_ items: [(url: URL, inPlace: Bool)]) {
        TestHooks.log("the system hands over \(items.count) address(es)")
        let items = items.filter { $0.url.isFileURL }
        if items.isEmpty { return }
        TestHooks.log("received \(items.count) file(s), in place: \(items.map { $0.inPlace })")
        let scoped = items.map(\.url).filter { $0.startAccessingSecurityScopedResource() }
        queue.async {
            defer { scoped.forEach { $0.stopAccessingSecurityScopedResource() } }
            var batch = Arrivals<DocumentInfo>.Batch()
            for item in items {
                do {
                    batch.documents.append(try self.store.open(item.url, inPlace: item.inPlace, arrived: true,
                                                              coming: self.announce))
                } catch {
                    NSLog("Namat: a file that was sent to the app cannot be read: \(error)")
                    batch.failed.append(item.url.lastPathComponent)
                }
            }
            DispatchQueue.main.async {
                // Kept until the page releases it, and for `takeWaiting` when the page does not listen.
                let listening = self.plugin?.hasListeners("documentsArrived") ?? false
                TestHooks.log("read \(batch.documents.count) file(s), failed \(batch.failed.count), listening: \(listening)")
                if let now = self.arrivals.add(batch, listening: listening) { self.plugin?.deliver(now) }
            }
        }
    }

    /// "documentComing", for a page that listens. It goes through the main thread before the answer does.
    func announce(_ name: String) {
        DispatchQueue.main.async {
            TestHooks.log("coming: a file")
            self.plugin?.notifyListeners("documentComing", data: ["name": name])
        }
    }

    /// A copy of a stage under the name another app or dialog should see.
    func outgoing(_ stage: URL, name: String) throws -> URL {
        let folder = files.outgoing.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let file = folder.appendingPathComponent(FileNames.safe(name))
        try FileManager.default.copyItem(at: stage, to: file)
        return file
    }
}
