import Foundation
import XCTest
@testable import NamatDocumentCore

final class SmallThingsTests: FolderTestCase {
    func testNamesStayInsideTheirFolder() {
        XCTAssertEqual(FileNames.safe("../../a.pdf"), "_.._a.pdf")
        XCTAssertEqual(FileNames.safe("  "), "Document.pdf")
        XCTAssertEqual(FileNames.safe("a/b:c.pdf"), "a_b_c.pdf")
        let long = FileNames.safe(String(repeating: "م", count: 300) + ".pdf")
        XCTAssertLessThanOrEqual(long.utf8.count, 200)
        XCTAssertTrue(long.hasSuffix(".pdf"))
    }

    func testAddressesGoThereAndBack() throws {
        let origin = URL(string: "capacitor://localhost")!
        let address = DocumentURL.make(origin: origin, area: .open, folder: "F", name: "تقرير #1 ?.pdf")
        XCTAssertTrue(address.hasPrefix("capacitor://localhost/_namat_doc/open/F/"), address)
        let url = try XCTUnwrap(URL(string: address))
        let file = DocumentURL.file(path: url.path, root: files.root)
        XCTAssertEqual(file?.path, files.open.appendingPathComponent("F/تقرير #1 ?.pdf").path)
    }

    func testNothingOutsideTheFoldersIsServed() {
        for path in ["/_namat_doc/open/../refs.json", "/_namat_doc/open/F/../../refs.json", "/_namat_doc/stages/a/b",
                     "/_namat_doc/open/F", "/_namat_doc/open//x", "/index.html", "/_namat_doc/open/F/a/b"] {
            XCTAssertNil(DocumentURL.file(path: path, root: files.root), path)
        }
    }

    func testFaultsOfTheSystemGetTheirCode() {
        func code(_ domain: String, _ number: Int) -> DocumentError.Code {
            DocumentError.from(NSError(domain: domain, code: number)).code
        }
        XCTAssertEqual(code(NSCocoaErrorDomain, NSFileWriteOutOfSpaceError), .noSpace)
        XCTAssertEqual(code(NSPOSIXErrorDomain, Int(ENOSPC)), .noSpace)
        XCTAssertEqual(code(NSCocoaErrorDomain, NSFileWriteNoPermissionError), .noAccess)
        XCTAssertEqual(code(NSCocoaErrorDomain, NSFileReadCorruptFileError), .failed)
        let wrapped = NSError(domain: NSCocoaErrorDomain, code: NSFileWriteUnknownError,
                              userInfo: [NSUnderlyingErrorKey: NSError(domain: NSPOSIXErrorDomain, code: Int(ENOSPC))])
        XCTAssertEqual(DocumentError.from(wrapped).code, .noSpace)
    }

    func testEveryArrivalIsGivenOutOnce() {
        var arrivals = Arrivals<String>()
        XCTAssertNil(arrivals.add(.init(documents: ["a"]), listening: false))
        XCTAssertNil(arrivals.add(.init(failed: ["b"]), listening: false))
        XCTAssertEqual(arrivals.add(.init(documents: ["c"]), listening: true)?.documents, ["c"])
        let taken = arrivals.take()
        XCTAssertEqual(taken.documents, ["a"])
        XCTAssertEqual(taken.failed, ["b"])
        XCTAssertTrue(arrivals.take().isEmpty)
    }

    func testTheAppsFoldersAreLeftOutOfTheBackupAndStartEmpty() throws {
        let stale = try makeFile("left", "x", in: files.stages)
        let registry = try makeFile("refs.json", "{}", in: files.root)
        try files.prepare()
        XCTAssertFalse(FileManager.default.fileExists(atPath: stale.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: registry.path))
        let values = try files.root.resourceValues(forKeys: [.isExcludedFromBackupKey])
        XCTAssertEqual(values.isExcludedFromBackup, true)
    }
}
