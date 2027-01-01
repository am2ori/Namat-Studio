import Foundation

/// The codes of a rejected promise, as src/platform/nativeDocument.ts names them.
public struct DocumentError: Error, Equatable {
    public enum Code: String {
        case noSpace = "NO_SPACE"
        case noAccess = "NO_ACCESS"
        case unreadable = "UNREADABLE"
        case unknownStage = "UNKNOWN_STAGE"
        case noContent = "NO_CONTENT"
        case noCopy = "NO_COPY"
        case noPrinter = "NO_PRINTER"
        case failed = "FAILED"
    }

    public let code: Code
    public let message: String

    public init(_ code: Code, _ message: String) {
        self.code = code
        self.message = message
    }

    /// Which code a fault of the system has. `otherwise` is used when the fault says nothing about space or access.
    public static func from(_ error: Error, otherwise: Code = .failed) -> DocumentError {
        if let known = error as? DocumentError { return known }
        let ns = error as NSError
        let message = ns.localizedDescription
        if isOutOfSpace(ns) { return DocumentError(.noSpace, message) }
        if isRefused(ns) { return DocumentError(.noAccess, message) }
        return DocumentError(otherwise, message)
    }

    static func isOutOfSpace(_ error: NSError) -> Bool {
        matches(error, cocoa: [NSFileWriteOutOfSpaceError], posix: [ENOSPC, EDQUOT])
    }

    public static func isRefused(_ error: NSError) -> Bool {
        matches(error,
                cocoa: [NSFileReadNoPermissionError, NSFileWriteNoPermissionError, NSFileWriteVolumeReadOnlyError],
                posix: [EPERM, EACCES, EROFS])
    }

    private static func matches(_ error: NSError, cocoa: [Int], posix: [Int32]) -> Bool {
        if error.domain == NSCocoaErrorDomain && cocoa.contains(error.code) { return true }
        if error.domain == NSPOSIXErrorDomain && posix.contains(Int32(error.code)) { return true }
        if let under = error.userInfo[NSUnderlyingErrorKey] as? NSError {
            return matches(under, cocoa: cocoa, posix: posix)
        }
        return false
    }
}
