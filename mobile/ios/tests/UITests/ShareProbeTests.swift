import XCTest

/// A probe, run only when asked for: one share from another app to this one while it is not running, in three ways,
/// to see what a missed file depends on.
final class ShareProbeTests: NamatTestCase {
    private func pause(_ seconds: TimeInterval) {
        if seconds > 0 { _ = XCTWaiter().wait(for: [XCTestExpectation(description: "time")], timeout: seconds) }
    }

    /// As `testSentFromAnotherAppAtAColdStartAndWhileRunning` begins: the other app anew, then asked what it holds.
    private func startTheOtherAppAnew() {
        resetOwnerFiles()
        owner.activate()
        owner.buttons["refresh"].firstMatch.tap()
    }

    /// Makes the other app's next file and gives its name.
    private func nextFile() -> String {
        owner.activate()
        let another = owner.buttons["next file"].firstMatch
        XCTAssertTrue(another.waitForExistence(timeout: 60), "The other app is not there")
        another.tap()
        let share = owner.buttons.matching(NSPredicate(format: "label BEGINSWITH 'share cold-'")).firstMatch
        XCTAssertTrue(share.waitForExistence(timeout: 30))
        return String(share.label.dropFirst("share ".count))
    }

    private func arrives(_ name: String) -> Bool {
        app.staticTexts.matching(NSPredicate(
            format: "label BEGINSWITH %@ OR label BEGINSWITH %@", "waiting name=\(name) ", "sent name=\(name) "))
            .firstMatch.waitForExistence(timeout: 45)
    }

    private func notes(since: TimeInterval, _ round: String) {
        for line in trace where (Double(line.prefix { $0 != " " }) ?? 0) >= since - 1 {
            print("NAMAT-RESULT \(round): \(line)")
        }
    }

    func testOneShareInThreeWays() {
        // Every round is tried, also after a miss: misses are gathered and judged at the end.
        startApp()
        var missed: [String] = []
        let ways = ["A, ended long before and the other app anew", "B, the other app anew and ended right before",
                    "C, ended long before and the other app kept"]
        for (group, way) in ways.enumerated() {
            for turn in 1...4 {
                let round = "\(way), \(turn)"
                switch group {
                case 0:
                    app.terminate()
                    let ended = Date()
                    startTheOtherAppAnew()
                    pause(30 - Date().timeIntervalSince(ended))
                case 1:
                    startTheOtherAppAnew()
                    app.terminate()
                default:
                    app.terminate()
                    pause(30)
                }
                let name = nextFile()
                let since = Date().timeIntervalSince1970
                shareFromOwner(name)
                if arrives(name) {
                    print("NAMAT-RESULT \(round): \(name) arrived")
                    continue
                }
                missed.append(round)
                keep("missed-\(group)-\(turn)")
                print("NAMAT-RESULT \(round): \(name) DID NOT ARRIVE; shared at \(since)")
                notes(since: since, round)
                owner.activate()
                let told = owner.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'told '")).firstMatch
                print("NAMAT-RESULT \(round): the other app was \(told.exists ? told.label : "told nothing it shows")")
                // The same file once more, and nothing is ended.
                let again = Date().timeIntervalSince1970
                shareFromOwner(name)
                print("NAMAT-RESULT \(round): shared a second time, it \(arrives(name) ? "arrived" : "DID NOT ARRIVE")")
                notes(since: again, round)
            }
        }
        print("NAMAT-RESULT probe: \(12 - missed.count) of 12 arrived at once")
        XCTAssertEqual(missed, [], "Shares that did not reach the page")
    }
}
