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
                // Turned to either side and back: the colour of the clock must come through it.
                for (side, turned) in [("left", UIDeviceOrientation.landscapeLeft), ("right", .landscapeRight)] {
                    XCUIDevice.shared.orientation = turned
                    // A phone held sideways shows no status bar, so there is nothing to read in it.
                    look(dark: dark, what + ", turned \(side)", clock: UIDevice.current.userInterfaceIdiom == .pad)
                    XCUIDevice.shared.orientation = .portrait
                    look(dark: dark, what + ", back from the \(side)")
                }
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

    /// The choice that is the system's own at the moment it is made is a choice too: dark pressed on a dark system
    /// stays when the system turns light, and the other way round.
    func testAChoiceThatMatchesTheSystemStaysWhenTheSystemChanges() {
        for dark in [true, false] {
            startAsNew(system: dark ? .dark : .light)
            choose(dark: dark)
            app.terminate()
            XCUIDevice.shared.appearance = dark ? .light : .dark
            app.launch()
            XCTAssertTrue(app.buttons["Open a file"].firstMatch.waitForExistence(timeout: 30))
            look(dark: dark, "\(dark ? "dark" : "light") chosen on the same system, which then changed, started again")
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
            // "Light" and "Dark" are a choice of two: switches to the system, not buttons.
            let button = app.descendants(matching: .any).matching(NSPredicate(
                format: "label BEGINSWITH %@ AND (elementType == %lu OR elementType == %lu)", name,
                XCUIElement.ElementType.button.rawValue, XCUIElement.ElementType.switch.rawValue)).firstMatch
            XCTAssertTrue(button.waitForExistence(timeout: 30), "No '\(name)'")
            button.tap()
        }
    }

    /// Looked at until it holds: the change takes a moment to be drawn.
    private func look(dark: Bool, _ what: String, clock: Bool = true) {
        var found = bands()
        let end = Date().addingTimeInterval(10)
        while !found.isRight(dark: dark, clock: clock) && Date() < end {
            _ = XCTWaiter().wait(for: [XCTestExpectation(description: "drawn")], timeout: 0.5)
            found = bands()
        }
        print("NAMAT-RESULT \(what): \(found)")
        if !found.isRight(dark: dark, clock: clock) {
            keep(what.replacingOccurrences(of: " ", with: "-"))
            XCTFail("\(what): \(found)")
        }
    }

    private struct Bands: CustomStringConvertible {
        /// The ground along each edge of the screen, 0 black to 1 white, and the part of the status bar's pixels that
        /// stand clearly apart from its ground.
        let edges: [Double]
        let ink: Double

        func isRight(dark: Bool, clock: Bool) -> Bool {
            let ground = !edges.isEmpty && edges.allSatisfy { dark ? $0 < 0.3 : $0 > 0.7 }
            return ground && (!clock || ink > 0.005)
        }

        var description: String {
            let grounds = edges.map { String(format: "%.2f", $0) }.joined(separator: " ")
            return "ground at the top, bottom, left, right \(grounds), ink in the status bar \(String(format: "%.3f", ink))"
        }
    }

    private func bands() -> Bands {
        // As the person holds it: the screen's own picture is not turned with the device.
        let shot = XCUIScreen.main.screenshot().image
        let format = UIGraphicsImageRendererFormat()
        format.scale = shot.scale
        let upright = UIGraphicsImageRenderer(size: shot.size, format: format).image { _ in shot.draw(at: .zero) }
        guard let image = upright.cgImage else { return Bands(edges: [], ink: 0) }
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
        /// The middle value of a line of pixels, which the few pixels of a clock or a button do not move.
        func middle(_ line: [Double]) -> Double { line.sorted()[line.count / 2] }
        func row(_ y: Int) -> Double { middle(stride(from: 0, to: width, by: 7).map { light($0, y) }) }
        func column(_ x: Int) -> Double { middle(stride(from: 0, to: height, by: 7).map { light(x, $0) }) }
        let edges = [row(4), row(height - 5), column(4), column(width - 5)]
        // The status bar's own height in pixels, without the app's header under it: a tablet's, a long phone's, and
        // that of a phone of 16 by 9.
        let tall = Double(height) / Double(width) > 2
        let bar = UIDevice.current.userInterfaceIdiom == .pad ? 48 : tall ? 150 : 38
        var apart = 0, all = 0
        for y in stride(from: 6, to: min(height, bar), by: 2) {
            for x in stride(from: 0, to: width, by: 3) {
                all += 1
                if abs(light(x, y) - edges[0]) > 0.5 { apart += 1 }
            }
        }
        return Bands(edges: edges, ink: Double(apart) / Double(max(all, 1)))
    }
}
