import XCTest

/// Takes the pictures of the store page: every scene of mobile/store-pictures/scenes.json, in both languages, on the
/// simulator the test runs on. The steps are read from that file, never written here. Presses, taps, drags and the
/// system's picker are real; where something lies on the page is asked of the page itself (a debug build's hook).
final class StorePictures: NamatTestCase {
    private let folder = URL(fileURLWithPath: ProcessInfo.processInfo.environment["NAMAT_PICTURES"] ?? "")
    /// The name of the device's folder of pictures: "iphone", "iphone-large" or "ipad".
    private let device = ProcessInfo.processInfo.environment["NAMAT_DEVICE"] ?? "iphone"
    private var plan: [String: Any] = [:]
    private var language = "en"

    private struct Fault: Error, CustomStringConvertible {
        let description: String
        init(_ description: String) { self.description = description }
    }

    override func setUpWithError() throws {
        try super.setUpWithError()
        // Every scene is tried; the ones that fail are named at the end.
        continueAfterFailure = true
    }

    func testEveryScene() throws {
        let data = try Data(contentsOf: folder.appendingPathComponent("scenes.json"))
        plan = try XCTUnwrap(try JSONSerialization.jsonObject(with: data) as? [String: Any])
        let scenes = try XCTUnwrap(plan["scenes"] as? [[String: Any]])
        let wanted = ProcessInfo.processInfo.environment["NAMAT_SCENES"]?.split(separator: " ").map(String.init)
        var failed: [String] = []
        for language in ["ar", "en"] {
            self.language = language
            for (number, scene) in scenes.enumerated() {
                let id = scene["id"] as? String ?? "?"
                if let wanted = wanted, !wanted.contains(id) { continue }
                let name = "\(device)/\(language)/\(number + 1)-\(id)"
                do {
                    try take(scene, as: name)
                    print("NAMAT-RESULT picture \(name): taken")
                } catch {
                    failed.append(name)
                    print("NAMAT-RESULT picture \(name): FAILED, \(error)")
                    keep("\(device)-\(language)-\(id)")
                }
            }
        }
        XCTAssertEqual(failed, [], "Scenes that did not come out")
    }

    // MARK: - One scene

    private func take(_ scene: [String: Any], as name: String) throws {
        try startAsNew()
        for (number, step) in (scene["steps"] as? [[String: Any]] ?? []).enumerated() {
            do { try perform(step) } catch { throw Fault("step \(number + 1), \(step["do"] ?? ""): \(error)") }
        }
        try settle()
        for words in scene["visible"] as? [[String: String]] ?? [] {
            let text = words[language] ?? ""
            let found = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
            if !found.waitForExistence(timeout: 5) { throw Fault("'\(text)' is not on the screen") }
        }
        try save(XCUIScreen.main.screenshot().image, as: name)
    }

    /// No recent files, no drafts, no saved signature, and only this language's documents in "On My …".
    private func startAsNew() throws {
        app.terminate()
        let library = appData().appendingPathComponent("Library")
        for left in ["WebKit", "Application Support/Namat"] {
            let url = library.appendingPathComponent(left)
            if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
        }
        let storage = onMyDevice()
        for old in try FileManager.default.contentsOfDirectory(atPath: storage.path) where old.hasSuffix(".pdf") {
            try FileManager.default.removeItem(at: storage.appendingPathComponent(old))
        }
        let documents = folder.appendingPathComponent("documents").appendingPathComponent(language)
        for document in try FileManager.default.contentsOfDirectory(atPath: documents.path) where document.hasSuffix(".pdf") {
            try FileManager.default.copyItem(at: documents.appendingPathComponent(document),
                                             to: storage.appendingPathComponent(document))
        }
        app.launchArguments = ["-AppleLanguages", "(\(language))", "-AppleLocale", language == "ar" ? "ar_SA" : "en_US"]
        app.launch()
        try wait("the start screen") { try self.ask("return String(!!document.querySelector('h1'));") == "true" }
    }

    // MARK: - The steps

    private func words(_ step: [String: Any], _ key: String = "words") -> String {
        (step[key] as? [String: String])?[language] ?? ""
    }

    private func point(_ value: Any?) -> (Double, Double) {
        let both = (value as? [String: Any])?[language] ?? value
        let numbers = both as? [Double] ?? [0, 0]
        return (numbers[0], numbers[1])
    }

