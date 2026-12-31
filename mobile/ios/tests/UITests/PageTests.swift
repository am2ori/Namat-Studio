import XCTest

final class PageTests: NamatTestCase {
    func testTurningTheDevice() {
        startApp()
        press("window")
        let upright = waitFor("window ")
        XCUIDevice.shared.orientation = .landscapeLeft
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
        let turned = expectation(for: NSPredicate { _, _ in
            self.press("window")
            return self.line("window ").label != upright
        }, evaluatedWith: nil)
        wait(for: [turned], timeout: 30)
        keep("landscape")
    }

    func testAFieldAtTheBottomStaysAboveTheKeyboard() {
        startApp()
        let field = app.textFields["bottom field"].firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 30))
        field.tap()
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 30), "No keyboard: is a hardware keyboard connected?")
        let above = expectation(for: NSPredicate { _, _ in field.frame.maxY <= keyboard.frame.minY && field.isHittable },
                                evaluatedWith: nil)
        wait(for: [above], timeout: 15)
        field.typeText("abc")
        XCTAssertEqual(field.value as? String, "abc")
        keep("keyboard")
    }

    /// What the page receives of a finger. A pencil cannot be had on a simulator.
    func testPointerEventsOfAFinger() {
        startApp()
        app.staticTexts["ready"].firstMatch.tap()
        let down = waitFor("pointerdown ")
        XCTAssertEqual(value("pointerType", in: down), "touch", down)
        keep("pointer")
        let attachment = XCTAttachment(string: down)
        attachment.lifetime = .keepAlways
        add(attachment)
        print("NAMAT-RESULT \(down)")
    }

    /// The system's picture picker: the picture arrives and nothing ever asks for a permission.
    func testAPictureFromTheSystemsPickerWithoutAnyPermission() {
        startApp()
        press("pick picture")
        // The thumbnails of the grid, and not the icon of the note about privacy above them.
        let photo = app.images.matching(identifier: "PXGGridLayout-Info").firstMatch
        XCTAssertTrue(photo.waitForExistence(timeout: 30), "The picture picker does not show a photo")
        XCTAssertFalse(XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts.firstMatch.exists,
                       "The system asked for a permission")
        keep("picture-picker")
        photo.tap()
        let picture = waitFor("picture ", timeout: 60)
        XCTAssertNotEqual(value("width", in: picture), "0", picture)
    }

    func testKeptTextsOutliveTheApp() {
        startApp()
        press("unkeep")
        waitFor("kept removed=null")
        press("keep")
        waitFor("kept after=signed1")
        app.terminate()
        startApp()
        press("keep")
        waitFor("kept before=signed1")
    }

    /// The system ends the web view's process when memory is short. The page must come back.
    func testThePageComesBackWhenItsProcessIsKilled() throws {
        startApp()
        let first = waitFor("loaded ")
        let killed = WebProcesses.killAll()
        print("NAMAT-RESULT killed \(killed) web content processes")
        XCTAssertGreaterThan(killed, 0, "No web content process was found")
        let back = expectation(for: NSPredicate { _, _ in
            let now = self.line("loaded ")
            return now.exists && now.label != first
        }, evaluatedWith: nil)
        wait(for: [back], timeout: 60)
        waitFor("ready")
        keep("back")
    }
}
