import XCTest

final class DocumentTests: NamatTestCase {
    func testOpenThroughThePickerSaveIntoTheSameFileAndReopenAfterARestart() {
        resetFiles()
        let before = ownerState("fixture.pdf")
        startApp()
        pickFromOwner("fixture.pdf")
        let picked = waitFor("picked ")
        XCTAssertEqual("size=\(value("size", in: picked)) hash=\(value("hash", in: picked))", before)
        XCTAssertEqual(value("canOverwrite", in: picked), "true", picked)
        XCTAssertEqual(value("isLasting", in: picked), "true", picked)

        press("save into")
        let saving = waitFor("saving ")
        waitFor("overwrite saved")
        let after = ownerState("fixture.pdf")
        XCTAssertNotEqual(after, before)
        XCTAssertEqual(value("hash", in: after), value("hash", in: saving))
        keep("saved")

        // Ended and started again: the same document, from the same place, and saving into it still works.
        app.terminate()
        startApp()
        press("reopen")
        let reopened = waitFor("reopened ")
        XCTAssertEqual("size=\(value("size", in: reopened)) hash=\(value("hash", in: reopened))", after)
        press("save into")
        let again = waitFor("saving ")
        waitFor("overwrite saved")
        XCTAssertEqual(value("hash", in: ownerState("fixture.pdf")), value("hash", in: again))
    }

    func testTheAppEndedInTheMiddleOfASaveLeavesTheOldDocument() {
        resetFiles()
        let before = ownerState("fixture.pdf")
        startApp(["-NamatStallSave"])
        pickFromOwner("fixture.pdf")
        waitFor("picked ")
        let stalled = XCTDarwinNotificationExpectation(notificationName: "studio.namat.pdf.test.save-stalled")
        press("save into")
        wait(for: [stalled], timeout: 60)
        app.terminate()
        XCTAssertEqual(ownerState("fixture.pdf"), before)
        // And the app starts again and can save it after all.
        startApp()
        press("reopen")
        waitFor("reopened ")
        press("save into")
        waitFor("overwrite saved")
        XCTAssertNotEqual(ownerState("fixture.pdf"), before)
    }

    /// "Share to" from another app, the app not running: the document arrives once and can be saved into.
    func testSentFromAnotherAppAtAColdStartAndWhileRunning() {
        resetFiles()
        let before = ownerState("fixture.pdf")
        shareFromOwner("fixture.pdf")
        let arrived = waitFor("waiting ", timeout: 60)
        XCTAssertEqual(value("hash", in: arrived), value("hash", in: before), arrived)
        keep("cold")
        XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'name=fixture'")).count, 1)

        shareFromOwner("second.pdf")
        let sent = waitFor("sent name=second.pdf", timeout: 60)
        XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'name=second'")).count, 1, sent)
        if value("canOverwrite", in: sent) == "true" {
            press("save into")
            let saving = waitFor("saving ")
            waitFor("overwrite saved")
            XCTAssertEqual(value("hash", in: ownerState("second.pdf")), value("hash", in: saving))
        } else {
            XCTFail("A document from an app that allows opening in place cannot be saved into: \(sent)")
        }
    }

    /// A large document goes to the page and back byte for byte. The machine notes the memory beside it.
    func testALargeFileOpensAndSaves() {
        let megabytes = 300
        resetFiles(["-large", "\(megabytes)"])
        let before = ownerState("large.pdf")
        startApp()
        mark("open")
        pickFromOwner("large.pdf")
        let picked = waitFor("picked ", timeout: 300)
        XCTAssertEqual("size=\(value("size", in: picked)) hash=\(value("hash", in: picked))", before)
        print("NAMAT-RESULT large \(picked)")
        // The page lets go of the copy before the save begins.
        mark("save")
        press("save into")
        let saving = waitFor("saving ", timeout: 300)
        waitFor("overwrite saved", timeout: 600)
        mark("saved")
        mark("done")
        XCTAssertEqual(value("hash", in: ownerState("large.pdf")), value("hash", in: saving))
        resetFiles()
    }

