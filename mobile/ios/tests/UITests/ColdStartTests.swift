import XCTest

/// A file shared from another app while this one is not running, many times over, each time another file. A document
/// that is now and then lost is what somebody trying the app for the first time would meet.
final class ColdStartTests: NamatTestCase {
    func testEveryFileSharedAtAColdStartArrives() {
        let rounds = Int(ProcessInfo.processInfo.environment["NAMAT_ROUNDS"] ?? "") ?? 10
        resetOwnerFiles()
        // Once, so that the page holds nothing back and lets go of what it is given.
        startApp()
        app.terminate()
        var missed: [Int] = []
        var slowest: TimeInterval = 0
        for round in 1...rounds {
            app.terminate()
            owner.activate()
            let another = owner.buttons["next file"].firstMatch
            XCTAssertTrue(another.waitForExistence(timeout: 60), "The other app is not there")
            another.tap()
            let name = "cold-\(round).pdf"
            let since = Date().timeIntervalSince1970
            shareFromOwner(name)
            let arrived = app.staticTexts.matching(NSPredicate(
                format: "label BEGINSWITH %@ OR label BEGINSWITH %@", "waiting name=\(name) ", "sent name=\(name) ")).firstMatch
            if arrived.waitForExistence(timeout: 45) {
                slowest = max(slowest, Date().timeIntervalSince1970 - since)
                continue
            }
            missed.append(round)
            keep("missed-\(round)")
            print("NAMAT-RESULT cold start \(round): \(name) did not arrive; shared at \(since)")
            for line in trace where (Double(line.prefix { $0 != " " }) ?? 0) >= since - 1 {
                print("NAMAT-RESULT cold start \(round): \(line)")
            }
        }
        print("NAMAT-RESULT cold starts from another app: \(rounds - missed.count) of \(rounds) arrived, "
              + "the slowest \(String(format: "%.1f", slowest)) s after the share button")
        XCTAssertEqual(missed, [], "Files that never reached the page")
    }
}
