import Foundation
import XCTest
@testable import NamatDocumentCore

final class StagesTests: FolderTestCase {
    private func base64(_ text: String) -> String { Data(text.utf8).base64EncodedString() }

    func testPiecesComeTogetherInOrder() throws {
        let stages = Stages(folder: files.stages)
        let id = try stages.begin(size: 6)
        try stages.append(id, base64: base64("abc"))
        try stages.append(id, base64: base64("def"))
        XCTAssertEqual(try text(try stages.complete(id)), "abcdef")
        stages.drop(id)
        assertCode(.unknownStage) { _ = try stages.complete(id) }
    }

    func testAHalfStageIsNeverUsed() throws {
        let stages = Stages(folder: files.stages)
        let id = try stages.begin(size: 6)
        try stages.append(id, base64: base64("abc"))
        assertCode(.failed) { _ = try stages.complete(id) }
        assertCode(.failed) { try stages.append(id, base64: base64("too much")) }
        assertCode(.failed) { try stages.append(id, base64: "not base64!") }
        assertCode(.unknownStage) { try stages.append("nothing", base64: base64("a")) }
    }

    func testAPieceHasALimit() throws {
        let stages = Stages(folder: files.stages)
        let id = try stages.begin(size: 3 << 20)
        try stages.append(id, base64: Data(count: 1 << 20).base64EncodedString())
        assertCode(.failed) { try stages.append(id, base64: Data(count: (1 << 20) + 1).base64EncodedString()) }
    }
}

final class StageCopyTests: FolderTestCase {
    private let origin = URL(string: "capacitor://localhost")!

    private func address(_ info: DocumentInfo) -> String {
        DocumentURL.make(origin: origin, area: .open, folder: info.folder, name: info.file)
    }

    func testAStageFromACopyHasItsContentAndOutlivesIt() throws {
        let store = DocumentStore(files: files)
        let info = try store.open(try makeFile("تقرير.pdf", "content"), inPlace: true)
        let stages = Stages(folder: files.stages)
        let id = try stages.begin(copyOf: try XCTUnwrap(store.copy(at: address(info), origin: origin)))
        store.release(folder: info.folder)
        XCTAssertEqual(try text(try stages.complete(id)), "content")
        assertCode(.failed) { try stages.append(id, base64: Data("more".utf8).base64EncodedString()) }
        let drafts = Drafts(root: files.drafts)
        try drafts.keep(id: "a", meta: "{}", content: try stages.complete(id))
        XCTAssertEqual(try drafts.list().map(\.size), [7])
        stages.drop(id)
    }

    func testOnlyACopyThatTheStoreStillHasIsStaged() throws {
        let store = DocumentStore(files: files)
        let info = try store.open(try makeFile("a.pdf", "x"), inPlace: true)
        let good = address(info)
        XCTAssertNotNil(store.copy(at: good, origin: origin))
        for odd in ["", "capacitor://localhost/_namat_doc/open/other/a.pdf", good + "x",
                    "capacitor://localhost/_namat_doc/drafts/" + info.folder + "/data"] {
            XCTAssertNil(store.copy(at: odd, origin: origin), odd)
        }
        store.release(folder: info.folder)
        XCTAssertNil(store.copy(at: good, origin: origin))
    }
}

final class DraftsTests: FolderTestCase {
    func testADraftIsKeptReplacedListedAndDropped() throws {
        let drafts = Drafts(root: files.drafts)
        try drafts.keep(id: "../an/odd id", meta: "{\"a\":1}", content: try makeFile("one", "first"),
                        now: Date(timeIntervalSince1970: 1))
        try drafts.keep(id: "../an/odd id", meta: "{\"a\":2}", content: try makeFile("two", "second!"),
                        now: Date(timeIntervalSince1970: 2))
        let list = try drafts.list()
        XCTAssertEqual(list.count, 1)
        XCTAssertEqual(list[0].id, "../an/odd id")
        XCTAssertEqual(list[0].meta, "{\"a\":2}")
        XCTAssertEqual(list[0].size, 7)
        XCTAssertEqual(list[0].changedAt, 2000)
        let content = files.drafts.appendingPathComponent(list[0].folder).appendingPathComponent(Drafts.contentName)
        XCTAssertEqual(try text(content), "second!")
        try drafts.drop(ids: ["../an/odd id", "never there"])
        XCTAssertEqual(try drafts.list(), [])
    }

    func testOnlyWhatIsBesideADraftCanBeReplacedAndOnlyWhenThereIsOne() throws {
        let drafts = Drafts(root: files.drafts)
        assertCode(.noContent) { try drafts.keep(id: "a", meta: "1", content: nil) }
        XCTAssertEqual(try drafts.list(), [])
        try drafts.keep(id: "a", meta: "1", content: try makeFile("one", "content"), now: Date(timeIntervalSince1970: 1))
        try drafts.keep(id: "a", meta: "2", content: nil, now: Date(timeIntervalSince1970: 2))
        let list = try drafts.list()
        XCTAssertEqual(list.map(\.meta), ["2"])
        XCTAssertEqual(list[0].size, 7)
        XCTAssertEqual(list[0].changedAt, 2000)
    }

    func testAllDraftsTogetherHaveALimitAndNoneIsDroppedForANewOne() throws {
        let real = Drafts.mostBytes
        defer { Drafts.mostBytes = real }
        Drafts.mostBytes = 10
        let drafts = Drafts(root: files.drafts)
        try drafts.keep(id: "a", meta: "", content: try makeFile("one", "123456"))
        assertCode(.noSpace) { try drafts.keep(id: "b", meta: "", content: try makeFile("two", "123456")) }
        // Its own old content does not count against a draft that is replaced.
        try drafts.keep(id: "a", meta: "", content: try makeFile("three", "1234567890"))
        XCTAssertEqual(try drafts.list().map(\.id), ["a"])
    }

    func testAWriteThatNeverFinishedIsCleanedUp() throws {
        let half = files.drafts.appendingPathComponent(".new-x", isDirectory: true)
        try FileManager.default.createDirectory(at: half, withIntermediateDirectories: true)
        XCTAssertEqual(try Drafts(root: files.drafts).list(), [])
        XCTAssertFalse(FileManager.default.fileExists(atPath: half.path))
    }
}

final class KeptTests: FolderTestCase {
    func testATextIsKeptReplacedAndRemovedAndStaysAfterARestart() throws {
        let kept = Kept(folder: files.kept)
        XCTAssertNil(try kept.kept("signatures"))
        try kept.keep("signatures", "one")
        try kept.keep("signatures", "توقيع")
        try kept.keep("../other", "x")
        try files.prepare() // as at the next start
        XCTAssertEqual(try Kept(folder: files.kept).kept("signatures"), "توقيع")
        XCTAssertEqual(try kept.kept("../other"), "x")
        try kept.keep("signatures", nil)
        try kept.keep("never there", nil)
        XCTAssertNil(try kept.kept("signatures"))
    }

    func testMoreThanOneMegabyteIsRefusedAndTheOldTextStays() throws {
        let kept = Kept(folder: files.kept)
        try kept.keep("k", "old")
        assertCode(.failed) { try kept.keep("k", String(repeating: "a", count: Kept.largestValue + 1)) }
        XCTAssertEqual(try kept.kept("k"), "old")
    }
}
