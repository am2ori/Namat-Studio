import PDFKit
import XCTest

/// The shortest path on the app's own interface, in whichever of its two languages the device has.
final class RealPageTests: NamatTestCase {
    private func button(_ names: [String], timeout: TimeInterval = 30,
                        file: StaticString = #filePath, line number: UInt = #line) -> XCUIElement {
        let pattern = names.map { _ in "label BEGINSWITH %@" }.joined(separator: " OR ")
        let found = app.buttons.matching(NSPredicate(format: pattern, argumentArray: names)).firstMatch
        if !found.waitForExistence(timeout: timeout) {
            keep("no-button")
            XCTFail("No button '\(names[0])'", file: file, line: number)
        }
        return found
    }

    /// Each test starts as the app is when first installed: what one leaves unsaved, after a failure above all, is
    /// otherwise brought back in the next, which then is not the test it says it is.
    override func setUpWithError() throws {
        try super.setUpWithError()
        let library = appData().appendingPathComponent("Library")
        for left in ["WebKit", "Application Support/Namat"] {
            let folder = library.appendingPathComponent(left)
            if FileManager.default.fileExists(atPath: folder.path) { try FileManager.default.removeItem(at: folder) }
        }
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
        // The other file is in when its page is in the grid; the way back before that does nothing.
        _ = button(["Page 2", "صفحة 2", "الصفحة 2"], timeout: 60)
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

    /// The app's own container on the host, found as the storage of "On My …" is.
    private func appData() -> URL {
        let data = ProcessInfo.processInfo.environment["SIMULATOR_SHARED_RESOURCES_DIRECTORY"] ?? ""
        let containers = URL(fileURLWithPath: data).appendingPathComponent("Containers/Data/Application")
        let all = (try? FileManager.default.contentsOfDirectory(at: containers, includingPropertiesForKeys: nil)) ?? []
        let found = all.first { container in
            let about = container.appendingPathComponent(".com.apple.mobile_container_manager.metadata.plist")
            return NSDictionary(contentsOf: about)?["MCMMetadataIdentifier"] as? String == "studio.namat.pdf"
        }
        XCTAssertNotNil(found, "No container of the app")
        return found ?? containers
    }

    /// Whether any file under `folder` of the app names the note of a save that was not confirmed, as one byte or two a
    /// letter.
    private func holdsTheNote(_ folder: String) -> Bool {
        let root = appData().appendingPathComponent(folder)
        let forms = [Data("unconfirmedSave".utf8), "unconfirmedSave".data(using: .utf16LittleEndian) ?? Data()]
        return (FileManager.default.enumerator(atPath: root.path)?.allObjects as? [String] ?? []).contains { name in
            guard let data = try? Data(contentsOf: root.appendingPathComponent(name)) else { return false }
            return forms.contains { data.range(of: $0) != nil }
        }
    }

    private var draftFolders: [URL] {
        let drafts = appData().appendingPathComponent("Library/Application Support/Namat/drafts")
        return (try? FileManager.default.contentsOfDirectory(at: drafts, includingPropertiesForKeys: nil)) ?? []
    }

    /// Whether a draft has the date written beside it. The meta is JSON inside JSON, so its quotes are escaped; a date
    /// is written 16 points high.
    private func hasTheDate(_ folder: URL) -> Bool {
        let info = (try? String(contentsOf: folder.appendingPathComponent("info.json"), encoding: .utf8)) ?? ""
        return info.contains("fontSize\\\":16")
    }

    /// The date on the open page.
    private func addTheDate() {
        button(["Fill & sign", "توقيع"], timeout: 240).tap()
        button(["Date", "التاريخ"]).tap()
        button(["Done", "تم"]).tap()
    }

    /// Presses Home, which makes the page send what waits, and says how long the draft took.
    private func secondsUntilKept(_ what: String, _ holds: @escaping () -> Bool) -> TimeInterval {
        XCUIDevice.shared.press(.home)
        let pressed = Date()
        let kept = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in holds() }, object: nil)
        if XCTWaiter().wait(for: [kept], timeout: 60) != .completed {
            // What there is instead: the draft that did not come is the question.
            for folder in draftFolders {
                let files = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
                let sizes = files.map { name -> String in
                    let size = (try? FileManager.default.attributesOfItem(atPath: folder.appendingPathComponent(name).path))?[.size]
                    return "\(name)=\(size as? Int ?? -1)"
                }
                print("NAMAT-RESULT a draft folder holds \(sizes.joined(separator: " ")), with the date: \(hasTheDate(folder))")
            }
            print("NAMAT-RESULT draft folders: \(draftFolders.count); the app's state: \(app.state.rawValue)")
            keep("no-draft")
            XCTFail("No draft of \(what) 60 s after Home")
        }
        // The expectation looks once a second, so the figure is up to a second and a little too high.
        let seconds = Date().timeIntervalSince(pressed)
        print("NAMAT-RESULT the draft of \(what) was there \(String(format: "%.1f", seconds)) s after Home")
        return seconds
    }

    private func mark(_ phase: String) {
        print("NAMAT-MARK \(phase) \(Int(Date().timeIntervalSince1970))")
    }

    /// Unsaved work outlives the web view's storage being emptied, and is what "save" then writes.
    func testUnsavedWorkSurvivesAnEmptiedWebStorage() {
        resetFiles()
        app.launch()
        button(["Open a file", "فتح ملف"]).tap()
        pickTheFile("fixture.pdf")
        button(["Pages", "الصفحات"]).tap()
        button(["Rotate all", "تدوير الكل"]).tap()
        button(["Done", "تم"]).tap()
        addTheDate()
        let seconds = secondsUntilKept("a small file") {
            self.draftFolders.contains { folder in
                self.hasTheDate(folder)
                    && PDFDocument(url: folder.appendingPathComponent("data"))?.page(at: 0)?.rotation == 90
            }
        }
        // A person who swipes the app away leaves it about five seconds.
        XCTAssertLessThan(seconds, 5, "A draft this late is lost when the app is swiped away")
        app.terminate()

        // Where the web view keeps its databases differs between systems: all of its folder goes.
        let storage = appData().appendingPathComponent("Library/WebKit")
        let databases = (FileManager.default.enumerator(atPath: storage.path)?.allObjects as? [String] ?? [])
            .filter { $0.lowercased().contains("indexeddb") }
        XCTAssertFalse(databases.isEmpty, "There is no database of the page under \(storage.path): nothing to empty")
        print("NAMAT-RESULT the page's database was at Library/WebKit/\(databases.min { $0.count < $1.count } ?? "")")
        XCTAssertNoThrow(try FileManager.default.removeItem(at: storage), "The web view's storage cannot be emptied")

        app.launch()
        button(["fixture"]).tap()
        // In the reader these words are part of the button with the file's name, not a text of their own.
        let unsaved = app.descendants(matching: .any).matching(
            NSPredicate(format: "label CONTAINS 'Unsaved changes' OR label CONTAINS 'تعديلات غير محفوظة'")).firstMatch
        XCTAssertTrue(unsaved.waitForExistence(timeout: 60), "The app does not say there is unsaved work")
        keep("came-back")
        button(["Save", "حفظ"]).tap()
        let saved = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS 'Saved into the file' OR label CONTAINS 'حُفظ في الملف'")).firstMatch
        XCTAssertTrue(saved.waitForExistence(timeout: 60), "The app does not say that it saved into the file")
        let page = PDFDocument(url: onMyDevice().appendingPathComponent("fixture.pdf"))?.page(at: 0)
        XCTAssertEqual(page?.rotation, 90, "The turned page is not in the saved file")
        let text = page?.string ?? ""
        let annotations = page?.annotations.compactMap(\.contents).joined() ?? ""
        XCTAssertTrue((text + annotations).contains { $0.isNumber }, "The date is not in the saved file: \(text)")
    }

    /// The page is ended while its save is at work. The save goes on, and the document, opened again, is known to be
    /// saved: nothing is left to save and the app says so.
    func testASaveThatOutlivesItsPageIsConfirmedWhenTheDocumentIsOpenedAgain() {
        resetFiles()
        let before = fileState("fixture.pdf")
        app.launchArguments = ["-NamatHoldSave"]
        app.launch()
        button(["Open a file", "فتح ملف"]).tap()
        pickTheFile("fixture.pdf")
        button(["Pages", "الصفحات"]).tap()
        button(["Rotate all", "تدوير الكل"]).tap()
        button(["Done", "تم"]).tap()
        let stalled = XCTDarwinNotificationExpectation(notificationName: "studio.namat.pdf.test.save-stalled")
        button(["Save", "حفظ"]).tap()
        wait(for: [stalled], timeout: 60)
        XCTAssertGreaterThan(WebProcesses.killAll(), 0, "No web content process was found")
        // The new page's first screen is up while the save is still held.
        let heading = app.buttons.matching(
            NSPredicate(format: "label CONTAINS 'open documents' OR label CONTAINS 'المستندات المفتوحة'")).firstMatch
        XCTAssertTrue(heading.waitForNonExistence(timeout: 30), "The old page is still there")
        XCTAssertTrue(button(["fixture", "Open a file", "فتح ملف"], timeout: 60).exists)
        keep("new-page")
        XCTAssertEqual(fileState("fixture.pdf"), before)
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(),
                                             CFNotificationName("studio.namat.pdf.test.save-go-on" as CFString), nil, nil, true)
        let saved = expectation(for: NSPredicate { _, _ in self.fileState("fixture.pdf") != before }, evaluatedWith: nil)
        wait(for: [saved], timeout: 60)
        // For the report, should the save not be known: is the note of it still kept anywhere?
        print("NAMAT-RESULT the note of the save is in the web storage: \(holdsTheNote("Library/WebKit")), "
              + "in a draft: \(holdsTheNote("Library/Application Support/Namat/drafts"))")
        if !heading.waitForExistence(timeout: 5) { button(["fixture"]).tap() }
        let confirmed = app.descendants(matching: .any).matching(
            NSPredicate(format: "label CONTAINS 'The save is confirmed' OR label CONTAINS 'تأكد الحفظ'")).firstMatch
        XCTAssertTrue(confirmed.waitForExistence(timeout: 60), "The app does not say that the save is confirmed")
        XCTAssertTrue(heading.waitForExistence(timeout: 30))
        print("NAMAT-RESULT the heading button reads: \(heading.label)")
        XCTAssertTrue(heading.label.contains("Nothing to save") || heading.label.contains("لا تعديلات للحفظ"), heading.label)
        XCTAssertEqual(PDFDocument(url: onMyDevice().appendingPathComponent("fixture.pdf"))?.page(at: 0)?.rotation, 90)
    }

    /// The same for a large file with one mark: its content is not changed, so the app copies it itself.
    func testTheDraftOfALargeFileIsThereSoonAfterHome() {
        resetFiles(large: 150)
        app.launch()
        button(["Open a file", "فتح ملف"]).tap()
        pickTheFile("large.pdf")
        let large = onMyDevice().appendingPathComponent("large.pdf").path
        let whole = (try? FileManager.default.attributesOfItem(atPath: large))?[.size] as? Int ?? 0
        XCTAssertGreaterThan(whole, 140 << 20, "The large file is not large")
        let picked = Date()
        let chip = app.buttons.matching(NSPredicate(format: "label CONTAINS '1 / 30'")).firstMatch
        XCTAssertTrue(chip.waitForExistence(timeout: 240), "The large file did not open")
        print("NAMAT-RESULT 150 MB: the page showed \(String(format: "%.1f", Date().timeIntervalSince(picked))) s after the file was picked")
        // Ten seconds with the file open, for the memory notes of the machine.
        mark("large-open")
        _ = app.buttons["never"].waitForExistence(timeout: 10)
        mark("done")
        addTheDate()
        let seconds = secondsUntilKept("a file of 150 MB") {
            self.draftFolders.contains { folder in
                let data = folder.appendingPathComponent("data").path
                let size = (try? FileManager.default.attributesOfItem(atPath: data))?[.size] as? Int ?? 0
                return size >= whole && self.hasTheDate(folder)
            }
        }
        XCTAssertLessThan(seconds, 5, "A draft this late is lost when the app is swiped away")
        resetFiles()
    }

    /// The app begins in the language the system has for it.
    func testStartsInTheLanguageOfThePhone() {
        for (language, open) in [("en", "Open a file"), ("ar", "فتح ملف")] {
            app.terminate()
            app.launchArguments = ["-AppleLanguages", "(\(language))"]
            app.launch()
            _ = button([open])
            keep("language-\(language)")
        }
        app.launchArguments = []
    }

    /// The reader held sideways in Arabic, with its bars and without: pictures to look at, and no button at the very
    /// edge where the camera's island is.
    func testReaderSidewaysInArabic() {
        resetFiles()
        app.launchArguments = ["-AppleLanguages", "(ar)", "-AppleLocale", "ar_SA"]
        app.launch()
        button(["فتح ملف"]).tap()
        pickTheFile("fixture.pdf")
        XCUIDevice.shared.orientation = .landscapeLeft
        let save = button(["حفظ"])
        let turned = expectation(for: NSPredicate { _, _ in self.app.windows.firstMatch.frame.width > self.app.windows.firstMatch.frame.height },
                                 evaluatedWith: nil)
        wait(for: [turned], timeout: 30)
        XCTAssertTrue(save.waitForExistence(timeout: 30))
        keep("sideways-bars")
        let width = app.windows.firstMatch.frame.width
        // Only a long phone has a camera island or a notch; an iPhone SE is 16 by 9.
        let height = app.windows.firstMatch.frame.height
        let island: CGFloat = UIDevice.current.userInterfaceIdiom == .phone && width / height > 2 ? 44 : 0
        for found in app.buttons.allElementsBoundByIndex where found.isHittable {
            // The arrow of "back" is mirrored in Arabic, and WebKit reports the frame of a button with a mirrored
            // icon up to a button's quarter beside where it is drawn (1158 to 1218 for 48 points at 1158).
            let mirrored = found.label == "العودة إلى الملفات" || found.label == "Back to files"
            let off: CGFloat = mirrored ? 12 : 0
            XCTAssertGreaterThanOrEqual(found.frame.minX, island - off, "\(found.label) is under the island's side")
            XCTAssertLessThanOrEqual(found.frame.maxX, width - island + off, "\(found.label) is under the island's side")
        }
        // A tap on the page hides the bars.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        let hidden = expectation(for: NSPredicate { _, _ in !save.exists || !save.isHittable }, evaluatedWith: nil)
        wait(for: [hidden], timeout: 30)
        keep("sideways-no-bars")
        app.launchArguments = []
    }
}
