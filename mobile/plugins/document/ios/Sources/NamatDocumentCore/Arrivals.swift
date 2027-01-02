/// What was sent to the app. A document stays here until the page says it has it (`release`), and is given out once more
/// when the page starts anew: the system may end the page, and only the page, while it is reading. It is not offered
/// for ever, because the document itself may be what ends the page. Used on one thread.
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

    /// The first time and once more.
    public static var mostTimes: Int { 2 }

    private struct Entry {
        let document: Document
        var times: Int
        /// The page that runs now has been given it.
        var given: Bool
    }

    private var entries: [Entry] = []
    private var failed: [String] = []

    public init() {}

    /// Returns what to send to a listening page now.
    public mutating func add(_ batch: Batch, listening: Bool) -> Batch? {
        if batch.isEmpty { return nil }
        entries += batch.documents.map { Entry(document: $0, times: listening ? 1 : 0, given: listening) }
        if listening { return batch }
        failed += batch.failed
        return nil
    }

    /// What the page that asks has not been given yet. `dropped` had their last chance: their names are in `failed`, and
    /// their copies can go.
    public mutating func take(name: (Document) -> String) -> (batch: Batch, dropped: [Document]) {
        var batch = Batch(failed: failed)
        var dropped: [Document] = []
        var kept: [Entry] = []
        for var entry in entries {
            if entry.given {
                kept.append(entry)
            } else if entry.times < Self.mostTimes {
                entry.times += 1
                entry.given = true
                batch.documents.append(entry.document)
                kept.append(entry)
            } else {
                batch.failed.append(name(entry.document))
                dropped.append(entry.document)
            }
        }
        entries = kept
        failed = []
        return (batch, dropped)
    }

    /// The page has these: they are not given out again. Returns them.
    @discardableResult
    public mutating func received(where matches: (Document) -> Bool) -> [Document] {
        let had = entries.map(\.document).filter(matches)
        entries.removeAll { matches($0.document) }
        return had
    }

    public mutating func pageStarted() {
        for index in entries.indices { entries[index].given = false }
    }
}
