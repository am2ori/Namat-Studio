import XCTest

/// Why the picker of iOS 27 does not open another app's folder. One way each, with its own line in the log. They go when
/// the question is settled.
final class PickerTrials: NamatTestCase {
    private func folder(in app: XCUIApplication) -> XCUIElement {
        app.cells.matching(NSPredicate(format: "identifier BEGINSWITH 'FileOwner' OR label BEGINSWITH 'FileOwner'")).firstMatch
    }

    private func file(in app: XCUIApplication) -> XCUIElement {
        app.cells.matching(NSPredicate(format: "identifier BEGINSWITH 'fixture' OR label BEGINSWITH 'fixture'")).firstMatch
    }

    /// "Browse", then "On My …", until the other app's folder is on the screen.
    private func goToTheDevice(in app: XCUIApplication) {
        let folder = folder(in: app)
        if folder.waitForExistence(timeout: 5) { return }
        let browse = app.buttons["Browse"].firstMatch
        if browse.waitForExistence(timeout: 10) { browse.tap() }
        if folder.waitForExistence(timeout: 3) { return }
        let device = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'On My iP'")).firstMatch
        if !device.waitForExistence(timeout: 5) && browse.exists { browse.tap() }
        XCTAssertTrue(device.waitForExistence(timeout: 20), "No 'On My …'")
        device.tap()
        XCTAssertTrue(folder.waitForExistence(timeout: 20), "The other app's folder is not shown")
    }

    /// Picked: saved into, the app ended, found again and saved into once more, compared in the other app.
    private func finishTheRoundTrip() {
        let picked = waitFor("picked ")
        XCTAssertEqual(value("canOverwrite", in: picked), "true", picked)
        press("save into")
        let saving = waitFor("saving ")
        waitFor("overwrite saved")
        XCTAssertEqual(value("hash", in: ownerState("fixture.pdf")), value("hash", in: saving))
        app.terminate()
        startApp()
        press("reopen")
        waitFor("reopened ")
        press("save into")
        let again = waitFor("saving ")
        waitFor("overwrite saved")
        XCTAssertEqual(value("hash", in: ownerState("fixture.pdf")), value("hash", in: again))
        print("NAMAT-RESULT \(name): opened, saved in place, reopened")
    }

    /// The same tap on the same folder, in the system's own Files app.
    func testTrialTheFilesApp() {
        resetFiles()
        let files = XCUIApplication(bundleIdentifier: "com.apple.DocumentsApp")
        files.terminate()
        files.launch()
        goToTheDevice(in: files)
        folder(in: files).tap()
        let opened = file(in: files).waitForExistence(timeout: 10)
        keep("files-app")
        XCTAssertTrue(opened, "The tap does not open the folder in the Files app either")
    }

    /// The picker that allows several files; the other tests ask for one (`multiple: false`).
    func testTrialAPickerForSeveralFiles() {
        resetFiles()
        startApp()
        press("pick several")
        goToTheDevice(in: app)
        folder(in: app).tap()
        let opened = file(in: app).waitForExistence(timeout: 10)
        keep("several")
        XCTAssertTrue(opened, "The folder does not open in the picker for several files either")
    }

    func testTrialSearchInThePicker() {
        resetFiles()
        startApp()
        press("pick")
        goToTheDevice(in: app)
        let button = app.buttons["Search"].firstMatch
        if button.waitForExistence(timeout: 5) { button.tap() }
        let field = app.searchFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10), "No search field")
        field.tap()
        field.typeText("fixture")
        let found = file(in: app)
        let shown = found.waitForExistence(timeout: 20)
        keep("search")
        XCTAssertTrue(shown, "The search does not find the file")
        found.tap()
        finishTheRoundTrip()
    }

    func testTrialTheListView() {
        resetFiles()
        startApp()
        press("pick")
        goToTheDevice(in: app)
        let menu = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'DOC.itemCollectionMenuButton' OR label == 'More'")).firstMatch
        XCTAssertTrue(menu.waitForExistence(timeout: 10), "No menu")
        menu.tap()
        let list = app.buttons["List"].firstMatch
        XCTAssertTrue(list.waitForExistence(timeout: 10), "No list view in the menu")
        list.tap()
        keep("list")
        folder(in: app).tap()
        let found = file(in: app)
        XCTAssertTrue(found.waitForExistence(timeout: 10), "The folder does not open in the list view")
        found.tap()
        finishTheRoundTrip()
    }

    /// The picker opened in the folder itself, which only the debug build can be asked for.
    func testTrialAPickerThatStartsInTheFolder() {
        resetFiles()
        owner.activate()
        let path = owner.staticTexts.matching(NSPredicate(format: "label BEGINSWITH '/'")).firstMatch
        XCTAssertTrue(path.waitForExistence(timeout: 30))
        startApp(["-NamatPickerIn", path.label])
        press("pick")
        let found = file(in: app)
        let shown = found.waitForExistence(timeout: 20)
        keep("starts-in-folder")
        XCTAssertTrue(shown, "The picker does not show the folder it was asked to start in")
        found.tap()
        finishTheRoundTrip()
    }
}