    private func perform(_ step: [String: Any]) throws {
        switch step["do"] as? String ?? "" {
        case "press":
            try pressNamed(words(step))
        case "switch":
            try pressNamed(words(step))
        case "open":
            let documents = plan["documents"] as? [String: [String: String]] ?? [:]
            let file = documents[step["document"] as? String ?? ""]?[language] ?? ""
            try pressNamed(language == "ar" ? "فتح ملف" : "Open a file")
            pickTheFile(file)
            try wait("the page") { try self.ask(Self.drawn) == "true" }
        case "waitQuiet":
            try quiet()
        case "show":
            let page = step["page"] as? Int ?? 1
            let from = step["from"] as? Double ?? 0, to = step["to"] as? Double ?? 1
            _ = try ask("""
            const area = document.querySelector('[data-testid="reading-area"]');
            const view = area.getBoundingClientRect();
            const sheet = area.querySelector('[data-page-number="\(page)"]').getBoundingClientRect();
            const top = sheet.y + sheet.height * \(from), bottom = sheet.y + sheet.height * \(to);
            if (top < view.y || bottom > view.y + view.height) area.scrollBy(0, (top + bottom) / 2 - (view.y + view.height / 2));
            return 'done';
            """)
            try wait("the page") { try self.ask(Self.drawn) == "true" }
            pause(1)
        case "tapPage":
            at(try onPage(step["page"] as? Int ?? 1, point(step["at"]))).tap()
        case "drag":
            pause(0.5)
            let page = step["page"] as? Int ?? 1
            let from = try onPage(page, point(step["from"])), to = try onPage(page, point(step["to"]))
            at(from).press(forDuration: 0.05, thenDragTo: at(to), withVelocity: .slow, thenHoldForDuration: 0.1)
        case "placeMark":
            pause(0.5)
            let mark = try rect("""
            const all = document.querySelectorAll('[data-testid="reading-area"] [data-annotation-id]');
            return all.length ? all[all.length - 1] : null;
            """)
            let to = try onPage(step["page"] as? Int ?? 1, point(step["middle"]))
            at(CGPoint(x: mark.midX, y: mark.midY))
                .press(forDuration: 0.1, thenDragTo: at(to), withVelocity: .slow, thenHoldForDuration: 0.2)
        case "draw":
            try draw(step["strokes"] as? [[[Double]]] ?? [])
        case "goToPage":
            // The number at the corner fades by itself and then takes no finger, so it is pressed from within the page.
            _ = try ask("document.querySelector('[data-testid=\"page-chip\"]').click(); return 'done';")
            try type(into: language == "ar" ? "رقم الصفحة" : "Page number", "\(step["page"] as? Int ?? 1)")
            try pressNamed(language == "ar" ? "انتقال" : "Go")
            try wait("the page") { try self.ask(Self.drawn) == "true" }
            pause(1.5)
        case "type":
            try type(into: words(step, "field"), words(step, "text"))
        case "enter":
            app.typeText("\n")
        case "hideKeyboard":
            _ = try ask("document.activeElement?.blur(); return 'done';")
            try wait("the keyboard to go") { !self.app.keyboards.firstMatch.exists }
        default:
            throw Fault("a step nobody knows")
        }
        pause(0.4)
    }

    /// By the name a screen reader says, which may go on after a comma. Where the name stands twice, the one in front:
    /// the last that can be pressed.
    private func pressNamed(_ name: String) throws {
        let pattern = "label == %@ OR label BEGINSWITH %@ OR label BEGINSWITH %@ OR label BEGINSWITH %@ OR label BEGINSWITH %@"
        // By name, whatever the system calls its type: a choice of two is a switch to it, not a button. Something that
        // can be pressed goes before a text of the same words.
        let named = NSPredicate(format: pattern, name, name + ",", name + " ,", name + "،", name + " ،")
        let found = app.descendants(matching: .any).matching(named)
        if !found.firstMatch.waitForExistence(timeout: 20) { throw Fault("no '\(name)'") }
        let able = found.allElementsBoundByIndex.filter { $0.isHittable }
        guard let front = able.last(where: { $0.elementType != .staticText && $0.elementType != .other }) ?? able.last else {
            throw Fault("'\(name)' cannot be pressed")
        }
        front.tap()
    }

    private func type(into name: String, _ text: String) throws {
        let field = app.descendants(matching: .any).matching(
            // By the beginning of its name: "Page number (1–12)".
            NSPredicate(format: "(label BEGINSWITH %@ OR placeholderValue BEGINSWITH %@) AND elementType != %lu",
                        name, name, XCUIElement.ElementType.staticText.rawValue)).firstMatch
        if !field.waitForExistence(timeout: 20) { throw Fault("no field '\(name)'") }
        field.tap()
        field.typeText(text)
    }

