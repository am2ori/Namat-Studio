import Foundation

/// Only in debug builds: lets a test end the app at the worst moment of a save. Release builds have nothing here.
enum TestHooks {
    #if DEBUG
    /// Started with `-NamatStallSave`: a save stops with the new content complete and the old one still in place, and
    /// says so with a notification of the system that the test waits for.
    static var beforeSwap: (() throws -> Void)? {
        guard ProcessInfo.processInfo.arguments.contains("-NamatStallSave") else { return nil }
        return {
            let name = CFNotificationName("studio.namat.pdf.test.save-stalled" as CFString)
            CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), name, nil, nil, true)
            Thread.sleep(forTimeInterval: 600)
        }
    }
    #else
    static let beforeSwap: (() throws -> Void)? = nil
    #endif
}
