import XCTest

/// The shortest path on the app's own interface, in whichever of its two languages the device has.
final class RealPageTests: NamatTestCase {
    private func button(_ names: [String], file: StaticString = #filePath, line number: UInt = #line) -> XCUIElement {
        let pattern = names.map { _ in "label BEGINSWITH %@" }.joined(separator: " OR ")
        let found = app.buttons.matching(NSPredicate(format: pattern, argumentArray: names)).firstMatch
        if !found.waitForExistence(timeout: 30) {
            keep("no-button")
            XCTFail("No button '\(names[0])'", file: file, line: number)
        }
        return found
    }

    /// Turns all pages, saves, and waits until the app says where it went.
    private func turnAndSave() {
        button(["Pages", "الصفحات"]).tap()
        button(["Rotate all", "تدوير الكل"]).tap()
        button(["Done", "تم"]).tap()
        button(["Save", "حفظ"]).tap()
        let saved = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS 'Saved into the file' OR label CONTAINS 'حُفظ في الملف'")).firstMatch
        XCTAssertTrue(saved.waitForExistence(timeout: 60), "The app does not say that it saved into the file")
    }

    func testOpenThroughThePickerChangeSaveIntoTheSameFileAndOpenAgain() {
        resetFiles()
        let before = fileState("fixture.pdf")
        app.launch()
        button(["Open a file", "فتح ملف"]).tap()
        pickTheFile("fixture.pdf")
        turnAndSave()
        keep("saved")
        let after = fileState("fixture.pdf")
        XCTAssertNotEqual(after, before)

        // Ended and started again: the file is in "recent", opens from where it is and takes the next save.
        app.terminate()
        app.launch()
        button(["fixture"]).tap()
        turnAndSave()
        XCTAssertNotEqual(fileState("fixture.pdf"), after)
    }

    /// Merging asks for several files: the picker then waits for "Open".
    func testMergingAsksForSeveralFilesAndSavesIntoTheSameFile() {
        resetFiles()
        let before = fileState("fixture.pdf")
        app.launch()
        button(["Open a file", "فتح ملف"]).tap()
        pickTheFile("fixture.pdf")
        button(["Pages", "الصفحات"]).tap()
        button(["Merge a file", "دمج ملف"]).tap()
        pickTheFile("second.pdf", several: true)
        button(["Done", "تم"]).tap()
        button(["Save", "حفظ"]).tap()
        let saved = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS 'Saved into the file' OR label CONTAINS 'حُفظ في الملف'")).firstMatch
        XCTAssertTrue(saved.waitForExistence(timeout: 60), "The app does not say that it saved into the file")
        XCTAssertNotEqual(fileState("fixture.pdf"), before)
    }

    /// Two fingers on a page of text make it larger, and go on doing so while the text is drawn anew.
    func testPinchingAPageOfTextMakesItLarger() {
        resetFiles()
        app.launch()
        button(["Open a file", "فتح ملف"]).tap()
        pickTheFile("fixture.pdf")
        let text = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Namat fixture'")).firstMatch
        XCTAssertTrue(text.waitForExistence(timeout: 60), "The text of the page is not there")
        let before = text.frame.width
        app.webViews.firstMatch.pinch(withScale: 3, velocity: 1)
        let larger = expectation(for: NSPredicate { _, _ in text.frame.width > before * 1.5 }, evaluatedWith: nil)
        wait(for: [larger], timeout: 30)
        keep("pinched")
        print("NAMAT-RESULT pinch: text \(before) wide before, \(text.frame.width) after")
    }
}
