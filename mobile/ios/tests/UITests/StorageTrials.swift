import XCTest

/// Whether the web view's own database keeps large values over the end of the app: the page may keep recent files
/// there only if it does.
final class StorageTrials: NamatTestCase {
    func testBlobOf050Megabytes() { trial("blob", 50) }
    func testBlobOf300Megabytes() { trial("blob", 300) }
    func testBytesOf050Megabytes() { trial("bytes", 50) }
    func testBytesOf300Megabytes() { trial("bytes", 300) }

    private func trial(_ kind: String, _ megabytes: Int) {
        startApp()
        press("idb \(kind) \(megabytes)")
        let written = waitFor("idb ", timeout: 600)
        print("NAMAT-RESULT \(written)")
        XCTAssertTrue(written.hasPrefix("idb written"), written)
        app.terminate()
        startApp()
        press("idb read \(kind) \(megabytes)")
        let read = waitFor("idb read ", timeout: 600)
        print("NAMAT-RESULT \(read)")
        XCTAssertEqual(value("equal", in: read), "true", read)
    }
}