    /// A drag of the system draws one straight line, and a chain of them comes out in pieces. A finger that goes along a
    /// whole stroke without lifting is put together from the classes XCTest itself synthesises events with. They are not
    /// public; the tests are never shipped, and a scene says so when they are not there.
    private func draw(_ strokes: [[[Double]]]) throws {
        let pad = try rect("""
        const dialogs = document.querySelectorAll('[role="dialog"]');
        return dialogs.length ? dialogs[dialogs.length - 1].querySelector('canvas') : null;
        """)
        // Counted on the pad itself: a line with corners comes from few of these, and this says how many there were.
        _ = try ask("""
        const dialogs = document.querySelectorAll('[role="dialog"]');
        const canvas = dialogs[dialogs.length - 1].querySelector('canvas');
        window.namatMoves = { events: 0, points: 0 };
        canvas.addEventListener('pointermove', (e) => {
          if (!e.buttons) return;
          window.namatMoves.events += 1;
          window.namatMoves.points += e.getCoalescedEvents ? e.getCoalescedEvents().length : 1;
        });
        return '';
        """)
        var sent = 0
        for stroke in strokes where stroke.count > 1 {
            let corners = stroke.map { CGPoint(x: pad.minX + pad.width * $0[0], y: pad.minY + pad.height * $0[1]) }
            let curve = Self.smooth(corners, every: 9)
            sent += curve.count
            try alongOneLine(curve)
            pause(0.3)
        }
        let seen = try ask("return window.namatMoves.events + ' events, ' + window.namatMoves.points + ' points';")
        print("NAMAT-STROKE sent \(sent) points, the pad was told of \(seen)")
    }

    /// A smooth curve through the points (Catmull-Rom), with a point about every `every` points of the way.
    static func smooth(_ through: [CGPoint], every: CGFloat) -> [CGPoint] {
        var result = [through[0]]
        for i in 0..<(through.count - 1) {
            let p0 = through[max(i - 1, 0)], p1 = through[i], p2 = through[i + 1], p3 = through[min(i + 2, through.count - 1)]
            let count = max(1, Int((hypot(p2.x - p1.x, p2.y - p1.y) / every).rounded(.up)))
            for n in 1...count {
                let t = CGFloat(n) / CGFloat(count)
                func along(_ a: CGFloat, _ b: CGFloat, _ c: CGFloat, _ d: CGFloat) -> CGFloat {
                    let straight = 2 * b + (c - a) * t
                    let bend = (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t
                    return (straight + bend) / 2
                }
                result.append(CGPoint(x: along(p0.x, p1.x, p2.x, p3.x), y: along(p0.y, p1.y, p2.y, p3.y)))
            }
        }
        return result
    }

    private func make(_ name: String) throws -> AnyObject {
        guard let type = NSClassFromString(name), let made = class_createInstance(type, 0) else { throw Fault("no \(name)") }
        return made as AnyObject
    }

    private func method<T>(_ object: AnyObject, _ name: String, as type: T.Type) throws -> (T, Selector) {
        let selector = NSSelectorFromString(name)
        guard let found = class_getInstanceMethod(object_getClass(object), selector) else { throw Fault("no \(name)") }
        return (unsafeBitCast(method_getImplementation(found), to: type), selector)
    }

    private func alongOneLine(_ points: [CGPoint]) throws {
        typealias InitPath = @convention(c) (AnyObject, Selector, CGPoint, Double) -> Unmanaged<AnyObject>
        typealias Move = @convention(c) (AnyObject, Selector, CGPoint, Double) -> Void
        typealias Lift = @convention(c) (AnyObject, Selector, Double) -> Void
        typealias InitRecord = @convention(c) (AnyObject, Selector, NSString, Int) -> Unmanaged<AnyObject>
        typealias Add = @convention(c) (AnyObject, Selector, AnyObject) -> Void
        typealias Synthesise = @convention(c) (AnyObject, Selector, UnsafeMutableRawPointer?) -> Bool
        let step = 0.012
        // The finger rests a moment before it moves. A precaution for the picture; not shown to be needed.
        let rest = 0.15
        let unmade = try make("XCPointerEventPath")
        let (start, startName) = try method(unmade, "initForTouchAtPoint:offset:", as: InitPath.self)
        let path = start(unmade, startName, points[0], 0).takeUnretainedValue()
        let (move, moveName) = try method(path, "moveToPoint:atOffset:", as: Move.self)
        for (number, point) in points.enumerated().dropFirst() { move(path, moveName, point, rest + Double(number) * step) }
        let (lift, liftName) = try method(path, "liftUpAtOffset:", as: Lift.self)
        lift(path, liftName, rest + Double(points.count) * step)
        let blank = try make("XCSynthesizedEventRecord")
        let (begin, beginName) = try method(blank, "initWithName:interfaceOrientation:", as: InitRecord.self)
        let record = begin(blank, beginName, "one stroke", 1).takeUnretainedValue()
        let (add, addName) = try method(record, "addPointerEventPath:", as: Add.self)
        add(record, addName, path)
        let (go, goName) = try method(record, "synthesizeWithError:", as: Synthesise.self)
        if !go(record, goName, nil) { throw Fault("the stroke was not drawn") }
    }

    // MARK: - Asking the page

    private static let drawn = """
    return String([...document.querySelectorAll('[data-page-number] canvas')].some((c) => c.width > 0));
    """

    private func ask(_ script: String) throws -> String {
        let tmp = appData().appendingPathComponent("tmp")
        let result = tmp.appendingPathComponent("namat-result.txt")
        try? FileManager.default.removeItem(at: result)
        try script.write(to: tmp.appendingPathComponent("namat-script.js"), atomically: true, encoding: .utf8)
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(),
                                             CFNotificationName("studio.namat.pdf.test.run-script" as CFString), nil, nil, true)
        let end = Date().addingTimeInterval(20)
        while Date() < end {
            if let answer = try? String(contentsOf: result, encoding: .utf8) {
                if answer.hasPrefix("error: ") { throw Fault(answer) }
                return answer
            }
            pause(0.1)
        }
        throw Fault("the page did not answer")
    }

