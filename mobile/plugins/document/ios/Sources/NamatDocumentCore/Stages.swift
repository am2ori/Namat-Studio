import Foundation

/// Files the page hands over in pieces. Only the serial file queue of the plugin uses this.
public final class Stages {
    public static let largestPiece = 1_048_576

    private struct Stage {
        let file: URL
        let expected: Int
        var written: Int
    }

    private let folder: URL
    private var stages: [String: Stage] = [:]

    public init(folder: URL) {
        self.folder = folder
    }

    public func begin(size: Int) throws -> String {
        guard size >= 0 else { throw DocumentError(.failed, "A stage cannot have a negative size") }
        try Space.require(size, at: folder)
        let id = UUID().uuidString
        let file = folder.appendingPathComponent(id)
        do {
            try Data().write(to: file)
        } catch {
            throw DocumentError.from(error)
        }
        stages[id] = Stage(file: file, expected: size, written: 0)
        return id
    }

    /// A stage with the content of a file, made by the app alone. On APFS the copy shares the blocks of the file, so it
    /// costs neither time nor space, and it stays when the file goes.
    public func begin(copyOf source: URL) throws -> String {
        let id = UUID().uuidString
        let file = folder.appendingPathComponent(id)
        do {
            try FileManager.default.copyItem(at: source, to: file)
            let size = try AppFiles.size(of: file)
            stages[id] = Stage(file: file, expected: size, written: size)
        } catch {
            try? FileManager.default.removeItem(at: file)
            throw DocumentError.from(error)
        }
        return id
    }

    public func append(_ id: String, base64: String) throws {
        guard var stage = stages[id] else { throw DocumentError(.unknownStage, "There is no stage \(id)") }
        guard let piece = Data(base64Encoded: base64) else {
            throw DocumentError(.failed, "A piece of the stage is not Base64")
        }
        guard piece.count <= Stages.largestPiece else {
            throw DocumentError(.failed, "A piece may have \(Stages.largestPiece) bytes at most, not \(piece.count)")
        }
        guard stage.written + piece.count <= stage.expected else {
            throw DocumentError(.failed, "The stage has more bytes than the \(stage.expected) announced")
        }
        do {
            let handle = try FileHandle(forWritingTo: stage.file)
            defer { try? handle.close() }
            // Start where the last whole piece ended: a piece that failed halfway is written over.
            try handle.seek(toOffset: UInt64(stage.written))
            try handle.write(contentsOf: piece)
        } catch {
            throw DocumentError.from(error)
        }
        stage.written += piece.count
        stages[id] = stage
    }

    /// The file of a stage that has all its bytes. A half stage must never become somebody's document.
    public func complete(_ id: String) throws -> URL {
        guard let stage = stages[id] else { throw DocumentError(.unknownStage, "There is no stage \(id)") }
        guard stage.written == stage.expected else {
            throw DocumentError(.failed, "The stage has \(stage.written) of \(stage.expected) bytes")
        }
        return stage.file
    }

    public func drop(_ id: String) {
        if let stage = stages.removeValue(forKey: id) {
            try? FileManager.default.removeItem(at: stage.file)
        }
    }
}
