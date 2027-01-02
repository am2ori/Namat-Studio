/// The `Range` header of a request for part of a file (RFC 9110, one range only).
public struct ByteRange: Equatable {
    public let first: Int
    public let last: Int

    public var count: Int { last - first + 1 }

    public enum Answer: Equatable {
        /// No range, or one in a form that is not understood: the whole file.
        case whole
        case part(ByteRange)
        /// The range begins behind the end of the file.
        case outside
    }

    public static func of(_ header: String?, size: Int) -> Answer {
        guard let header = header, header.hasPrefix("bytes=") else { return .whole }
        let ends = header.dropFirst(6).split(separator: "-", omittingEmptySubsequences: false)
        guard ends.count == 2 else { return .whole }
        if ends[0].isEmpty {
            guard let length = Int(ends[1]), length > 0 else { return .whole }
            return size == 0 ? .outside : .part(ByteRange(first: max(0, size - length), last: size - 1))
        }
        guard let first = Int(ends[0]), first >= 0 else { return .whole }
        var last = size - 1
        if !ends[1].isEmpty {
            guard let wanted = Int(ends[1]), wanted >= first else { return .whole }
            last = min(wanted, size - 1)
        }
        return first < size ? .part(ByteRange(first: first, last: last)) : .outside
    }
}
