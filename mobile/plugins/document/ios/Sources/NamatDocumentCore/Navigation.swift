import Foundation

public enum Navigation {
    /// Whether going there gives the app a new page, which has nothing of what the old one had. A jump inside the page
    /// does not, and neither does a link that leads out of the app, which is not followed.
    public static func startsNewPage(to target: URL?, from current: URL?, isReload: Bool, origin: URL) -> Bool {
        guard let target = target, target.scheme == origin.scheme, target.host == origin.host else { return false }
        if isReload { return true }
        func document(_ url: URL?) -> String? {
            url.map { String($0.absoluteString.prefix { $0 != "#" }) }
        }
        // A jump inside the page keeps the address up to the "#" and has one.
        return !(target.fragment != nil && document(target) == document(current))
    }
}