    /// The system ends the page's process before the page said it has an arrived document: the new page gets it again,
    /// and once released it is gone.
    func testAnArrivalComesAgainAfterThePageWasKilledBeforeReleasingIt() {
        resetFiles()
        startApp()
        press("unhold")
        press("hold")
        waitFor("holding")
        shareFromOwner("fixture.pdf")
        let sent = waitFor("sent name=fixture.pdf", timeout: 60)
        killThePageAndWaitForANewOne()
        let again = waitFor("waiting name=fixture.pdf", timeout: 60)
        XCTAssertEqual(value("hash", in: again), value("hash", in: sent))
        press("unhold")
        waitFor("not holding")
        // The page after this one releases it, and the one after that does not get it any more.
        killThePageAndWaitForANewOne()
        waitFor("waiting name=fixture.pdf", timeout: 60)
        killThePageAndWaitForANewOne()
        XCTAssertFalse(line("waiting ").exists)
    }

    /// 64 KB at the start, in the middle and at the end of a large copy, against the same places of the whole file.
    func testPartsOfALargeFile() {
        resetFiles(["-large", "300"])
        startApp()
        mark("parts-before")
        press("pick parts")
        pickTheFile("large.pdf")
        for place in ["start", "middle", "end"] {
            let part = waitFor("part at=\(place) ", timeout: 120)
            XCTAssertEqual(value("status", in: part), "206", part)
            XCTAssertEqual(value("bytes", in: part), "65536", part)
            print("NAMAT-RESULT \(part)")
        }
        waitFor("parts read")
        // The memory notes are taken twice a second: a moment of rest to be seen in them.
        mark("parts-after")
        _ = line("never").waitForExistence(timeout: 3)
        mark("whole")
        press("whole")
        let whole = waitFor("whole ", timeout: 300)
        XCTAssertEqual(value("equal", in: whole), "true", whole)
        mark("done")
        resetFiles()
    }

    /// A moment the memory notes of the machine are cut at.
    private func mark(_ phase: String) {
        print("NAMAT-MARK \(phase) \(Int(Date().timeIntervalSince1970))")
    }

    private func shareFromOwner(_ name: String) {
        owner.activate()
        let button = owner.buttons["share \(name)"].firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: 30))
        button.tap()
        let target = owner.cells.matching(NSPredicate(format: "label BEGINSWITH 'Namat'")).firstMatch
        if !target.waitForExistence(timeout: 30) { keep("no-share-target") }
        XCTAssertTrue(target.exists, "Namat PDF is not offered in the share sheet")
        target.tap()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 60))
    }

    func testShareAndPrintDialogsAndSaveAs() {
        resetFiles()
        startApp()
        pickFromOwner("fixture.pdf")
        waitFor("picked ")

        press("share")
        let sheet = app.otherElements["ActivityListView"].firstMatch
        XCTAssertTrue(sheet.waitForExistence(timeout: 30), "No share sheet")
        keep("share")
        closeSheet()
        waitFor("share cancelled")

        press("print")
        let printer = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label == 'Printer' OR label == 'Copies' OR label BEGINSWITH 'Paper Size' OR label == 'Options'"))
            .firstMatch
        XCTAssertTrue(printer.waitForExistence(timeout: 30), "No print dialog")
        keep("print")
        closeSheet()
        waitFor("print cancelled")

        press("save as")
        let save = app.navigationBars.buttons.matching(NSPredicate(format: "label == 'Save' OR label == 'Move'")).firstMatch
        let folder = app.cells.matching(NSPredicate(format: "identifier BEGINSWITH 'FileOwner' OR label BEGINSWITH 'FileOwner'")).firstMatch
        browseToOwner(until: folder)
        keep("save-as")
        XCTAssertTrue(save.waitForExistence(timeout: 20), "No button that saves")
        save.tap()
        waitFor("saveAs saved", timeout: 60)
        let saved = waitFor("after-save-as ")
        XCTAssertEqual(value("canOverwrite", in: saved), "true", saved)
        XCTAssertEqual(value("hash", in: ownerState("saved copy.pdf")), value("hash", in: saved))
    }

    private func closeSheet() {
        let close = app.buttons.matching(NSPredicate(format: "label == 'Close' OR label == 'Cancel' OR identifier == 'Close'")).firstMatch
        if close.waitForExistence(timeout: 5) {
            close.tap()
        } else {
            // A popover on iPad closes with a tap beside it.
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.05)).tap()
        }
    }
}
