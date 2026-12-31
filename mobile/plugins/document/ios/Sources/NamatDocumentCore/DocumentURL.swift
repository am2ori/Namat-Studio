import Foundation

/// The addresses under which the page reads files of the app: `capacitor://localhost/_namat_doc/<area>/<folder>/<name>`.
/// They are on the page's own origin, so its content security policy lets them through as it is.
public enum DocumentURL {
    public static let prefix = "/_namat_doc/"

    public enum Area: String, CaseIterable {
        case open
        case drafts
    }

    public static func make(origin: URL, area: Area, folder: String, name: String) -> String {
        var allowed = CharacterSet.urlPathAllowed
        allowed.remove(charactersIn: "/?#;%")
        let encoded = name.addingPercentEncoding(withAllowedCharacters: allowed) ?? "file"
        var base = origin.absoluteString
        while base.hasSuffix("/") { base.removeLast() }
        return base + prefix + area.rawValue + "/" + folder + "/" + encoded
    }

    /// The folder of a copy, when `address` is one that `make` gave for a copy of a document; nil for any other text.
    public static func openFolder(of address: String, origin: URL) -> String? {
        guard let url = URL(string: address), url.scheme == origin.scheme, url.host == origin.host,
              url.port == origin.port, url.query == nil, url.fragment == nil,
              file(path: url.path, root: URL(fileURLWithPath: "/")) != nil else { return nil }
        let parts = url.path.dropFirst(prefix.count).split(separator: "/")
        return parts[0] == Area.open.rawValue ? String(parts[1]) : nil
    }

    /// The file behind a decoded request path, or nil when the path is not one of ours. Nothing outside `root` comes out.
    public static func file(path: String, root: URL) -> URL? {
        guard path.hasPrefix(prefix) else { return nil }
        let parts = path.dropFirst(prefix.count).split(separator: "/", omittingEmptySubsequences: false).map(String.init)
        guard parts.count == 3, Area(rawValue: parts[0]) != nil else { return nil }
        guard parts.allSatisfy({ !$0.isEmpty && $0 != "." && $0 != ".." }) else { return nil }
        return root.appendingPathComponent(parts[0]).appendingPathComponent(parts[1]).appendingPathComponent(parts[2])
    }
}
