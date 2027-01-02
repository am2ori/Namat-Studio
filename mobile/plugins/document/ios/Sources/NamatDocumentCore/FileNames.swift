import Foundation

public enum FileNames {
    /// A name that can be a file in one of our folders: no path parts, not empty, not too long for the file system.
    public static func safe(_ name: String, fallback: String = "Document.pdf") -> String {
        var cleaned = String(name.unicodeScalars.map { scalar -> Character in
            scalar == "/" || scalar == ":" || scalar.value < 32 || scalar.value == 127 ? "_" : Character(scalar)
        })
        while cleaned.hasPrefix(".") { cleaned.removeFirst() }
        cleaned = cleaned.trimmingCharacters(in: .whitespaces)
        if cleaned.isEmpty { return fallback }
        // The limit is 255 bytes of UTF-8, and Arabic letters take two each. The extension stays.
        let ext = (cleaned as NSString).pathExtension
        var stem = (cleaned as NSString).deletingPathExtension
        let suffix = ext.isEmpty || ext.utf8.count > 20 ? "" : "." + ext
        if suffix.isEmpty { stem = cleaned }
        while !stem.isEmpty && stem.utf8.count + suffix.utf8.count > 200 { stem.removeLast() }
        return stem + suffix
    }
}
