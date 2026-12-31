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

    /// What all drafts together may take.
    public static var mostBytes = 500 << 20

    /// Replaces the draft of this id. Without `content` only `meta` is replaced, and there must be a draft. Nothing of
    /// another draft is ever dropped to make room.
    public func keep(id: String, meta: String, content: URL?, now: Date = Date()) throws {
        let manager = FileManager.default
        let target = root.appendingPathComponent(Drafts.folderName(id), isDirectory: true)
        let info = Info(id: id, meta: meta, changedAt: Int64(now.timeIntervalSince1970 * 1000))
        guard let content = content else {
            guard manager.fileExists(atPath: target.appendingPathComponent(Drafts.contentName).path) else {
                throw DocumentError(.noContent, "There is no draft of this document yet")
            }
            try Space.require(meta.utf8.count, at: root)
            try JSONEncoder().encode(info).write(to: target.appendingPathComponent(Drafts.infoName), options: .atomic)
            return
        }
        let size = try AppFiles.size(of: content)
        let others = try list().filter { $0.id != id }.reduce(0) { $0 + $1.size }
        guard others + size <= Drafts.mostBytes else {
            throw DocumentError(.noSpace, "The drafts would take more than \(Drafts.mostBytes >> 20) MB")
        }
        let fresh = root.appendingPathComponent(".new-" + UUID().uuidString, isDirectory: true)
        defer { try? manager.removeItem(at: fresh) }
        try Space.require(size, at: root)
        try manager.createDirectory(at: fresh, withIntermediateDirectories: true)
        try manager.copyItem(at: content, to: fresh.appendingPathComponent(Drafts.contentName))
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
