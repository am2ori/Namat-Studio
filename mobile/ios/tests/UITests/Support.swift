import XCTest

/// The app under test, the app that owns files, and what a failure leaves behind.
class NamatTestCase: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "studio.namat.pdf")
    let owner = XCUIApplication(bundleIdentifier: "studio.namat.pdf.fileowner")
    let out = ProcessInfo.processInfo.environment["NAMAT_OUT"]

    override func setUpWithError() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        end(app)
        owner.terminate()
    }

    /// Ends an app. Once, an app that had just been sent home was not ended at the first try: it gets a second one,
    /// which is printed, and the machine then keeps what the system logged.
    private func end(_ application: XCUIApplication) {
        let options = XCTExpectedFailure.Options()
        options.isStrict = false
        options.issueMatcher = { $0.compactDescription.contains("Failed to terminate") }
        XCTExpectFailure("Tried once more below", options: options) { application.terminate() }
        if application.wait(for: .notRunning, timeout: 10) { return }
        print("NAMAT-RESULT the app did not end at the first try (state \(application.state.rawValue))")
        application.terminate()
        XCTAssertTrue(application.wait(for: .notRunning, timeout: 30), "The app cannot be ended")
    }

    override func tearDownWithError() throws {
        if let run = testRun, run.failureCount > 0 { keep("failed") }
        XCUIDevice.shared.orientation = .portrait
    }

    /// A picture and the tree of what is on the screen, on the host, where the machine picks them up.
    func keep(_ label: String) {
        guard let out = out else { return }
        let test = name.components(separatedBy: " ").last?.replacingOccurrences(of: "]", with: "") ?? "test"
        let base = "\(out)/\(test)-\(label)"
        try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: base + ".png"))
        try? FileManager.default.copyItem(at: appData().appendingPathComponent("tmp/namat-trace.txt"),
                                          to: URL(fileURLWithPath: base + "-trace.txt"))
        let front = [app, owner, XCUIApplication(bundleIdentifier: "com.apple.DocumentsApp"),
                     XCUIApplication(bundleIdentifier: "com.apple.springboard")]
            .filter { $0.state == .runningForeground }
        try? front.map(\.debugDescription).joined(separator: "\n\n")
            .write(toFile: base + ".txt", atomically: true, encoding: .utf8)
    }

    /// The app's own container on the host, found as the storage of "On My …" is.
    func appData() -> URL {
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

    // MARK: - Files in "On My iPhone" / "On My iPad"

    /// The folder behind "On My …", on the host: a simulator's storage is a folder of the Mac. On iOS 27 the
    /// simulator's Files, and with it the picker, does not open another app's folder, so the files lie beside it.
    func onMyDevice(file: StaticString = #filePath, line number: UInt = #line) -> URL {
        let data = ProcessInfo.processInfo.environment["SIMULATOR_SHARED_RESOURCES_DIRECTORY"] ?? ""
        let groups = URL(fileURLWithPath: data).appendingPathComponent("Containers/Shared/AppGroup")
        func find() -> URL? {
            let all = (try? FileManager.default.contentsOfDirectory(at: groups, includingPropertiesForKeys: nil)) ?? []
            return all.first { group in
                let about = group.appendingPathComponent(".com.apple.mobile_container_manager.metadata.plist")
                return NSDictionary(contentsOf: about)?["MCMMetadataIdentifier"] as? String
                    == "group.com.apple.FileProvider.LocalStorage"
            }
        }
        if find() == nil {
            // Made the first time the Files app is used.
            let files = XCUIApplication(bundleIdentifier: "com.apple.DocumentsApp")
            files.launch()
            _ = files.wait(for: .runningForeground, timeout: 60)
            _ = files.cells.firstMatch.waitForExistence(timeout: 30)
            files.terminate()
        }
        guard let group = find() else {
            XCTFail("The storage of 'On My …' was not found under '\(groups.path)'", file: file, line: number)
            return groups
        }
        let storage = group.appendingPathComponent("File Provider Storage", isDirectory: true)
        try? FileManager.default.createDirectory(at: storage, withIntermediateDirectories: true)
        return storage
    }

    /// The fixtures in "On My …", and with `large` one large file too. What earlier tests left is removed.
    func resetFiles(large megabytes: Int? = nil) {
        let storage = onMyDevice()
        for name in (try? FileManager.default.contentsOfDirectory(atPath: storage.path)) ?? [] where name.hasSuffix(".pdf") {
            try? FileManager.default.removeItem(at: storage.appendingPathComponent(name))
        }
        Fixtures.write("fixture.pdf", Fixtures.pdf("Namat fixture"), in: storage)
        Fixtures.write("second.pdf", Fixtures.pdf("Second fixture"), in: storage)
        if let megabytes = megabytes { Fixtures.write("large.pdf", Fixtures.large(megabytes: megabytes), in: storage) }
    }

    /// `size=… hash=…` of a file in "On My …", as it is on disk now.
    func fileState(_ name: String) -> String {
        guard let data = try? Data(contentsOf: onMyDevice().appendingPathComponent(name)) else {
            XCTFail("\(name) is not in 'On My …'")
            return ""
        }
        return "size=\(data.count) hash=\(Fixtures.hash(data))"
    }

    // MARK: - The files of the other app

    func resetOwnerFiles() {
        owner.launchArguments = ["-reset"]
        launchOwner()
        XCTAssertTrue(ownerLine("fixture.pdf").waitForExistence(timeout: 120))
        owner.terminate()
        owner.launchArguments = []
    }

    /// The helper app gets a second try where the simulator did not start it in time, and that is said in the log. Only
    /// the helper and only this fault: the app under test is never started twice.
    private func launchOwner() {
        var timedOut = false
        let options = XCTExpectedFailure.Options()
        options.isStrict = false
        options.issueMatcher = { issue in
            let matches = issue.compactDescription.contains("Timed out while launching")
            if matches { timedOut = true }
            return matches
        }
        XCTExpectFailure("The helper app was not started in time", options: options) { owner.launch() }
        if timedOut {
            print("NAMAT-RESULT the helper app was not started in time: it is started a second time")
            owner.terminate()
            owner.launch()
        }
    }

    private func ownerLine(_ name: String) -> XCUIElement {
        owner.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", name + " ")).firstMatch
    }

    /// `size=… hash=…` of a file of the other app, as it is on disk now.
    func ownerState(_ name: String) -> String {
        owner.activate()
        owner.buttons["refresh"].firstMatch.tap()
        let line = ownerLine(name)
        XCTAssertTrue(line.waitForExistence(timeout: 60), "\(name) is not in the other app")
        return String(line.label.dropFirst(name.count + 1))
    }

    /// What a debug build of the app noted, each line with its time.
    var trace: [String] {
        let file = appData().appendingPathComponent("tmp/namat-trace.txt")
        return ((try? String(contentsOf: file, encoding: .utf8)) ?? "").split(separator: "\n").map(String.init)
    }

    // MARK: - The test page

    func startApp(_ arguments: [String] = []) {
        app.launchArguments = arguments
        app.launch()
        waitFor("ready", timeout: 90)
        // A test that failed half way may have left the page holding back its receipts; the next one must not inherit that.
        press("unhold")
    }

    func line(_ start: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", start)).firstMatch
    }

    @discardableResult
    func waitFor(_ start: String, timeout: TimeInterval = 30, file: StaticString = #filePath, line number: UInt = #line) -> String {
        let element = line(start)
        if !element.waitForExistence(timeout: timeout) {
            keep("no-line")
            let seen = app.staticTexts.allElementsBoundByIndex.prefix(8).map(\.label)
            XCTFail("No line starting with '\(start)'. Lines: \(seen)", file: file, line: number)
        }
        return element.label
    }

    func value(_ key: String, in line: String) -> String {
        line.components(separatedBy: " ").first { $0.hasPrefix(key + "=") }.map { String($0.dropFirst(key.count + 1)) } ?? ""
    }

    func press(_ button: String) {
        app.buttons[button].firstMatch.tap()
    }

    /// Ends the page's process as the system does when memory is short, and waits until the new page is ready.
    /// `untilReady: false` when the new page cannot be ready yet, because the app's file work is held.
    func killThePageAndWaitForANewOne(untilReady: Bool = true, file: StaticString = #filePath, line number: UInt = #line) {
        let before = waitFor("loaded ")
        let killed = WebProcesses.killAll()
        print("NAMAT-RESULT killed \(killed) web content processes")
        XCTAssertGreaterThan(killed, 0, "No web content process was found", file: file, line: number)
        let back = expectation(for: NSPredicate { _, _ in
            let now = self.line("loaded ")
            return now.exists && now.label != before && (!untilReady || self.line("ready").exists)
        }, evaluatedWith: nil)
        wait(for: [back], timeout: 60)
    }

    /// The other app's share sheet for one of its files, and Namat PDF in it.
    func shareFromOwner(_ name: String) {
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

    // MARK: - The system's picker

    /// From wherever the picker starts to the folder of the other app, then the file.
    func pickFromDevice(_ name: String) {
        press("pick")
        pickTheFile(name)
    }

    private func cell(_ start: String) -> XCUIElement {
        app.cells.matching(NSPredicate(format: "identifier BEGINSWITH %@ OR label BEGINSWITH %@", start, start)).firstMatch
    }

    /// In the picker that is open. Opening takes one press; a picker for `several` files (merging) waits for "Open".
    func pickTheFile(_ name: String, several: Bool = false) {
        let file = cell((name as NSString).deletingPathExtension)
        browseToDevice(until: file)
        XCTAssertTrue(file.waitForExistence(timeout: 30), "The picker does not show \(name)")
        // The list of the picker still moves for a moment after it appears, and a tap then is lost.
        var last = CGRect.null
        let still = expectation(for: NSPredicate { _, _ in
            defer { last = file.frame }
            return file.exists && file.frame == last && file.isHittable
        }, evaluatedWith: nil)
        wait(for: [still], timeout: 30)
        // On the picture of the file, not in the middle of the cell where its name is: taps there have had no effect
        // on iOS 27, on a folder's name too.
        file.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25)).tap()
        // A lost tap leaves the picker open. It is tapped again, in the middle of the cell and then on the picture once
        // more, while it is still there, and the log says that it was needed.
        for (again, dy) in [("its middle", 0.5), ("its picture again", 0.25)] {
            guard !several, !file.waitForNonExistence(timeout: 5), file.exists, file.isHittable else { break }
            print("NAMAT-RESULT \(self.name): a tap on \(name) was lost, tapped \(again)")
            file.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: dy)).tap()
        }
        let confirm = app.buttons.matching(NSPredicate(format: "label == 'Open' OR label == 'فتح'")).firstMatch
        if several {
            XCTAssertTrue(confirm.waitForExistence(timeout: 10), "No 'Open' in the picker for several files")
            confirm.tap()
        } else {
            XCTAssertFalse(confirm.waitForExistence(timeout: 3), "Opening one file asks for a second press")
        }
    }

    /// "On My iPhone" (or iPad), unless the target is already on the screen.
    func browseToDevice(until target: XCUIElement) {
        if target.waitForExistence(timeout: 5) { return }
        // The picker speaks the app's language.
        let browse = app.buttons.matching(NSPredicate(format: "label == 'Browse' OR label == 'استعراض' OR label == 'تصفح'")).firstMatch
        if browse.waitForExistence(timeout: 10) { browse.tap() }
        if target.waitForExistence(timeout: 2) { return }
        // "On My iPhone" in the picker's language: the device's own name stays in it.
        let device = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS 'My iP' OR label CONTAINS 'iPhone' OR label CONTAINS 'iPad'"))
            .firstMatch
        // A second tap on "Browse" goes back to the list of places.
        if !device.waitForExistence(timeout: 5) && browse.exists { browse.tap() }
        if !device.waitForExistence(timeout: 20) {
            keep("no-device-in-the-picker-\(Int(Date().timeIntervalSince1970))")
            XCTFail("No 'On My …' in the picker")
            return
        }
        device.tap()
    }

    /// The other app's folder and a file in it. Works on iOS 17; see `onMyDevice`.
    func pickFromOwnersFolder(_ name: String) {
        press("pick")
        let file = cell((name as NSString).deletingPathExtension)
        let folder = cell("FileOwner")
        browseToDevice(until: folder)
        XCTAssertTrue(folder.waitForExistence(timeout: 20), "No folder of the other app")
        folder.tap()
        XCTAssertTrue(file.waitForExistence(timeout: 20), "The folder does not show \(name)")
        file.tap()
    }
}
