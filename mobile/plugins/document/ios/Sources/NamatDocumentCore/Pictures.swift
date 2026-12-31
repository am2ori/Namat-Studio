import Foundation
import ImageIO
import UniformTypeIdentifiers

/// Pictures for the page, which shows JPEG, PNG and WebP.
public enum Pictures {
    /// The picture as one of those kinds, in `folder`: as it is when it already is one (a PNG keeps its transparency),
    /// otherwise written as JPEG. What the camera noted about it, the way it was held above all, stays.
    public static func forPage(_ source: URL, in folder: URL) throws -> URL {
        let unreadable = DocumentError(.unreadable, "The picture cannot be read")
        guard let picture = CGImageSourceCreateWithURL(source as CFURL, nil),
              let identifier = CGImageSourceGetType(picture), let type = UTType(identifier as String) else {
            throw unreadable
        }
        let kept: [UTType: String] = [.jpeg: "jpg", .png: "png", .webP: "webp"]
        let stem = source.deletingPathExtension().lastPathComponent
        let target = folder.appendingPathComponent(FileNames.safe("\(stem).\(kept[type] ?? "jpg")", fallback: "picture"))
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            if kept[type] != nil {
                try FileManager.default.copyItem(at: source, to: target)
                return target
            }
        } catch {
            throw DocumentError.from(error)
        }
        guard let destination = CGImageDestinationCreateWithURL(target as CFURL, UTType.jpeg.identifier as CFString, 1, nil)
        else { throw DocumentError(.failed, "A JPEG file cannot be made") }
        let quality = [kCGImageDestinationLossyCompressionQuality: 0.92] as CFDictionary
        CGImageDestinationAddImageFromSource(destination, picture, 0, quality)
        guard CGImageDestinationFinalize(destination) else { throw unreadable }
        return target
    }
}
