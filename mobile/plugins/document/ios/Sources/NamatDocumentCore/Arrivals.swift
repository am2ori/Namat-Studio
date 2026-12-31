/// What was sent to the app. A document stays here until the page says it has it (`release`), and is given out again when
/// the page starts anew: the system may end the page, and only the page, while it is reading. Used on one thread.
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

    private struct Entry {
        let document: Document
        /// The page that runs now has been given it.
        var given: Bool
    }

    private var entries: [Entry] = []
    private var failed: [String] = []

    public init() {}

    /// Returns what to send to a listening page now.
    public mutating func add(_ batch: Batch, listening: Bool) -> Batch? {
        if batch.isEmpty { return nil }
        entries += batch.documents.map { Entry(document: $0, given: listening) }
        if listening { return batch }
        failed += batch.failed
        return nil
    }

    /// What the page that asks has not been given yet.
    public mutating func take() -> Batch {
        let batch = Batch(documents: entries.filter { !$0.given }.map(\.document), failed: failed)
        for index in entries.indices { entries[index].given = true }
        failed = []
        return batch
    }

    /// The page has these: they are not given out again.
    public mutating func received(where matches: (Document) -> Bool) {
        entries.removeAll { matches($0.document) }
    }

    public mutating func pageStarted() {
        for index in entries.indices { entries[index].given = false }
    }
}
