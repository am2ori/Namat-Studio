import Foundation

/// What was sent to the app and is not yet with the page. Each arrival is given out exactly once. Used on one thread.
public struct Arrivals<Document> {
    public struct Batch {
        public var documents: [Document]
        public var failed: [String]

        public init(documents: [Document] = [], failed: [String] = []) {
            self.documents = documents
            self.failed = failed
        }

        public var isEmpty: Bool { documents.isEmpty && failed.isEmpty }
    }

    private var waiting = Batch()

    public init() {}

    /// Returns what to send to a listening page now; keeps it when there is nobody.
    public mutating func add(_ batch: Batch, listening: Bool) -> Batch? {
        if batch.isEmpty { return nil }
        if listening { return batch }
        waiting.documents += batch.documents
        waiting.failed += batch.failed
        return nil
    }

    public mutating func take() -> Batch {
        defer { waiting = Batch() }
        return waiting
    }
}
