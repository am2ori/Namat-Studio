import Foundation
import XCTest
@testable import NamatDocumentCore

final class DocumentStoreTests: FolderTestCase {
    func testOpeningGivesACopyAndKeepsTheOriginal() throws {
        let original = try makeFile("تقرير.pdf", "%PDF one")
        let info = try DocumentStore(files: files).open(original, inPlace: true)
        XCTAssertEqual(info.name, "تقرير.pdf")
        XCTAssertEqual(info.size, 8)
        XCTAssertTrue(info.canOverwrite)
        XCTAssertTrue(info.isLasting)
        XCTAssertEqual(try copyText(info), "%PDF one")
        XCTAssertEqual(try text(original), "%PDF one")
    }

    func testTheNameIsSaidBeforeTheFileIsReadAlsoWhenItCannotBe() throws {
        var order: [String] = []
        let store = DocumentStore(files: files)
        let info = try store.open(try makeFile("a.pdf", "x"), inPlace: true) { name in
            let copies = (try? FileManager.default.contentsOfDirectory(atPath: self.files.open.path)) ?? []
            order.append("coming \(name), copies \(copies.count)")
        }
        order.append("answer \(info.name)")
        XCTAssertEqual(order, ["coming a.pdf, copies 0", "answer a.pdf"])
        order = []
        XCTAssertThrowsError(try store.open(outside.appendingPathComponent("no.pdf"), inPlace: true) { order.append($0) })
        XCTAssertEqual(order, ["no.pdf"])
    }

    func testAFileThatIsNotThereIsUnreadable() {
        assertCode(.unreadable) {
            _ = try DocumentStore(files: files).open(outside.appendingPathComponent("no.pdf"), inPlace: true)
        }
    }

    func testReopenAfterARestartReadsWhatIsThereNow() throws {
        let original = try makeFile("a.pdf", "old")
        let ref = try DocumentStore(files: files).open(original, inPlace: true).ref
        try Data("newer".utf8).write(to: original)
        let again = try XCTUnwrap(try DocumentStore(files: files).reopen(ref))
        XCTAssertEqual(again.ref, ref)
        XCTAssertEqual(try copyText(again), "newer")
    }

    func testTheSameFileKeepsItsRef() throws {
        let original = try makeFile("a.pdf", "x")
        let store = DocumentStore(files: files)
        XCTAssertEqual(try store.open(original, inPlace: true).ref, try store.open(original, inPlace: true).ref)
    }

    func testARenamedFileIsFoundAgain() throws {
        let original = try makeFile("a.pdf", "x")
        let ref = try DocumentStore(files: files).open(original, inPlace: true).ref
        try FileManager.default.moveItem(at: original, to: outside.appendingPathComponent("b.pdf"))
        XCTAssertEqual(try DocumentStore(files: files).reopen(ref)?.name, "b.pdf")
    }

    func testADeletedFileIsMissingAndForgottenRefsToo() throws {
        let original = try makeFile("a.pdf", "x")
        let other = try makeFile("b.pdf", "y")
        let store = DocumentStore(files: files)
        let gone = try store.open(original, inPlace: true).ref
        let forgotten = try store.open(other, inPlace: true).ref
        try FileManager.default.removeItem(at: original)
        try store.forget([forgotten])
        XCTAssertNil(try DocumentStore(files: files).reopen(gone))
        XCTAssertNil(try DocumentStore(files: files).reopen(forgotten))
    }

    func testACopyMadeForTheAppCannotBeOverwrittenOrFoundAgain() throws {
        let copy = try makeFile("sent.pdf", "x")
        let store = DocumentStore(files: files)
        let info = try store.open(copy, inPlace: false)
        XCTAssertFalse(info.canOverwrite)
        XCTAssertFalse(info.isLasting)
        XCTAssertNil(try store.reopen(info.ref))
    }

