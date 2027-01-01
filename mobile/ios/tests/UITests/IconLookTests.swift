import XCTest

/// Pictures of the Home Screen with the app's icon in each look the system offers, for somebody to look at. It goes
/// through the system's own "Customize" and fails, with the screen kept, where that is not found.
final class IconLookTests: NamatTestCase {
    private let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    private func keepScreen(_ label: String) {
        guard let out = out else { return }
        try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(out)/icon-\(label).png"))
        try? board.debugDescription.write(toFile: "\(out)/icon-\(label).txt", atomically: true, encoding: .utf8)
    }

    private func tapOnBoard(_ label: String) {
        let button = board.buttons[label].firstMatch
        if !button.waitForExistence(timeout: 15) {
            keepScreen("no-\(label)")
            XCTFail("The Home Screen shows no '\(label)'")
        }
        button.tap()
    }

    func testTheIconInEachLookOfTheHomeScreen() {
        XCUIDevice.shared.press(.home)
        let icon = board.icons["Namat PDF"].firstMatch
        // Asked by where it lies: for an icon of another page, asking whether it can be pressed is itself a failure.
        func shows() -> Bool { icon.exists && board.frame.insetBy(dx: 1, dy: 1).contains(icon.frame) && !icon.frame.isEmpty }
        for _ in 1...4 where !shows() { board.swipeLeft() }
        XCTAssertTrue(shows(), "The app's icon is on no page of the Home Screen")
        keepScreen("ordinary")
        // A long press beside the icons puts the Home Screen into its editing state.
        board.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.72)).press(forDuration: 2)
        tapOnBoard("Edit")
        tapOnBoard("Customize")
        for look in ["Dark", "Tinted"] {
            tapOnBoard(look)
            // The icons are drawn anew over a moment.
            _ = board.buttons["never"].waitForExistence(timeout: 3)
            keepScreen(look.lowercased())
        }
        // As it was found.
        tapOnBoard(board.buttons["Default"].exists ? "Default" : "Light")
        XCUIDevice.shared.press(.home)
        XCUIDevice.shared.press(.home)
    }
}
