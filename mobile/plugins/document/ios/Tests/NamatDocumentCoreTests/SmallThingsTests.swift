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

    func testOnlyTheAddressOfACopyNamesOne() {
        let origin = URL(string: "capacitor://localhost")!
        let good = DocumentURL.make(origin: origin, area: .open, folder: "F1", name: "a b.pdf")
        XCTAssertEqual(DocumentURL.openFolder(of: good, origin: origin), "F1")
        let odd = [
            "", "F1", "/_namat_doc/open/F1/a.pdf", "file:///_namat_doc/open/F1/a.pdf",
            "https://localhost/_namat_doc/open/F1/a.pdf", "capacitor://elsewhere/_namat_doc/open/F1/a.pdf",
            "capacitor://localhost:81/_namat_doc/open/F1/a.pdf", "capacitor://localhost/index.html",
            "capacitor://localhost/_namat_doc/drafts/F1/data", "capacitor://localhost/_namat_doc/open/F1",
            "capacitor://localhost/_namat_doc/open//a.pdf", "capacitor://localhost/_namat_doc/open/../a.pdf",
            "capacitor://localhost/_namat_doc/open/%2E%2E/a.pdf",
            "capacitor://localhost/_namat_doc/open/F1%2F..%2F../a.pdf",
            "capacitor://localhost/_namat_doc/open/F1/a.pdf/more", "capacitor://localhost/_namat_doc/open/F1/a.pdf?x=1",
            "capacitor://localhost/_namat_doc/open/F1/a.pdf#x"
        ]
        for address in odd {
            XCTAssertNil(DocumentURL.openFolder(of: address, origin: origin), address)
        }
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

    func testAnArrivalIsGivenOnceToAPageAndAgainToANewOneUntilReleased() {
        var arrivals = Arrivals<String>()
        XCTAssertNil(arrivals.add(.init(documents: ["a"]), listening: false))
        XCTAssertNil(arrivals.add(.init(failed: ["x"]), listening: false))
        XCTAssertEqual(arrivals.add(.init(documents: ["b"]), listening: true)?.documents, ["b"])
        let first = arrivals.take { $0 }.batch
        XCTAssertEqual(first.documents, ["a"], "b went out as an event")
        XCTAssertEqual(first.failed, ["x"])
        XCTAssertTrue(arrivals.take { $0 }.batch.isEmpty)
        arrivals.pageStarted()
        XCTAssertEqual(arrivals.received { $0 == "a" }, ["a"])
        let again = arrivals.take { $0 }.batch
        XCTAssertEqual(again.documents, ["b"])
        XCTAssertEqual(again.failed, [], "a failure is told once")
    }

    func testADocumentThatKeepsEndingThePageIsGivenTwiceAndThenNamedAsFailed() {
        var arrivals = Arrivals<String>()
        _ = arrivals.add(.init(documents: ["huge"]), listening: false)
        XCTAssertEqual(arrivals.take { $0 }.batch.documents, ["huge"])
        arrivals.pageStarted()
        XCTAssertEqual(arrivals.take { $0 }.batch.documents, ["huge"])
        arrivals.pageStarted()
        let third = arrivals.take { $0 }
        XCTAssertEqual(third.batch.documents, [])
        XCTAssertEqual(third.batch.failed, ["huge"])
        XCTAssertEqual(third.dropped, ["huge"])
        arrivals.pageStarted()
        XCTAssertTrue(arrivals.take { $0 }.batch.isEmpty)
    }

    /// The document arrives, the page adds its listener, the page asks: in every order it gets the document once.
    /// (The plugin takes what waits when a listener is added.)
    func testEveryOrderOfArrivingListeningAndAsking() {
        enum Step { case arrives, listens, asks }
        let orders: [[Step]] = [
            [.arrives, .listens, .asks], [.arrives, .asks, .listens], [.listens, .arrives, .asks],
            [.listens, .asks, .arrives], [.asks, .arrives, .listens], [.asks, .listens, .arrives]
        ]
        for order in orders {
            var arrivals = Arrivals<String>()
            var listening = false
            var given: [String] = []
            for step in order {
                switch step {
                case .arrives:
                    given += arrivals.add(.init(documents: ["d"]), listening: listening)?.documents ?? []
                case .listens:
                    listening = true
                    given += arrivals.take { $0 }.batch.documents
                case .asks:
                    given += arrivals.take { $0 }.batch.documents
                }
            }
            XCTAssertEqual(given, ["d"], "\(order)")
        }
    }

    func testWhatStartsANewPage() {
        let origin = URL(string: "capacitor://localhost")!
        let page = URL(string: "capacitor://localhost/")!
        func new(_ target: String, reload: Bool = false, from: URL? = page) -> Bool {
            Navigation.startsNewPage(to: URL(string: target), from: from, isReload: reload, origin: origin)
        }
        XCTAssertTrue(new("capacitor://localhost/", from: nil), "the first load")
        XCTAssertTrue(new("capacitor://localhost/", reload: true), "after the process was ended")
        XCTAssertTrue(new("capacitor://localhost/"))
        XCTAssertFalse(new("capacitor://localhost/#page-2"), "a jump inside the page")
        XCTAssertFalse(new("https://example.org/"), "a link that leaves the app")
    }

    /// A picked document is written down as given to the page that asked. A new page gets it once; one that said it has
    /// it gets no second copy.
    func testAPickedDocumentGoesToTheNextPageOnceUnlessItWasReceived() {
        var arrivals = Arrivals<String>()
        XCTAssertEqual(arrivals.add(.init(documents: ["lost"]), listening: true)?.documents, ["lost"])
        XCTAssertTrue(arrivals.take { $0 }.batch.isEmpty, "not a second time to the same page")
        arrivals.pageStarted()
        XCTAssertEqual(arrivals.take { $0 }.batch.documents, ["lost"])
        arrivals.received { $0 == "lost" }
        arrivals.pageStarted()
        XCTAssertTrue(arrivals.take { $0 }.batch.isEmpty)

        _ = arrivals.add(.init(documents: ["had"]), listening: true)
        arrivals.received { $0 == "had" }
        arrivals.pageStarted()
        XCTAssertTrue(arrivals.take { $0 }.batch.isEmpty)
    }

    func testTheRangeHeader() {
        XCTAssertEqual(ByteRange.of(nil, size: 10), .whole)
        XCTAssertEqual(ByteRange.of("bytes=0-3", size: 10), .part(ByteRange(first: 0, last: 3)))
        XCTAssertEqual(ByteRange.of("bytes=4-", size: 10), .part(ByteRange(first: 4, last: 9)))
        XCTAssertEqual(ByteRange.of("bytes=8-100", size: 10), .part(ByteRange(first: 8, last: 9)))
        XCTAssertEqual(ByteRange.of("bytes=-3", size: 10), .part(ByteRange(first: 7, last: 9)))
        XCTAssertEqual(ByteRange.of("bytes=10-12", size: 10), .outside)
        XCTAssertEqual(ByteRange.of("bytes=5-2", size: 10), .whole)
        XCTAssertEqual(ByteRange.of("bytes=0-1,4-5", size: 10), .whole)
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
    /// 8 x 4 pixels, the left half half-transparent red.
    private func picture(_ type: UTType, _ name: String, properties: [CFString: Any] = [:]) throws -> URL {
        let context = try XCTUnwrap(CGContext(data: nil, width: 8, height: 4, bitsPerComponent: 8, bytesPerRow: 0,
                                              space: CGColorSpaceCreateDeviceRGB(),
                                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.setFillColor(CGColor(red: 1, green: 0, blue: 0, alpha: 0.5))
        context.fill(CGRect(x: 0, y: 0, width: 4, height: 4))
        let url = outside.appendingPathComponent(name)
        let destination = try XCTUnwrap(CGImageDestinationCreateWithURL(url as CFURL, type.identifier as CFString, 1, nil))
        CGImageDestinationAddImage(destination, try XCTUnwrap(context.makeImage()), properties as CFDictionary)
        XCTAssertTrue(CGImageDestinationFinalize(destination))
        return url
    }

    private func read(_ url: URL) throws -> (type: String, properties: [CFString: Any], image: CGImage) {
        let source = try XCTUnwrap(CGImageSourceCreateWithURL(url as CFURL, nil))
        let type = try XCTUnwrap(CGImageSourceGetType(source)) as String
        let properties = try XCTUnwrap(CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any])
        return (type, properties, try XCTUnwrap(CGImageSourceCreateImageAtIndex(source, 0, nil)))
    }

    func testThePlaceAndTheCameraStayBehindAndTheTurningIsInThePixels() throws {
        let taken: [CFString: Any] = [
            kCGImagePropertyOrientation: 6,
            kCGImagePropertyGPSDictionary: [kCGImagePropertyGPSLatitude: 24.5, kCGImagePropertyGPSLatitudeRef: "N"],
            kCGImagePropertyTIFFDictionary: [kCGImagePropertyTIFFModel: "A camera"],
            kCGImagePropertyExifDictionary: [kCGImagePropertyExifDateTimeOriginal: "2020:01:01 10:00:00"]
        ]
        let source = try picture(.jpeg, "b.jpg", properties: taken)
        XCTAssertNotNil(try read(source).properties[kCGImagePropertyGPSDictionary], "the sample has a place")
        let result = try read(try Pictures.forPage(source, in: files.open.appendingPathComponent("j")))
        XCTAssertEqual(result.type, UTType.jpeg.identifier)
        XCTAssertNil(result.properties[kCGImagePropertyGPSDictionary])
        XCTAssertNil((result.properties[kCGImagePropertyTIFFDictionary] as? [CFString: Any])?[kCGImagePropertyTIFFModel])
        XCTAssertNil((result.properties[kCGImagePropertyExifDictionary] as? [CFString: Any])?[kCGImagePropertyExifDateTimeOriginal])
        XCTAssertEqual(result.properties[kCGImagePropertyOrientation] as? Int ?? 1, 1)
        XCTAssertEqual([result.image.width, result.image.height], [4, 8])
    }

    func testAPNGKeepsItsSizeAndTransparency() throws {
        let result = try Pictures.forPage(try picture(.png, "a.png"), in: files.open.appendingPathComponent("p"))
        XCTAssertEqual(result.lastPathComponent, "a.png")
        let image = try read(result).image
        XCTAssertEqual([image.width, image.height], [8, 4])
        XCTAssertFalse([CGImageAlphaInfo.none, .noneSkipFirst, .noneSkipLast].contains(image.alphaInfo))
    }

    func testHEICAndOtherKindsBecomeJPEG() throws {
        for (kind, name) in [(UTType.heic, "c.heic"), (UTType.tiff, "d.tiff")] {
            let result = try Pictures.forPage(try picture(kind, name), in: files.open.appendingPathComponent(name))
            XCTAssertEqual(try read(result).type, UTType.jpeg.identifier)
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
        store.release(folder: held.folder)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: files.open.path), [])
    }
}
