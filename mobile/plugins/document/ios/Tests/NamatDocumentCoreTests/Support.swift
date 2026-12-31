import Foundation
import XCTest
@testable import NamatDocumentCore

/// A fresh folder for each test, with the app's folders inside it and a place for "other people's" documents.
class FolderTestCase: XCTestCase {
    var base: URL!
    var files: AppFiles!
    var outside: URL!

    override func setUpWithError() throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("namat-test-" + UUID().uuidString)
        files = AppFiles(root: base.appendingPathComponent("Namat", isDirectory: true))
        try files.prepare()
        outside = base.appendingPathComponent("outside", isDirectory: true)
        try FileManager.default.createDirectory(at: outside, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: outside.path)
        try FileManager.default.removeItem(at: base)
    }

    func makeFile(_ name: String, _ text: String, in folder: URL? = nil) throws -> URL {
        let url = (folder ?? outside).appendingPathComponent(name)
        try Data(text.utf8).write(to: url)
        return url
    }

    func text(_ url: URL) throws -> String {
        String(decoding: try Data(contentsOf: url), as: UTF8.self)
    }

    func copyText(_ info: DocumentInfo) throws -> String {
        try text(files.open.appendingPathComponent(info.folder).appendingPathComponent(info.file))
    }

    func assertCode(_ code: DocumentError.Code, _ body: () throws -> Void,
                    file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertThrowsError(try body(), file: file, line: line) { error in
            XCTAssertEqual((error as? DocumentError)?.code, code, "\(error)", file: file, line: line)
        }
    }
}
