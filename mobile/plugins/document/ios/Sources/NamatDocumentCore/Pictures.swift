import Foundation
import ImageIO
import UniformTypeIdentifiers

/// Pictures for the page, which shows JPEG, PNG and WebP.
public enum Pictures {
    /// The picture, written anew into `folder` with nothing but its pixels: where it was taken, with which camera and
    /// when stays behind, and the way the camera was held is applied to the pixels. A PNG stays a PNG and keeps its
    /// transparency, as does a WebP, which the system cannot write and becomes a PNG; all else becomes JPEG.
    public static func forPage(_ source: URL, in folder: URL) throws -> URL {
        let unreadable = DocumentError(.unreadable, "The picture cannot be read")
        guard let picture = CGImageSourceCreateWithURL(source as CFURL, nil),
              let identifier = CGImageSourceGetType(picture), let type = UTType(identifier as String),
              let properties = CGImageSourceCopyPropertiesAtIndex(picture, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int,
              let height = properties[kCGImagePropertyPixelHeight] as? Int else {
            throw unreadable
        }
        // The full size, with the turning applied: what ImageIO calls a thumbnail is any size one asks for.
        let options = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: max(width, height)
        ] as CFDictionary
        guard let pixels = CGImageSourceCreateThumbnailAtIndex(picture, 0, options) else { throw unreadable }

        let png = type == .png || type == .webP
        let stem = source.deletingPathExtension().lastPathComponent
        let target = folder.appendingPathComponent(FileNames.safe("\(stem).\(png ? "png" : "jpg")", fallback: "picture"))
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        } catch {
            throw DocumentError.from(error)
        }
        let kind = (png ? UTType.png : UTType.jpeg).identifier as CFString
        guard let destination = CGImageDestinationCreateWithURL(target as CFURL, kind, 1, nil) else {
            throw DocumentError(.failed, "A picture file cannot be made")
        }
        let quality = [kCGImageDestinationLossyCompressionQuality: 0.92] as CFDictionary
        CGImageDestinationAddImage(destination, pixels, png ? nil : quality)
        guard CGImageDestinationFinalize(destination) else {
            throw DocumentError(.failed, "The picture cannot be written")
        }
        return target
    }
}
