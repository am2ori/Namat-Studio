import XCTest

/// The app's own light or dark against the system's, in all four combinations, read from the pixels of the screen: the
/// bands of the status bar and of the home indicator have the app's ground, and the time and battery can be read on it.
final class AppearanceTests: NamatTestCase {
    override func setUpWithError() throws {
        try super.setUpWithError()
        // All four are looked at, also after one that is wrong.
        continueAfterFailure = true
    }

    override func tearDownWithError() throws {
        XCUIDevice.shared.appearance = .light
        try super.tearDownWithError()
    }

    func testTheSystemsBarsFollowTheAppsOwnAppearance() {
        for system in [XCUIDevice.Appearance.light, .dark] {
            for dark in [false, true] {
                let what = "app \(dark ? "dark" : "light") on a \(system == .dark ? "dark" : "light") system"
                startAsNew(system: system)
                choose(dark: dark)
                look(dark: dark, what)
                // Again from new, and the app is ended at once after the choice, as somebody swiping it away does:
                // what the page wrote to its local storage may not be on the disk yet.
                startAsNew(system: system)
                choose(dark: dark)
                app.terminate()
                app.launch()
                XCTAssertTrue(app.buttons["Open a file"].firstMatch.waitForExistence(timeout: 30))
                look(dark: dark, what + ", ended at once and started again")
            }
        }
    }

    private func startAsNew(system: XCUIDevice.Appearance) {
        app.terminate()
        let library = appData().appendingPathComponent("Library")
        for left in ["WebKit", "Application Support/Namat"] {
            try? FileManager.default.removeItem(at: library.appendingPathComponent(left))
        }
        XCUIDevice.shared.appearance = system
        app.launch()
    }

    private func choose(dark: Bool) {
        for name in ["Settings", dark ? "Dark" : "Light", "Close"] {
            let button = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
            XCTAssertTrue(button.waitForExistence(timeout: 30), "No '\(name)'")
            button.tap()
        }
    }

    /// Looked at until it holds: the change takes a moment to be drawn.
    private func look(dark: Bool, _ what: String) {
        var found = bands()
        let end = Date().addingTimeInterval(10)
        while !found.isRight(dark: dark) && Date() < end {
            _ = XCTWaiter().wait(for: [XCTestExpectation(description: "drawn")], timeout: 0.5)
            found = bands()
        }
        print("NAMAT-RESULT \(what): \(found)")
        if !found.isRight(dark: dark) {
            keep(what.replacingOccurrences(of: " ", with: "-"))
            XCTFail("\(what): \(found)")
        }
    }

    private struct Bands: CustomStringConvertible {
        /// The ground of the top and bottom edge, 0 black to 1 white, and the part of the status bar's pixels that
        /// stand clearly apart from its ground.
        let top: Double, bottom: Double, ink: Double

        func isRight(dark: Bool) -> Bool {
            let ground = dark ? top < 0.3 && bottom < 0.3 : top > 0.7 && bottom > 0.7
            return ground && ink > 0.005
        }

        var description: String { String(format: "ground at the top %.2f, at the bottom %.2f, ink in the status bar %.3f", top, bottom, ink) }
    }

    private func bands() -> Bands {
        guard let image = XCUIScreen.main.screenshot().image.cgImage else { return Bands(top: -1, bottom: -1, ink: 0) }
        let width = image.width, height = image.height
        var pixels = [UInt8](repeating: 0, count: width * height * 4)
        pixels.withUnsafeMutableBytes { buffer in
            CGContext(data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)?
                .draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        }
        func light(_ x: Int, _ y: Int) -> Double {
            let at = (y * width + x) * 4
            return (0.2126 * Double(pixels[at]) + 0.7152 * Double(pixels[at + 1]) + 0.0722 * Double(pixels[at + 2])) / 255
        }
        /// The middle value of a row, which the few pixels of a clock or a line do not move.
        func ground(_ y: Int) -> Double {
            let row = stride(from: 0, to: width, by: 7).map { light($0, y) }.sorted()
            return row[row.count / 2]
        }
        let top = ground(4), bottom = ground(height - 5)
        // The status bar: the upper 40 points or so.
        var apart = 0, all = 0
        for y in stride(from: 8, to: min(height, width / 10), by: 2) {
            for x in stride(from: 0, to: width, by: 3) {
                all += 1
                if abs(light(x, y) - top) > 0.5 { apart += 1 }
            }
        }
        return Bands(top: top, bottom: bottom, ink: Double(apart) / Double(max(all, 1)))
    }
}
