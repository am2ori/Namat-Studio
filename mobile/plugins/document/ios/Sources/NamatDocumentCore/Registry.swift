import Foundation

/// Which files the app may find again: a `ref` for the page, and the system's bookmark behind it. Kept in a file of the
/// app that is left out of the backup, because a bookmark means nothing on another device.
public final class Registry {
    public struct Entry: Codable, Equatable {
        public var bookmark: Data
        /// Where the bookmark pointed when it was made. Only to give the same file the same ref again.
        public var path: String
        public var name: String

        public init(bookmark: Data, path: String, name: String) {
            self.bookmark = bookmark
            self.path = path
            self.name = name
        }
    }

    private let file: URL
    private var entries: [String: Entry]

    public init(file: URL) {
        self.file = file
        if let data = try? Data(contentsOf: file),
           let stored = try? JSONDecoder().decode([String: Entry].self, from: data) {
            entries = stored
        } else {
            entries = [:]
        }
    }

    public var refs: [String] { Array(entries.keys) }

    public func entry(_ ref: String) -> Entry? { entries[ref] }

    /// Returns the ref the path already has, or a new one.
    public func remember(_ entry: Entry) throws -> String {
        let ref = entries.first(where: { $0.value.path == entry.path })?.key ?? UUID().uuidString
        entries[ref] = entry
        try save()
        return ref
    }

    public func update(_ ref: String, _ entry: Entry) throws {
        entries[ref] = entry
        try save()
    }

    public func forget(_ refs: [String]?) throws {
        if let refs = refs {
            for ref in refs { entries.removeValue(forKey: ref) }
        } else {
            entries.removeAll()
        }
        try save()
    }

    private func save() throws {
        try JSONEncoder().encode(entries).write(to: file, options: .atomic)
    }
}
