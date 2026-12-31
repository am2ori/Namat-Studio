import CryptoKit
import Foundation

/// Unsaved edits. A draft is a folder with the content and what the page wrote beside it, and it is replaced as a whole.
public struct Drafts {
    public struct Draft: Equatable {
        public let id: String
        public let meta: String
        public let folder: String
        public let size: Int
        public let changedAt: Int64
    }

    private struct Info: Codable {
        let id: String
        let meta: String
        let changedAt: Int64
    }

    public static let contentName = "data"
    private static let infoName = "info.json"
    private let root: URL

    public init(root: URL) {
        self.root = root
    }

    /// The id is the page's and may be any text, so the folder is named by its hash.
    static func folderName(_ id: String) -> String {
        SHA256.hash(data: Data(id.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    public func keep(id: String, meta: String, content: URL, now: Date = Date()) throws {
        let manager = FileManager.default
        let target = root.appendingPathComponent(Drafts.folderName(id), isDirectory: true)
        let fresh = root.appendingPathComponent(".new-" + UUID().uuidString, isDirectory: true)
        defer { try? manager.removeItem(at: fresh) }
        try Space.require(try AppFiles.size(of: content), at: root)
        try manager.createDirectory(at: fresh, withIntermediateDirectories: true)
        try manager.copyItem(at: content, to: fresh.appendingPathComponent(Drafts.contentName))
        let info = Info(id: id, meta: meta, changedAt: Int64(now.timeIntervalSince1970 * 1000))
        try JSONEncoder().encode(info).write(to: fresh.appendingPathComponent(Drafts.infoName))
        if manager.fileExists(atPath: target.path) {
            _ = try manager.replaceItemAt(target, withItemAt: fresh)
        } else {
            try manager.moveItem(at: fresh, to: target)
        }
    }

    public func list() throws -> [Draft] {
        let manager = FileManager.default
        var drafts: [Draft] = []
        for folder in try manager.contentsOfDirectory(atPath: root.path) {
            let directory = root.appendingPathComponent(folder, isDirectory: true)
            if folder.hasPrefix(".") {
                try? manager.removeItem(at: directory) // left by a write that never finished
                continue
            }
            let data = try Data(contentsOf: directory.appendingPathComponent(Drafts.infoName))
            let info = try JSONDecoder().decode(Info.self, from: data)
            let size = try AppFiles.size(of: directory.appendingPathComponent(Drafts.contentName))
            drafts.append(Draft(id: info.id, meta: info.meta, folder: folder, size: size, changedAt: info.changedAt))
        }
        return drafts.sorted { $0.changedAt < $1.changedAt }
    }

    public func drop(ids: [String]) throws {
        for id in ids {
            let folder = root.appendingPathComponent(Drafts.folderName(id), isDirectory: true)
            if FileManager.default.fileExists(atPath: folder.path) {
                try FileManager.default.removeItem(at: folder)
            }
        }
    }
}
