import CryptoKit
import Foundation

public enum Digest {
    /// SHA-256 of a file as hex, read in pieces.
    public static func sha256(of file: URL) throws -> String {
        let handle = try FileHandle(forReadingFrom: file)
        defer { try? handle.close() }
        var hash = SHA256()
        while let piece = try autoreleasepool(invoking: { try handle.read(upToCount: 1 << 20) }), !piece.isEmpty {
            hash.update(data: piece)
        }
        return hash.finalize().map { String(format: "%02x", $0) }.joined()
    }
}
