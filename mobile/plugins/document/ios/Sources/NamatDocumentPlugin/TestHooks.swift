import Foundation
import WebKit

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
        trace(message)
    }

    /// The sign the machine waits for after starting the app. It comes from the page's own first call.
    static func pageIsReady() {
        NSLog("Namat: the page is ready")
        trace("the page is ready")
    }

    /// What was asked of the app and what it answered, with the time, in a file of the temporary folder that a test
    /// reads after a failure.
    static func trace(_ line: String) {
        traceQueue.async {
            let url = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("namat-trace.txt")
            let text = String(format: "%.3f %@\n", Date().timeIntervalSince1970, line)
            guard let handle = try? FileHandle(forWritingTo: url) else {
                _ = try? Data(text.utf8).write(to: url)
                return
            }
            handle.seekToEndOfFile()
            handle.write(Data(text.utf8))
            try? handle.close()
        }
    }

    private static let traceQueue = DispatchQueue(label: "studio.namat.pdf.trace")
    private static weak var webView: WKWebView?

    /// Told so by a test, the app writes what the page's list of recent files holds about each file.
    static func watch(_ view: WKWebView?) {
        webView = view
        CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), nil, { _, _, _, _, _ in
            TestHooks.dumpEntries()
        }, "studio.namat.pdf.test.dump-entries" as CFString, nil, .deliverImmediately)
        CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), nil, { _, _, _, _, _ in
            TestHooks.runScript()
        }, "studio.namat.pdf.test.run-script" as CFString, nil, .deliverImmediately)
    }

    /// The store pictures' test leaves a script in the temporary folder, to ask where things are on the page; its answer
    /// is written beside it.
    private static func runScript() {
        let folder = URL(fileURLWithPath: NSTemporaryDirectory())
        guard let script = try? String(contentsOf: folder.appendingPathComponent("namat-script.js"), encoding: .utf8) else {
            return
        }
        webView?.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
            let answer: String
            switch result {
            case .success(let value): answer = value as? String ?? ""
            case .failure(let error): answer = "error: \(error)"
            }
            _ = try? Data(answer.utf8).write(to: folder.appendingPathComponent("namat-result.txt"), options: .atomic)
        }
    }

    private static func dumpEntries() {
        let script = """
        const done = (q) => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
        const db = await done(indexedDB.open('uts_pdf_studio_db'));
        const all = await done(db.transaction('recent_meta').objectStore('recent_meta').getAll());
        return JSON.stringify(all.map((e) => ({ fileName: e.fileName, unconfirmedSave: e.unconfirmedSave,
          diskFingerprint: e.diskFingerprint, writtenAt: e.writtenAt, hasUnsavedEdits: e.hasUnsavedEdits,
          contentInDraft: e.contentInDraft })));
        """
        webView?.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
            switch result {
            case .success(let value): trace("entries \(value as? String ?? "?")")
            case .failure(let error): trace("entries cannot be read: \(error)")
            }
        }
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
    static func trace(_ line: @autoclosure () -> String) {}
    static func watch(_ view: Any?) {}
    #endif
}
