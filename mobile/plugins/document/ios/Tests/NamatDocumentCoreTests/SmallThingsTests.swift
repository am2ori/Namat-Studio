import Foundation
import ImageIO
import UniformTypeIdentifiers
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

final class PicturesTests: FolderTestCase {
    private func picture(_ type: UTType, _ name: String) throws -> URL {
        let context = try XCTUnwrap(CGContext(data: nil, width: 8, height: 4, bitsPerComponent: 8, bytesPerRow: 0,
                                              space: CGColorSpaceCreateDeviceRGB(),
                                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.setFillColor(CGColor(red: 1, green: 0, blue: 0, alpha: 0.5))
        context.fill(CGRect(x: 0, y: 0, width: 4, height: 4))
        let url = outside.appendingPathComponent(name)
        let destination = try XCTUnwrap(CGImageDestinationCreateWithURL(url as CFURL, type.identifier as CFString, 1, nil))
        CGImageDestinationAddImage(destination, try XCTUnwrap(context.makeImage()), nil)
        XCTAssertTrue(CGImageDestinationFinalize(destination))
        return url
    }

    private func type(of url: URL) throws -> String {
        let source = try XCTUnwrap(CGImageSourceCreateWithURL(url as CFURL, nil))
        return try XCTUnwrap(CGImageSourceGetType(source)) as String
    }

    func testPNGAndJPEGStayByteForByte() throws {
        for (kind, name) in [(UTType.png, "a.png"), (UTType.jpeg, "b.jpg")] {
            let source = try picture(kind, name)
            let result = try Pictures.forPage(source, in: files.open.appendingPathComponent(name))
            XCTAssertEqual(try Data(contentsOf: result), try Data(contentsOf: source))
            XCTAssertEqual(result.lastPathComponent, name)
        }
    }

    func testHEICAndOtherKindsBecomeJPEG() throws {
        for (kind, name) in [(UTType.heic, "c.heic"), (UTType.tiff, "d.tiff")] {
            let result = try Pictures.forPage(try picture(kind, name), in: files.open.appendingPathComponent(name))
            XCTAssertEqual(try type(of: result), UTType.jpeg.identifier)
            XCTAssertEqual(result.pathExtension, "jpg")
        }
    }

    func testSomethingThatIsNoPictureIsUnreadableAndLeavesNothing() throws {
        let store = DocumentStore(files: files)
        assertCode(.unreadable) { _ = try store.holdPicture(try makeFile("x.png", "not a picture")) }
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: files.open.path), [])
    }

    func testAPictureGoesWithRelease() throws {
        let store = DocumentStore(files: files)
        let held = try store.holdPicture(try picture(.png, "e.png"))
        store.release(held.ref)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: files.open.path), [])
    }
}