    func testOverwritePutsTheStageIntoTheSameFile() throws {
        let original = try makeFile("a.pdf", "old content")
        let stage = try makeFile("stage", "new")
        let store = DocumentStore(files: files)
        let ref = try store.open(original, inPlace: true).ref
        let saved = try XCTUnwrap(try store.overwrite(ref, with: stage))
        XCTAssertEqual(try text(original), "new")
        XCTAssertEqual(saved.ref, ref)
        XCTAssertEqual(saved.size, 3)
        XCTAssertEqual(try copyText(saved), "new")
        XCTAssertEqual(try text(stage), "new", "the stage is the page's to drop")
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: outside.path).sorted(), ["a.pdf", "stage"])
        // And once more, through a store of a later run.
        XCTAssertNotNil(try DocumentStore(files: files).overwrite(ref, with: try makeFile("stage", "third")))
        XCTAssertEqual(try text(original), "third")
    }

    func testAFailureBeforeTheSwapLeavesTheOriginal() throws {
        let original = try makeFile("a.pdf", "old content")
        let stage = try makeFile("stage", "new")
        let store = DocumentStore(files: files)
        let ref = try store.open(original, inPlace: true).ref
        assertCode(.noSpace) {
            _ = try store.overwrite(ref, with: stage) {
                throw NSError(domain: NSPOSIXErrorDomain, code: Int(ENOSPC))
            }
        }
        XCTAssertEqual(try text(original), "old content")
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: outside.path).sorted(), ["a.pdf", "stage"])
    }

    func testAReadOnlyFolderIsNotWritableAndStaysAsItWas() throws {
        let original = try makeFile("a.pdf", "old")
        let stage = try makeFile("stage", "new", in: base)
        let store = DocumentStore(files: files)
        let ref = try store.open(original, inPlace: true).ref
        try FileManager.default.setAttributes([.posixPermissions: 0o555], ofItemAtPath: outside.path)
        XCTAssertNil(try store.overwrite(ref, with: stage))
        XCTAssertEqual(try text(original), "old")
    }

    func testAReadOnlyFileIsSaidToBeSo() throws {
        let original = try makeFile("a.pdf", "old")
        try FileManager.default.setAttributes([.posixPermissions: 0o444], ofItemAtPath: original.path)
        let store = DocumentStore(files: files)
        let info = try store.open(original, inPlace: true)
        XCTAssertFalse(info.canOverwrite)
        XCTAssertNil(try store.overwrite(info.ref, with: try makeFile("stage", "new")))
        XCTAssertEqual(try text(original), "old")
    }

    private func openCopies() throws -> [String] {
        try FileManager.default.contentsOfDirectory(atPath: files.open.path).sorted()
    }

    func testEveryCopyIsLetGoOfByItself() throws {
        let original = try makeFile("a.pdf", "x")
        let store = DocumentStore(files: files)
        let first = try store.open(original, inPlace: true)
        let second = try store.open(original, inPlace: true)
        XCTAssertTrue(store.release(folder: first.folder))
        XCTAssertEqual(try openCopies(), [second.folder])
        XCTAssertFalse(store.release(folder: first.folder), "already gone")
        XCTAssertEqual(try text(original), "x")
    }

    func testAnArrivedCopyWaitsForItsReceipt() throws {
        let original = try makeFile("a.pdf", "x")
        let store = DocumentStore(files: files)
        let info = try store.open(original, inPlace: true, arrived: true)
        store.release(folder: info.folder)
        XCTAssertEqual(try openCopies(), [info.folder], "only marked")
        store.received(folder: info.folder)
        XCTAssertEqual(try openCopies(), [])
    }

    func testANewPageHasNotLetGoOfAnArrivedCopy() throws {
        let store = DocumentStore(files: files)
        let info = try store.open(try makeFile("a.pdf", "x"), inPlace: true, arrived: true)
        store.release(folder: info.folder)
        store.pageStarted()
        store.received(folder: info.folder)
        XCTAssertEqual(try openCopies(), [info.folder], "the new page still reads it")
        store.release(folder: info.folder)
        XCTAssertEqual(try openCopies(), [])
    }

    func testANewPageLetsGoOfEveryCopyButThoseAwaitingTheirReceipt() throws {
        let original = try makeFile("a.pdf", "x")
        let store = DocumentStore(files: files)
        _ = try store.open(original, inPlace: true)
        let saved = try store.open(original, inPlace: true)
        _ = try store.overwrite(saved.ref, with: try makeFile("stage", "y"))
        let arrived = try store.open(try makeFile("b.pdf", "z"), inPlace: true, arrived: true)
        store.pageStarted()
        XCTAssertEqual(try openCopies(), [arrived.folder])
        // The new page's own copies are not touched by what went before.
        let after = try store.open(original, inPlace: true)
        XCTAssertEqual(try openCopies(), [arrived.folder, after.folder].sorted())
    }

    func testAReceiptDoesNothingToOtherCopies() throws {
        let store = DocumentStore(files: files)
        let info = try store.open(try makeFile("a.pdf", "x"), inPlace: true)
        store.received(folder: info.folder)
        XCTAssertEqual(try openCopies(), [info.folder])
    }

    func testEveryDocumentCarriesTheHashOfItsCopy() throws {
        let original = try makeFile("a.pdf", "abc")
        let abc = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        let store = DocumentStore(files: files)
        let info = try store.open(original, inPlace: true)
        XCTAssertEqual(info.sha256, abc)
        XCTAssertEqual(try store.reopen(info.ref)?.sha256, abc)
        let saved = try XCTUnwrap(try store.overwrite(info.ref, with: try makeFile("stage", "abc")))
        XCTAssertEqual(saved.sha256, abc)
        XCTAssertEqual(try store.adopt(original, stage: try makeFile("stage2", "abc")).sha256, abc)
    }

    func testWithoutRoomNothingIsWritten() throws {
        let original = try makeFile("a.pdf", "old")
        let store = DocumentStore(files: files)
        let ref = try store.open(original, inPlace: true).ref
        let stage = try makeFile("stage", "new content")
        let before = try openCopies()
        let real = Space.free
        defer { Space.free = real }
        Space.free = { _ in Space.margin + 2 }
        assertCode(.noSpace) { _ = try store.open(original, inPlace: true) }
        assertCode(.noSpace) { _ = try store.overwrite(ref, with: stage) }
        assertCode(.noSpace) { _ = try Stages(folder: files.stages).begin(size: 3) }
        XCTAssertEqual(try openCopies(), before)
        XCTAssertEqual(try text(original), "old")
        Space.free = { _ in Space.margin + 100 }
        XCTAssertNotNil(try store.overwrite(ref, with: stage))
    }

    func testAdoptingASavedDocumentMakesItFindable() throws {
        let destination = try makeFile("saved.pdf", "content")
        let info = try DocumentStore(files: files).adopt(destination, stage: try makeFile("stage", "content"))
        XCTAssertTrue(info.canOverwrite)
        XCTAssertEqual(try DocumentStore(files: files).reopen(info.ref)?.name, "saved.pdf")
    }

    func testAHundredMegabytesAreCopiedAndReplaced() throws {
        let original = outside.appendingPathComponent("large.pdf")
        try Data(count: 100 << 20).write(to: original)
        let store = DocumentStore(files: files)
        let info = try store.open(original, inPlace: true)
        XCTAssertEqual(info.size, 100 << 20)
        XCTAssertNotNil(try store.overwrite(info.ref, with: try makeFile("stage", "small")))
        XCTAssertEqual(try text(original), "small")
    }
}