    /// Where the element that `find` returns lies, in the screen's points: the page fills the screen.
    private func rect(_ find: String) throws -> CGRect {
        var found = CGRect.zero
        try wait("something on the page") {
            let answer = try self.ask("""
            const element = await (async () => { \(find) })();
            if (!element) return '';
            const r = element.getBoundingClientRect();
            return [r.x, r.y, r.width, r.height].join(' ');
            """)
            let n = answer.split(separator: " ").compactMap { Double($0) }
            guard n.count == 4, n[2] > 0 else { return false }
            found = CGRect(x: n[0], y: n[1], width: n[2], height: n[3])
            return true
        }
        return found
    }

    private func onPage(_ page: Int, _ part: (Double, Double)) throws -> CGPoint {
        let sheet = try rect("return document.querySelector('[data-testid=\"reading-area\"] [data-page-number=\"\(page)\"]');")
        return CGPoint(x: sheet.minX + sheet.width * part.0, y: sheet.minY + sheet.height * part.1)
    }

    private func at(_ point: CGPoint) -> XCUICoordinate {
        app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: point.x, dy: point.y))
    }

    // MARK: - Waiting

    private func pause(_ seconds: TimeInterval) {
        _ = XCTWaiter().wait(for: [XCTestExpectation(description: "time")], timeout: seconds)
    }

    private func wait(_ what: String, _ holds: () throws -> Bool) throws {
        let end = Date().addingTimeInterval(40)
        while Date() < end {
            if try holds() { return }
            pause(0.3)
        }
        throw Fault("waited in vain for \(what)")
    }

    /// No message on the screen, and the page number at the corner gone: half faded it looks broken.
    private func quiet() throws {
        try wait("the message and the page number to go") {
            try self.ask("""
            const chip = document.querySelector('[data-testid="page-chip"]');
            return String(!document.querySelector('[data-testid="toast"]') && (!chip || getComputedStyle(chip).opacity === '0'));
            """) == "true"
        }
        pause(0.5)
    }

    private func settle() throws {
        try wait("no message") { try self.ask("return String(!document.querySelector('[data-testid=\"toast\"]'));") == "true" }
        if app.keyboards.firstMatch.exists { throw Fault("the keyboard is on the screen") }
        pause(1)
    }

    /// Written without an alpha channel, pixel for pixel as the screen gave it.
    private func save(_ image: UIImage, as name: String) throws {
        guard let cg = image.cgImage,
              let space = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(data: nil, width: cg.width, height: cg.height, bitsPerComponent: 8, bytesPerRow: 0,
                                      space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else {
            throw Fault("the screen could not be read")
        }
        context.draw(cg, in: CGRect(x: 0, y: 0, width: cg.width, height: cg.height))
        guard let opaque = context.makeImage(), let png = UIImage(cgImage: opaque).pngData() else {
            throw Fault("the picture could not be written")
        }
        let url = URL(fileURLWithPath: out ?? "").appendingPathComponent("store/\(name).png")
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try png.write(to: url)
    }
}
