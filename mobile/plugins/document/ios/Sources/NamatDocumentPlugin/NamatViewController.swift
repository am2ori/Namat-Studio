import Capacitor
import NamatDocumentCore
import UIKit
import UniformTypeIdentifiers
import WebKit

/// The one screen of the app: Capacitor's web view, which also serves the app's documents to the page.
open class NamatViewController: CAPBridgeViewController {
    override open func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        // Capacitor's handler reads a whole file into memory, on the main thread. Its creation cannot be replaced, so
        // the handler it made is given the class below, which streams documents and leaves the rest as it was.
        if let handler = configuration.urlSchemeHandler(forURLScheme: "capacitor"),
           type(of: handler) == WebViewAssetHandler.self {
            object_setClass(handler, DocumentAssetHandler.self)
        } else {
            NSLog("Namat: Capacitor's file handler is not what was expected, documents cannot be read")
        }
        return super.webView(with: frame, configuration: configuration)
    }

    override open func capacitorDidLoad() {
        // No preview of a link under a long press, as a browser would show it.
        webView?.allowsLinkPreview = false
    }
}

/// Must not add stored properties: an object of the superclass is turned into this one.
private final class DocumentAssetHandler: WebViewAssetHandler {
    override func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.path.hasPrefix(DocumentURL.prefix) else {
            return super.webView(webView, start: task)
        }
        DocumentServer.shared.serve(task, url: url, range: task.request.value(forHTTPHeaderField: "Range"),
                                    file: DocumentURL.file(path: url.path, root: NamatDocuments.shared.files.root))
    }

    override func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        if DocumentServer.shared.stop(task) { return }
        super.webView(webView, stop: task)
    }
}

/// Sends a file to the page piece by piece. A task is told nothing any more once it was stopped.
private final class DocumentServer {
    static let shared = DocumentServer()
    /// Main thread.
    private var running: Set<ObjectIdentifier> = []

    func stop(_ task: WKURLSchemeTask) -> Bool {
        running.remove(ObjectIdentifier(task)) != nil
    }

    func serve(_ task: WKURLSchemeTask, url: URL, range: String?, file: URL?) {
        let id = ObjectIdentifier(task)
        running.insert(id)
        DispatchQueue.global(qos: .userInitiated).async {
            /// Runs on the main thread unless the task was stopped, and says whether it still runs.
            func tell(_ what: () -> Void) -> Bool {
                DispatchQueue.main.sync {
                    guard self.running.contains(id) else { return false }
                    what()
                    return true
                }
            }
            do {
                guard let file = file else { throw URLError(.fileDoesNotExist) }
                let handle = try FileHandle(forReadingFrom: file)
                defer { try? handle.close() }
                let size = try AppFiles.size(of: file)
                var headers = ["Content-Type": UTType(filenameExtension: file.pathExtension)?.preferredMIMEType
                                   ?? "application/octet-stream",
                               "Accept-Ranges": "bytes", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"]
                var status = 200
                var left = size
                var start = 0
                switch ByteRange.of(range, size: size) {
                case .whole:
                    break
                case .part(let part):
                    status = 206
                    start = part.first
                    left = part.count
                    headers["Content-Range"] = "bytes \(part.first)-\(part.last)/\(size)"
                case .outside:
                    status = 416
                    left = 0
                    headers["Content-Range"] = "bytes */\(size)"
                }
                headers["Content-Length"] = String(left)
                guard let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1",
                                                     headerFields: headers) else { throw URLError(.unknown) }
                guard tell({ task.didReceive(response) }) else { return }
                try handle.seek(toOffset: UInt64(start))
                while left > 0 {
                    let most = min(left, 1 << 20)
                    guard let piece = try autoreleasepool(invoking: { try handle.read(upToCount: most) }),
                          !piece.isEmpty else { throw URLError(.cannotDecodeContentData) }
                    left -= piece.count
                    guard tell({ task.didReceive(piece) }) else { return }
                }
                _ = tell {
                    task.didFinish()
                    self.running.remove(id)
                }
            } catch {
                _ = tell {
                    task.didFailWithError(error)
                    self.running.remove(id)
                }
            }
        }
    }
}
