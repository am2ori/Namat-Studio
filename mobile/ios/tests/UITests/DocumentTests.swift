import XCTest

final class DocumentTests: NamatTestCase {
    func testOpenThroughThePickerSaveIntoTheSameFileAndReopenAfterARestart() {
        resetFiles()
        let before = fileState("fixture.pdf")
        startApp()
        pickFromDevice("fixture.pdf")
        let picked = waitFor("picked ")
        XCTAssertEqual("size=\(value("size", in: picked)) hash=\(value("hash", in: picked))", before)
        XCTAssertEqual(value("canOverwrite", in: picked), "true", picked)
        XCTAssertEqual(value("isLasting", in: picked), "true", picked)
        XCTAssertEqual(value("sha", in: picked), "ok", picked)
        XCTAssertTrue(line("coming fixture.pdf").exists, "The page was not told that the file is on its way")

        press("save into")
        let saving = waitFor("saving ")
        waitFor("overwrite saved")
        let after = fileState("fixture.pdf")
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
        XCTAssertEqual(value("hash", in: fileState("fixture.pdf")), value("hash", in: again))
    }

    func testTheAppEndedInTheMiddleOfASaveLeavesTheOldDocument() {
        resetFiles()
        let before = fileState("fixture.pdf")
        startApp(["-NamatStallSave"])
        pickFromDevice("fixture.pdf")
        waitFor("picked ")
        let stalled = XCTDarwinNotificationExpectation(notificationName: "studio.namat.pdf.test.save-stalled")
        press("save into")
        wait(for: [stalled], timeout: 60)
        app.terminate()
        XCTAssertEqual(fileState("fixture.pdf"), before)
        // And the app starts again and can save it after all.
        startApp()
        press("reopen")
        waitFor("reopened ")
        press("save into")
        waitFor("overwrite saved")
        XCTAssertNotEqual(fileState("fixture.pdf"), before)
    }

