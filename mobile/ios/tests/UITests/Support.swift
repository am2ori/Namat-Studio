import XCTest

/// The app under test, the app that owns files, and what a failure leaves behind.
class NamatTestCase: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "studio.namat.pdf")
    let owner = XCUIApplication(bundleIdentifier: "studio.namat.pdf.fileowner")
    let out = ProcessInfo.processInfo.environment["NAMAT_OUT"]

    override func setUpWithError() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        app.terminate()
        owner.terminate()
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
        let front = [app, owner, XCUIApplication(bundleIdentifier: "com.apple.DocumentsApp"),
                     XCUIApplication(bundleIdentifier: "com.apple.springboard")]
            .filter { $0.state == .runningForeground }
        try? front.map(\.debugDescription).joined(separator: "\n\n")
            .write(toFile: base + ".txt", atomically: true, encoding: .utf8)
    }

    // MARK: - The files of the other app

    func resetFiles(_ extra: [String] = []) {
        owner.launchArguments = ["-reset"] + extra
        owner.launch()
        XCTAssertTrue(ownerLine("fixture.pdf").waitForExistence(timeout: 120))
        owner.terminate()
        owner.launchArguments = []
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

    // MARK: - The test page

    func startApp(_ arguments: [String] = []) {
        app.launchArguments = arguments
        app.launch()
        waitFor("ready", timeout: 90)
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
    func killThePageAndWaitForANewOne(file: StaticString = #filePath, line number: UInt = #line) {
        let before = waitFor("loaded ")
        let killed = WebProcesses.killAll()
        print("NAMAT-RESULT killed \(killed) web content processes")
        XCTAssertGreaterThan(killed, 0, "No web content process was found", file: file, line: number)
        let back = expectation(for: NSPredicate { _, _ in
            let now = self.line("loaded ")
            return now.exists && now.label != before && self.line("ready").exists
        }, evaluatedWith: nil)
        wait(for: [back], timeout: 60)
    }

    // MARK: - The system's picker

    /// From wherever the picker starts to the folder of the other app, then the file.
    func pickFromOwner(_ name: String) {
        press("pick")
        pickTheFile(name)
    }

    /// In the picker that is open.
    func pickTheFile(_ name: String) {
        let stem = (name as NSString).deletingPathExtension
        let file = app.cells.matching(NSPredicate(format: "identifier BEGINSWITH %@ OR label BEGINSWITH %@", stem, stem)).firstMatch
        browseToOwner(until: file, opening: true)
        XCTAssertTrue(file.waitForExistence(timeout: 20), "The picker does not show \(name)")
        file.tap()
    }

    /// Opens "On My iPhone" (or iPad) and the other app's folder, unless the target is already on the screen.
    func browseToOwner(until target: XCUIElement, opening: Bool = false) {
        if target.waitForExistence(timeout: 5) { return }
        let browse = app.buttons["Browse"].firstMatch
        if browse.waitForExistence(timeout: 10) { browse.tap() }
        if target.waitForExistence(timeout: 2) { return }
        let device = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label BEGINSWITH 'On My iP'")).firstMatch
        let folder = app.cells.matching(NSPredicate(format: "identifier BEGINSWITH 'FileOwner' OR label BEGINSWITH 'FileOwner'")).firstMatch
        if !folder.waitForExistence(timeout: 3) {
            // A second tap on "Browse" goes back to the list of places.
            if !device.waitForExistence(timeout: 5) && browse.exists { browse.tap() }
            XCTAssertTrue(device.waitForExistence(timeout: 20), "No 'On My …' in the picker")
            device.tap()
        }
        guard folder.waitForExistence(timeout: 10) else { return }
        // On iOS 27 a tap in the middle of the folder, where its name is, does not open it in the picker; on iOS 17 it
        // does. The ways are tried one after the other, and the log says which one opened it.
        let title = app.otherElements.matching(NSPredicate(format: "identifier ENDSWITH %@", "Title: FileOwner")).firstMatch
        let ways: [(String, () -> Void)] = [
            ("a tap on the icon", { folder.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25)).tap() }),
            ("a tap in the middle", { folder.tap() }),
            ("a double tap on the icon", { folder.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25)).doubleTap() }),
            ("a short press on the icon", { folder.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25)).press(forDuration: 0.15) })
        ]
        for (way, open) in ways where folder.exists {
            open()
            if opening ? target.waitForExistence(timeout: 8) : title.waitForExistence(timeout: 8) {
                print("NAMAT-RESULT the picker opened the folder with \(way)")
                return
            }
        }
        keep("folder-not-opened")
    }
}
