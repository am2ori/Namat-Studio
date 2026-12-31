import Foundation

/// The app's own folders. All of them are left out of the backup.
public struct AppFiles {
    public let root: URL

    public init(root: URL) {
        self.root = root
    }

    public var open: URL { root.appendingPathComponent("open", isDirectory: true) }
    public var stages: URL { root.appendingPathComponent("stages", isDirectory: true) }
    public var drafts: URL { root.appendingPathComponent("drafts", isDirectory: true) }
    public var outgoing: URL { root.appendingPathComponent("outgoing", isDirectory: true) }
    /// Stays from one run to the next.
    public var kept: URL { root.appendingPathComponent("kept", isDirectory: true) }
    public var registry: URL { root.appendingPathComponent("refs.json") }

    /// Called once when the app starts: copies, stages and shared files of the run before are of no use any more.
    public func prepare() throws {
        let manager = FileManager.default
        for folder in [open, stages, outgoing] { try? manager.removeItem(at: folder) }
        for folder in [root, open, stages, drafts, outgoing] {
            try manager.createDirectory(at: folder, withIntermediateDirectories: true)
        }
        try AppFiles.excludeFromBackup(root)
    }

    public static func excludeFromBackup(_ url: URL) throws {
        var folder = url
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try folder.setResourceValues(values)
    }

    public static func size(of url: URL) throws -> Int {
        // Read through the file and not from the cached resource values of the URL.
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        return Int(try handle.seekToEnd())
    }

    /// Copies a file into a new folder of its own. On APFS this shares the blocks, so it costs neither time nor memory.
    public func makeOpenCopy(of source: URL, name: String) throws -> (folder: String, file: URL) {
        let folder = UUID().uuidString
        let directory = open.appendingPathComponent(folder, isDirectory: true)
        let file = directory.appendingPathComponent(FileNames.safe(name))
        try Space.require(try AppFiles.size(of: source), at: root)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            try FileManager.default.copyItem(at: source, to: file)
        } catch {
            try? FileManager.default.removeItem(at: directory)
            throw error
        }
        return (folder, file)
    }
}