    /// The page is ended while a save is at work: the save goes on to its end, and the next page, which asks for the
    /// document while the save is still held, gets it only then, with the new content.
    func testASaveGoesOnWhenThePageIsEndedAndTheDocumentOpensAfterIt() {
        resetFiles()
        let before = fileState("fixture.pdf")
        startApp(["-NamatHoldSave"])
        pickFromDevice("fixture.pdf")
        let picked = waitFor("picked ")
        XCTAssertEqual("size=\(value("size", in: picked)) hash=\(value("hash", in: picked))", before, "Another file was picked")
        let stalled = XCTDarwinNotificationExpectation(notificationName: "studio.namat.pdf.test.save-stalled")
        press("save into")
        let saving = waitFor("saving ")
        wait(for: [stalled], timeout: 60)
        killThePageAndWaitForANewOne(untilReady: false)
        press("reopen")
        XCTAssertFalse(line("reopened ").waitForExistence(timeout: 3), "The document was opened while it was being saved")
        XCTAssertEqual(fileState("fixture.pdf"), before)
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(),
                                             CFNotificationName("studio.namat.pdf.test.save-go-on" as CFString), nil, nil, true)
        let reopened = waitFor("reopened ", timeout: 60)
        XCTAssertEqual(value("hash", in: reopened), value("hash", in: saving))
        XCTAssertEqual(value("hash", in: fileState("fixture.pdf")), value("hash", in: saving))
    }

    /// A page that never says it has a picked document, and saves into it. The copy from the picking is older than the
    /// file from then on, so no later page is given it: that page would take the save for unsaved work.
    func testADocumentThatWasSavedIsNotSentAgainAsItWasBefore() {
        resetFiles()
        startApp()
        press("hold")
        pickFromDevice("fixture.pdf")
        waitFor("picked ")
        press("save into")
        let saving = waitFor("saving ")
        waitFor("overwrite saved")
        killThePageAndWaitForANewOne()
        XCTAssertFalse(line("waiting name=").waitForExistence(timeout: 10))
        XCTAssertFalse(line("sent name=").exists || line("waiting failed=").exists || line("sent failed=").exists)
        press("reopen")
        XCTAssertEqual(value("hash", in: waitFor("reopened ")), value("hash", in: saving))
        press("unhold")
    }

    /// The control of the test above: without a save, the same document does reach the next page again.
    func testAPickThatNothingWasDoneWithReachesTheNextPage() {
        resetFiles()
        startApp()
        press("hold")
        pickFromDevice("fixture.pdf")
        let picked = waitFor("picked ")
        killThePageAndWaitForANewOne()
        XCTAssertEqual(value("hash", in: waitForArrival("fixture.pdf")), value("hash", in: picked))
        press("unhold")
    }

    /// The one test of a file in another app's own folder. It does not run on iOS 27 (run-ui.sh): there the
    /// simulator's Files app itself does not open such a folder.
    func testAnotherAppsFolderOpenSaveInPlaceAndReopen() {
        resetOwnerFiles()
        resetFiles()
        startApp()
        pickFromOwnersFolder("fixture.pdf")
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
    }

    /// "Share to" from another app, the app not running: the document arrives once and can be saved into.
    func testSentFromAnotherAppAtAColdStartAndWhileRunning() {
        resetOwnerFiles()
        let before = ownerState("fixture.pdf")
        let since = Date().timeIntervalSince1970
        shareFromOwner("fixture.pdf")
        shareAgainIfTheSystemHandedNothing("fixture.pdf", since: since)
        let arrived = waitForArrival("fixture.pdf")
        XCTAssertEqual(value("hash", in: arrived), value("hash", in: before), arrived)
        keep("cold")
        XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'name=fixture'")).count, 1)

        shareFromOwner("second.pdf")
        let sent = waitFor("sent name=second.pdf", timeout: 60)
        XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'name=second'")).count, 1, sent)
        XCTAssertEqual(value("canOverwrite", in: sent), "true", sent)
        press("save into")
        let saving = waitFor("saving ")
        waitFor("overwrite saved")
        XCTAssertEqual(value("hash", in: ownerState("second.pdf")), value("hash", in: saving))
    }

    /// This first share has now and then opened the app with nothing in it on the iOS 27 simulators, and the app's own
    /// notes said that the system handed it no address. Only then is the file shared once more, and the run says so.
    /// An address that was handed over and did not reach the page is the app's fault and gets no second try, and neither
    /// does a second miss.
    private func shareAgainIfTheSystemHandedNothing(_ name: String, since: TimeInterval) {
        let arrival = app.staticTexts.matching(
            NSPredicate(format: "label BEGINSWITH %@ OR label BEGINSWITH %@", "waiting name=\(name)", "sent name=\(name)")).firstMatch
        if arrival.waitForExistence(timeout: 60) { return }
        let noted = trace.filter { (Double($0.prefix { $0 != " " }) ?? 0) >= since - 1 }
        // The notes have to be there for their silence to say anything.
        guard noted.contains(where: { $0.contains("the scene connects with 0 ") }) else { return }
        let handed = "(hands over|connects with|asked to open|being connected with) [1-9]|continues an activity"
        guard !noted.contains(where: { $0.range(of: handed, options: .regularExpression) != nil }) else { return }
        keep("handed-nothing")
        print("NAMAT-MISS \(since): the system opened the app and handed it nothing; \(name) is shared a second time")
        shareFromOwner(name)
    }

    /// The same cold start again and again: a document that is now and then lost would be the worst of faults.
    func testSentFromAnotherAppTenColdStarts() {
        resetOwnerFiles()
        var ways: [String] = []
        for round in 1...10 {
            app.terminate()
            shareFromOwner("fixture.pdf")
            let arrived = waitForArrival("fixture.pdf")
            ways.append(String(arrived.prefix { $0 != " " }))
            waitFor("ready")
            XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'name=fixture'")).count, 1,
                           "round \(round)")
        }
        print("NAMAT-RESULT ten cold starts, how the document came: \(ways.joined(separator: " "))")
    }

    /// The system ends the page's process before the page said it has an arrived document: the new page gets it once
    /// more, and if that one ends too, the page after it is told the name and not given it again.
    func testAnArrivalComesOnceMoreAfterThePageWasKilled() {
        resetOwnerFiles()
        startApp()
        press("unhold")
        press("hold")
        waitFor("holding")
        shareFromOwner("fixture.pdf")
        let sent = waitForArrival("fixture.pdf")
        killThePageAndWaitForANewOne()
        // Waiting when the page asks, or sent to its listener a moment before: the order of the two is not given.
        let again = waitForArrival("fixture.pdf")
        XCTAssertEqual(value("hash", in: again), value("hash", in: sent))
        killThePageAndWaitForANewOne()
        let told = app.staticTexts.matching(
            NSPredicate(format: "label == 'waiting failed=fixture.pdf' OR label == 'sent failed=fixture.pdf'")).firstMatch
        XCTAssertTrue(told.waitForExistence(timeout: 30), "The person is not told about the document")
        XCTAssertFalse(line("waiting name=").exists || line("sent name=").exists)
        press("unhold")
    }

    /// A page that was ended releases nothing: what it held goes when the next one starts.
    func testANewPageFindsTheOldOnesCopiesGone() {
        resetFiles()
        startApp()
        press("pick parts")
        pickTheFile("fixture.pdf")
        waitFor("parts read")
        press("old copy")
        waitFor("old copy there")
        killThePageAndWaitForANewOne()
        press("old copy")
        waitFor("old copy gone")
        pickFromDevice("fixture.pdf")
        waitFor("picked ")
    }

    /// The system ends the page's process while the picker is answering: the choice reaches the next page. The second
    /// half is the control, with the writing down switched off: the document is lost, so the first half means something.
    func testAChoiceOfThePickerSurvivesThePageBeingEndedAsItAnswers() {
        endThePageAsThePickerAnswers([])
        let came = waitForArrival("fixture.pdf")
        XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'name=fixture'")).count, 1, came)
    }

    func testControlWithoutWritingDownTheChoiceIsLost() {
        endThePageAsThePickerAnswers(["-NamatForgetPicks"])
        XCTAssertFalse(line("waiting name=").waitForExistence(timeout: 15))
        XCTAssertFalse(line("sent name=").exists)
    }

    private func endThePageAsThePickerAnswers(_ more: [String]) {
        resetFiles()
        startApp(["-NamatEndPageOnPick"] + more)
        let answering = XCTDarwinNotificationExpectation(notificationName: "studio.namat.pdf.test.picker-answering")
        pickFromDevice("fixture.pdf")
        wait(for: [answering], timeout: 60)
        killThePageAndWaitForANewOne()
    }

    /// Waiting when the page asked, or sent to it a moment later: both are right.
    private func waitForArrival(_ name: String, file: StaticString = #filePath, line number: UInt = #line) -> String {
        let element = app.staticTexts.matching(
            NSPredicate(format: "label BEGINSWITH %@ OR label BEGINSWITH %@", "waiting name=\(name)", "sent name=\(name)")).firstMatch
        if !element.waitForExistence(timeout: 60) {
            keep("no-arrival")
            XCTFail("\(name) did not arrive", file: file, line: number)
        }
        return element.label
    }

    // A large document goes to the page and back byte for byte. The machine notes the memory beside it.
    func testALargeFileOf050MegabytesOpensAndSaves() { openAndSave(megabytes: 50) }
    func testALargeFileOf150MegabytesOpensAndSaves() { openAndSave(megabytes: 150) }
    func testALargeFileOf300MegabytesOpensAndSaves() { openAndSave(megabytes: 300) }

    private func openAndSave(megabytes: Int) {
        resetFiles(large: megabytes)
        let before = fileState("large.pdf")
        startApp()
        mark("open-\(megabytes)")
        pickFromDevice("large.pdf")
        let picked = waitFor("picked ", timeout: 300)
        XCTAssertEqual("size=\(value("size", in: picked)) hash=\(value("hash", in: picked))", before)
        print("NAMAT-RESULT \(picked)")
        // The page has let go of the copy before the save begins.
        mark("save-\(megabytes)")
        press("save into")
        let saving = waitFor("saving ", timeout: 300)
        waitFor("overwrite saved", timeout: 600)
        mark("done")
        XCTAssertEqual(value("hash", in: fileState("large.pdf")), value("hash", in: saving))
        resetFiles()
    }

    /// 64 KB at the start, in the middle and at the end of a large copy, against the same places of the whole file.
    func testPartsOfALargeFile() {
        resetFiles(large: 300)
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
        mark("pieces")
        press("pieces")
        let pieces = waitFor("pieces ", timeout: 600)
        print("NAMAT-RESULT \(pieces)")
        XCTAssertEqual(value("wrong", in: pieces), "0", pieces)
        let stopped = waitFor("stopped ", timeout: 120)
        print("NAMAT-RESULT \(stopped)")
        XCTAssertEqual(value("after", in: stopped), "65536", stopped)
        mark("done")
        resetFiles()
    }

    /// A moment the memory notes of the machine are cut at.
    private func mark(_ phase: String) {
        print("NAMAT-MARK \(phase) \(Int(Date().timeIntervalSince1970))")
    }


    func testShareAndPrintDialogsAndSaveAs() {
        resetFiles()
        startApp()
        pickFromDevice("fixture.pdf")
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
        browseToDevice(until: app.cells.matching(NSPredicate(format: "label BEGINSWITH 'fixture'")).firstMatch)
        keep("save-as")
        XCTAssertTrue(save.waitForExistence(timeout: 20), "No button that saves")
        save.tap()
        waitFor("saveAs saved", timeout: 60)
        let saved = waitFor("after-save-as ")
        XCTAssertEqual(value("canOverwrite", in: saved), "true", saved)
        XCTAssertEqual(value("hash", in: fileState("saved copy.pdf")), value("hash", in: saved))
    }

    private func closeSheet() {
        let close = app.buttons.matching(NSPredicate(format: "label == 'Close' OR label == 'Cancel' OR identifier == 'Close'")).firstMatch
        if close.waitForExistence(timeout: 5) {
            close.tap()
        } else {
            // A popover on iPad, and the card of iOS 27 on iPhone, close with a tap beside them. The corner did not
            // count on the iPhone; higher than the card and away from the edges does.
            let point = UIDevice.current.userInterfaceIdiom == .phone ? CGVector(dx: 0.5, dy: 0.4) : CGVector(dx: 0.05, dy: 0.05)
            app.coordinate(withNormalizedOffset: point).tap()
        }
    }
}
