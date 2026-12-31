import CryptoKit
import Foundation

/// Small texts that must outlive the web view's storage: signatures, settings. One file for each key.
public struct Kept {
    public static let largestValue = 1_048_576
    private let folder: URL

    public init(folder: URL) {
        self.folder = folder
    }

    /// The key is the page's and may be any text, so the file is named by its hash.
    private func file(_ key: String) -> URL {
        folder.appendingPathComponent(SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined())
    }

    /// `nil` removes the text. The old one stays when the new one cannot be written.
    public func keep(_ key: String, _ value: String?) throws {
        do {
            guard let value = value else {
                if FileManager.default.fileExists(atPath: file(key).path) {
                    try FileManager.default.removeItem(at: file(key))
                }
                return
            }
            let data = Data(value.utf8)
            guard data.count <= Kept.largestValue else {
                throw DocumentError(.failed, "A kept text may have \(Kept.largestValue) bytes at most")
            }
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try data.write(to: file(key), options: .atomic)
        } catch {
            throw DocumentError.from(error)
        }
    }

    public func kept(_ key: String) throws -> String? {
        guard FileManager.default.fileExists(atPath: file(key).path) else { return nil }
        do {
            return String(decoding: try Data(contentsOf: file(key)), as: UTF8.self)
        } catch {
            throw DocumentError.from(error, otherwise: .unreadable)
        }
    }
}
