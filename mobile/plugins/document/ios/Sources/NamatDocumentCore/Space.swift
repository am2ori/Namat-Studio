import Foundation

/// Whether there is room, asked before anything is written. Several copies of one document live side by side.
public enum Space {
    /// Left free beyond what is written.
    public static let margin = 200 << 20

    /// Free bytes on the volume of a folder, nil when the system does not say. Replaced by tests.
    public static var free: (URL) -> Int? = { folder in
        let keys: Set<URLResourceKey> = [.volumeAvailableCapacityForImportantUsageKey, .volumeAvailableCapacityKey]
        guard let values = try? folder.resourceValues(forKeys: keys) else { return nil }
        if let important = values.volumeAvailableCapacityForImportantUsage, important > 0 { return Int(important) }
        return values.volumeAvailableCapacity
    }

    public static func require(_ bytes: Int, at folder: URL) throws {
        if let free = free(folder), free - margin < bytes {
            throw DocumentError(.noSpace, "There is no room for \(bytes) bytes and \(margin >> 20) MB more")
        }
    }
}
