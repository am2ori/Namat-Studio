import Foundation

public enum Replace {
    /// Puts a copy of `source` in place of `target` in one step. On any failure, also when the app is killed, `target`
    /// keeps its old content. `beforeSwap` runs when the new content is complete and the old one still in place.
    public static func atomically(_ target: URL, with source: URL, beforeSwap: (() throws -> Void)? = nil) throws {
        let manager = FileManager.default
        // A folder of the system for exactly this purpose, on the same volume as the target, which may be on another one.
        let work = try manager.url(for: .itemReplacementDirectory, in: .userDomainMask,
                                   appropriateFor: target, create: true)
        defer { try? manager.removeItem(at: work) }
        try Space.require(try AppFiles.size(of: source), at: work)
        let fresh = work.appendingPathComponent(target.lastPathComponent)
        try manager.copyItem(at: source, to: fresh)
        try beforeSwap?()
        _ = try manager.replaceItemAt(target, withItemAt: fresh)
    }
}
