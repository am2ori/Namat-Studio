import Foundation

/// Only in debug builds: lets a test end the app at the worst moment of a save. Release builds have nothing here.
enum TestHooks {
    #if DEBUG
    /// Started with `-NamatEndPageOnPick`: the answer of the picker waits until a test has ended the page's process,
    /// which it is told with a notification of the system.
    static func beforeAnswer(_ documents: NamatDocuments, then answer: @escaping () -> Void) {
        guard ProcessInfo.processInfo.arguments.contains("-NamatEndPageOnPick") else { return answer() }
        let asked = documents.page
        let name = CFNotificationName("studio.namat.pdf.test.picker-answering" as CFString)
        CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), name, nil, nil, true)
        func wait() {
            if documents.page != asked { return answer() }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1, execute: wait)
        }
        wait()
    }

    /// Started with `-NamatForgetPicks`: the choice is not written down, as before. The test uses it to show that the
    /// document is then lost.
    static var forgetsPicks: Bool { ProcessInfo.processInfo.arguments.contains("-NamatForgetPicks") }

    /// Into the system's log, for the machine to read after a failure.
    static func log(_ message: String) {
        NSLog("Namat: %@", message)
    }

    /// The sign the machine waits for after starting the app. It comes from the page's own first call.
    static func pageIsReady() {
        NSLog("Namat: the page is ready")
    }

    private static let goOn = DispatchSemaphore(value: 0)

    /// Started with `-NamatHoldSave`: the same stop, until the test says to go on. The test ends the page meanwhile.
    private static var holdSave: () throws -> Void {
        {
            let center = CFNotificationCenterGetDarwinNotifyCenter()
            CFNotificationCenterAddObserver(center, nil, { _, _, _, _, _ in TestHooks.goOn.signal() },
                                            "studio.namat.pdf.test.save-go-on" as CFString, nil, .deliverImmediately)
            let name = CFNotificationName("studio.namat.pdf.test.save-stalled" as CFString)
            CFNotificationCenterPostNotification(center, name, nil, nil, true)
            if goOn.wait(timeout: .now() + 180) == .timedOut { log("the held save was not told to go on") }
        }
    }

    /// Started with `-NamatStallSave`: a save stops with the new content complete and the old one still in place, and
    /// says so with a notification of the system that the test waits for.
    static var beforeSwap: (() throws -> Void)? {
        if ProcessInfo.processInfo.arguments.contains("-NamatHoldSave") { return holdSave }
        guard ProcessInfo.processInfo.arguments.contains("-NamatStallSave") else { return nil }
        return {
            let name = CFNotificationName("studio.namat.pdf.test.save-stalled" as CFString)
            CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), name, nil, nil, true)
            Thread.sleep(forTimeInterval: 600)
        }
    }
    #else
    static let beforeSwap: (() throws -> Void)? = nil
    static func log(_ message: String) {}
    static func beforeAnswer(_ documents: NamatDocuments, then answer: @escaping () -> Void) { answer() }
    static let forgetsPicks = false
    static func pageIsReady() {}
    #endif
}
