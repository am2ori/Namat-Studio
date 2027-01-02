import Capacitor
import NamatDocumentCore
import PhotosUI
import UIKit
import UniformTypeIdentifiers
import WebKit

/// The iPhone and iPad half of src/platform/nativeDocument.ts.
@objc(NamatDocumentPlugin)
public class NamatDocumentPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NamatDocumentPlugin"
    public let jsName = "NamatDocument"
    public let pluginMethods: [CAPPluginMethod] = [
        "pick", "pickImage", "takeWaiting", "reopen", "forget", "release", "received", "beginStage", "stageCopy", "appendStage", "dropStage",
        "overwrite", "saveAs", "share", "print", "keepDraft", "drafts", "dropDrafts", "keep", "kept", "deviceMemory", "setAppearance", "openExternal"
    ].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    private var documents: NamatDocuments { NamatDocuments.shared }
    /// The dialog of the system that is open, if any. Main thread.
    private var dialog: Dialog?
    private var pictureDialog: PictureDialog?

    override public func load() {
        DispatchQueue.main.async {
            self.documents.plugin = self
            TestHooks.watch(self.webView)
        }
    }

    // MARK: - Opening

    @objc func pick(_ call: CAPPluginCall) {
        let multiple = call.getBool("multiple") ?? false
        DispatchQueue.main.async {
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.pdf])
            picker.allowsMultipleSelection = multiple
            let asking = self.documents.page
            self.present(picker, for: call) { urls in
                guard let urls = urls else { return call.resolve(["documents": [], "failed": []]) }
                // Held until read: the permission belongs to these very URLs.
                let scoped = urls.filter { $0.startAccessingSecurityScopedResource() }
                self.documents.queue.async {
                    defer { scoped.forEach { $0.stopAccessingSecurityScopedResource() } }
                    var opened: [DocumentInfo] = []
                    var failed: [String] = []
                    var first: DocumentError?
                    for url in urls {
                        do {
                            opened.append(try self.documents.store.open(url, inPlace: true, arrived: true,
                                                                        coming: self.documents.announce))
                        } catch {
                            first = first ?? DocumentError.from(error)
                            failed.append(url.lastPathComponent)
                        }
                    }
                    if opened.isEmpty, let error = first { return call.reject(error) }
                    DispatchQueue.main.async {
                        TestHooks.beforeAnswer(self.documents) {
                            self.answer(call, asked: asking, documents: opened, failed: failed)
                        }
                    }
                }
            }
        }
    }

    /// Main thread. The page that asked may be ending at this very moment, and the answer with it: what was chosen is
    /// written down like what arrives by itself, until the page says it has it (`received`).
    private func answer(_ call: CAPPluginCall, asked: Int, documents opened: [DocumentInfo], failed: [String]) {
        let samePage = asked == documents.page
        if !TestHooks.forgetsPicks {
            _ = documents.arrivals.add(.init(documents: opened, failed: samePage ? [] : failed), listening: samePage)
        }
        if samePage {
            return call.resolve(["documents": opened.map(json), "failed": failed])
        }
        TestHooks.log("the page that asked is gone: \(opened.count) chosen file(s) go to the next one")
        // The new page may have asked for what waits already.
        guard hasListeners("documentsArrived") else { return }
        let batch = takeArrivals()
        if !batch.isEmpty { deliver(batch) }
    }

    /// The system's picture picker runs in a process of its own and hands over what was chosen: no permission.
    @objc func pickImage(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let presenter = self.presenter() else { return call.reject(.busy) }
            var configuration = PHPickerConfiguration()
            configuration.filter = .images
            configuration.preferredAssetRepresentationMode = .compatible
            let picker = PHPickerViewController(configuration: configuration)
            let dialog = PictureDialog { [weak self] result in
                self?.pictureDialog = nil
                guard let provider = result?.itemProvider else { return call.resolve(["status": "cancelled"]) }
                self?.hand(over: provider, to: call)
            }
            self.pictureDialog = dialog
            picker.delegate = dialog
            presenter.present(picker, animated: true)
            picker.presentationController?.delegate = dialog
        }
    }

    private func hand(over provider: NSItemProvider, to call: CAPPluginCall) {
        provider.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { url, error in
            guard let url = url else {
                return call.reject(DocumentError(.unreadable, error?.localizedDescription ?? "The picture cannot be read"))
            }
            // The file is gone when this block ends, so the queue is waited for.
            self.documents.queue.sync {
                do {
                    let picture = try self.documents.store.holdPicture(url)
                    call.resolve(["status": "chosen", "picture": [
                        "name": picture.name, "url": self.address(.open, picture.folder, picture.name)
                    ]])
                } catch {
                    call.reject(DocumentError.from(error))
                }
            }
        }
    }

    @objc func takeWaiting(_ call: CAPPluginCall) {
        TestHooks.pageIsReady()
        // Behind the reading of whatever has arrived, so that nothing is still on its way when the answer goes out.
        documents.queue.async {
            DispatchQueue.main.async {
                let batch = self.takeArrivals()
                TestHooks.log("the page asks: \(batch.documents.count) waiting, \(batch.failed.count) failed")
                call.resolve(self.json(batch))
            }
        }
    }

    /// Main thread.
    func deliver(_ batch: Arrivals<DocumentInfo>.Batch) {
        notifyListeners("documentsArrived", data: json(batch))
    }

    /// What arrived while nobody listened is not left lying: the page may have asked for it before it came.
    override public func addListener(_ call: CAPPluginCall) {
        super.addListener(call)
        guard call.getString("eventName") == "documentsArrived" else { return }
        documents.queue.async {
            DispatchQueue.main.async {
                let batch = self.takeArrivals()
                TestHooks.log("a listener: \(batch.documents.count) waiting")
                if !batch.isEmpty { self.deliver(batch) }
            }
        }
    }

    /// Main thread.
    private func takeArrivals() -> Arrivals<DocumentInfo>.Batch {
        let (batch, dropped) = documents.arrivals.take(name: \.name)
        documents.queue.async { dropped.forEach { self.documents.store.discard(folder: $0.folder) } }
        return batch
    }

    /// Asked before every navigation, also the reload after the system ended the page's process. Decides nothing.
    override public func shouldOverrideLoad(_ navigationAction: WKNavigationAction) -> NSNumber? {
        if navigationAction.targetFrame?.isMainFrame == true,
           Navigation.startsNewPage(to: navigationAction.request.url, from: webView?.url,
                                    isReload: navigationAction.navigationType == .reload, origin: origin) {
            TestHooks.trace("a new page")
            // On the file queue now, before the page that is about to load can call anything.
            DispatchQueue.main.async {
                self.documents.page += 1
                self.documents.arrivals.pageStarted()
            }
            documents.queue.async { self.documents.store.pageStarted() }
        }
        return nil
    }

    @objc func reopen(_ call: CAPPluginCall) {
        onFileQueue(call) {
            let ref = try call.required("ref")
            guard let info = try self.documents.store.reopen(ref) else { return ["status": "missing"] }
            TestHooks.trace("reopen hands over size=\(info.size) sha=\(info.sha256.prefix(12))")
            return ["status": "opened", "document": self.json(info)]
        }
    }

    @objc func forget(_ call: CAPPluginCall) {
        let refs = call.getArray("refs", String.self)
        onFileQueue(call) {
            try self.documents.store.forget(refs)
            return [:]
        }
    }

    @objc func release(_ call: CAPPluginCall) {
        onCopy(call) { folder in
            guard self.documents.store.release(folder: folder) else {
                return NSLog("Namat: release of a copy the app does not have")
            }
        }
    }

    @objc func received(_ call: CAPPluginCall) {
        onCopy(call) { folder in
            self.documents.store.received(folder: folder)
            DispatchQueue.main.async { self.documents.arrivals.received { $0.folder == folder } }
        }
    }

    /// The url comes from the page: anything but the address of a copy the app made has no effect.
    private func onCopy(_ call: CAPPluginCall, _ act: @escaping (String) -> Void) {
        onFileQueue(call) {
            let address = try call.required("url")
            if let folder = DocumentURL.openFolder(of: address, origin: self.origin) {
                act(folder)
            } else {
                NSLog("Namat: a url that is not one of a copy was ignored")
            }
            return [:]
        }
    }

    // MARK: - Stages

    @objc func beginStage(_ call: CAPPluginCall) {
        onFileQueue(call) {
            guard let size = call.getInt("size") else { throw DocumentError(.failed, "size is missing") }
            return ["stage": try self.documents.stages.begin(size: size)]
        }
    }

    @objc func stageCopy(_ call: CAPPluginCall) {
        onFileQueue(call) {
            guard let file = self.documents.store.copy(at: try call.required("url"), origin: self.origin) else {
                throw DocumentError(.noCopy, "The app has no such copy")
            }
            return ["stage": try self.documents.stages.begin(copyOf: file)]
        }
    }

    @objc func appendStage(_ call: CAPPluginCall) {
        onFileQueue(call) {
            try self.documents.stages.append(try call.required("stage"), base64: try call.required("base64"))
            return [:]
        }
    }

    @objc func dropStage(_ call: CAPPluginCall) {
        onFileQueue(call) {
            self.documents.stages.drop(try call.required("stage"))
            return [:]
        }
    }

    // MARK: - Saving

    @objc func overwrite(_ call: CAPPluginCall) {
        onFileQueue(call) {
            let stage = try self.documents.stages.complete(try call.required("stage"))
            let ref = try call.required("ref")
            self.had(ref)
            guard let info = try self.documents.store.overwrite(ref, with: stage, beforeSwap: TestHooks.beforeSwap) else {
                return ["status": "not-writable"]
            }
            TestHooks.trace("overwrite wrote size=\(info.size) sha=\(info.sha256.prefix(12))")
            return ["status": "saved", "document": self.json(info)]
        }
    }

    /// A page that saves a document has it, whether it said so or not. Its copy is from before this save and must never
    /// reach a later page as if it were the file. On the file queue, so ahead of what a later page asks.
    private func had(_ ref: String) {
        DispatchQueue.main.async {
            let had = self.documents.arrivals.received { $0.ref == ref }
            self.documents.queue.async { had.forEach { self.documents.store.received(folder: $0.folder) } }
        }
    }

    @objc func saveAs(_ call: CAPPluginCall) {
        documents.queue.async {
            do {
                let stage = try self.documents.stages.complete(try call.required("stage"))
                // The dialog moves what it gets, so it gets a copy under the wanted name.
                let outgoing = try self.documents.outgoing(stage, name: try call.required("name"))
                DispatchQueue.main.async {
                    let picker = UIDocumentPickerViewController(forExporting: [outgoing], asCopy: false)
                    self.present(picker, for: call) { urls in
                        guard let destination = urls?.first else { return call.resolve(["status": "cancelled"]) }
                        let accessing = destination.startAccessingSecurityScopedResource()
                        self.onFileQueue(call) {
                            defer { if accessing { destination.stopAccessingSecurityScopedResource() } }
                            let info = try self.documents.store.adopt(destination, stage: stage)
                            // Saved over a file that still waited to be given: that one is older too.
                            self.had(info.ref)
                            return ["status": "saved", "document": self.json(info)]
                        }
                    }
                }
            } catch {
                call.reject(DocumentError.from(error))
            }
        }
    }

    // MARK: - Out of the app

    @objc func share(_ call: CAPPluginCall) {
        documents.queue.async {
            do {
                let stage = try self.documents.stages.complete(try call.required("stage"))
                let file = try self.documents.outgoing(stage, name: try call.required("name"))
                DispatchQueue.main.async {
                    guard let presenter = self.presenter() else { return call.reject(.busy) }
                    let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
                    sheet.completionWithItemsHandler = { _, completed, _, error in
                        if let error = error { return call.reject(DocumentError.from(error)) }
                        call.resolve(["status": completed ? "shared" : "cancelled"])
                    }
                    // On iPad the sheet is a popover and needs a place to point at.
                    sheet.popoverPresentationController?.sourceView = presenter.view
                    sheet.popoverPresentationController?.sourceRect = presenter.view.bounds.middle
                    sheet.popoverPresentationController?.permittedArrowDirections = []
                    presenter.present(sheet, animated: true)
                }
            } catch {
                call.reject(DocumentError.from(error))
            }
        }
    }

    @objc func print(_ call: CAPPluginCall) {
        documents.queue.async {
            do {
                let stage = try self.documents.stages.complete(try call.required("stage"))
                let job = try call.required("jobName")
                let file = try self.documents.outgoing(stage, name: job.lowercased().hasSuffix(".pdf") ? job : job + ".pdf")
                DispatchQueue.main.async { self.showPrintDialog(call, file: file, job: job) }
            } catch {
                call.reject(DocumentError.from(error))
            }
        }
    }

    private func showPrintDialog(_ call: CAPPluginCall, file: URL, job: String) {
        guard UIPrintInteractionController.isPrintingAvailable else {
            return call.reject(DocumentError(.noPrinter, "This device cannot print"))
        }
        guard UIPrintInteractionController.canPrint(file) else {
            return call.reject(DocumentError(.failed, "The system cannot print this file"))
        }
        guard let presenter = presenter() else { return call.reject(.busy) }
        let controller = UIPrintInteractionController.shared
        let info = UIPrintInfo(dictionary: nil)
        info.jobName = job
        info.outputType = .general
        controller.printInfo = info
        controller.printingItem = file
        let finished: UIPrintInteractionController.CompletionHandler = { _, completed, error in
            if let error = error { return call.reject(DocumentError.from(error)) }
            call.resolve(["status": completed ? "printed" : "cancelled"])
        }
        let shown = UIDevice.current.userInterfaceIdiom == .pad
            ? controller.present(from: presenter.view.bounds.middle, in: presenter.view, animated: true,
                                 completionHandler: finished)
            : controller.present(animated: true, completionHandler: finished)
        if !shown { call.reject(DocumentError(.failed, "The print dialog did not open")) }
    }

    @objc func openExternal(_ call: CAPPluginCall) {
        guard let text = call.getString("url"), let url = URL(string: text),
              ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") else {
            return call.reject(DocumentError(.failed, "Only web pages and mail addresses are opened"))
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(url, options: [:]) { opened in
                if opened { return call.resolve() }
                call.reject(DocumentError(.failed, "Nothing on this device opens \(text)"))
            }
        }
    }

    // MARK: - Drafts

    @objc func keepDraft(_ call: CAPPluginCall) {
        onFileQueue(call) {
            // Without a stage only what the page wrote beside the draft is replaced.
            let stage = try call.getString("stage").map { try self.documents.stages.complete($0) }
            let id = try call.required("id")
            let meta = try call.required("meta")
            // The stage belongs to this queue, the drafts to theirs.
            try self.documents.notes.sync { try self.documents.drafts.keep(id: id, meta: meta, content: stage) }
            return [:]
        }
    }

    @objc func drafts(_ call: CAPPluginCall) {
        onNotesQueue(call) {
            let list: [[String: Any]] = try self.documents.drafts.list().map { draft in
                ["id": draft.id, "meta": draft.meta, "size": draft.size, "changedAt": Int(draft.changedAt),
                 "url": self.address(.drafts, draft.folder, Drafts.contentName)]
            }
            return ["drafts": list]
        }
    }

    @objc func dropDrafts(_ call: CAPPluginCall) {
        let ids = call.getArray("ids", String.self)
        onNotesQueue(call) {
            guard let ids = ids else { throw DocumentError(.failed, "ids is missing") }
            try self.documents.drafts.drop(ids: ids)
            return [:]
        }
    }

    // MARK: - Kept texts

    /// The appearance chosen in the app, which may differ from the system's. Set on the window, so that the time and
    /// battery, the ground behind the page and the system's own sheets all follow it.
    @objc func setAppearance(_ call: CAPPluginCall) {
        guard let dark = call.getBool("dark") else { return call.reject(DocumentError(.failed, "dark is missing")) }
        DispatchQueue.main.async {
            guard let window = self.bridge?.viewController?.view.window else {
                return call.reject(DocumentError(.failed, "There is no window"))
            }
            window.overrideUserInterfaceStyle = dark ? .dark : .light
            call.resolve()
        }
    }

    /// How much memory the device has, so that the page knows what it can take on.
    @objc func deviceMemory(_ call: CAPPluginCall) {
        call.resolve(["bytes": ProcessInfo.processInfo.physicalMemory])
    }

    @objc func keep(_ call: CAPPluginCall) {
        let value = call.getString("value")
        let removes = call.options["value"] is NSNull
        onNotesQueue(call) {
            guard value != nil || removes else { throw DocumentError(.failed, "value is missing") }
            try self.documents.kept.keep(try call.required("key"), value)
            return [:]
        }
    }

    @objc func kept(_ call: CAPPluginCall) {
        onNotesQueue(call) {
            let value = try self.documents.kept.kept(try call.required("key"))
            return ["value": value ?? NSNull()]
        }
    }

    // MARK: - Helpers

    private func onFileQueue(_ call: CAPPluginCall, _ work: @escaping () throws -> [String: Any]) {
        answer(call, on: documents.queue, work)
    }

    private func onNotesQueue(_ call: CAPPluginCall, _ work: @escaping () throws -> [String: Any]) {
        answer(call, on: documents.notes, work)
    }

    private func answer(_ call: CAPPluginCall, on queue: DispatchQueue,
                        _ work: @escaping () throws -> [String: Any]) {
        TestHooks.trace("asked \(call.methodName ?? "?")")
        queue.async {
            do {
                let answer = try work()
                TestHooks.trace("answers \(call.methodName ?? "?")")
                call.resolve(answer)
            } catch {
                call.reject(DocumentError.from(error))
            }
        }
    }

    private func presenter() -> UIViewController? {
        guard dialog == nil, pictureDialog == nil, let root = bridge?.viewController, root.presentedViewController == nil else { return nil }
        return root
    }

    private func present(_ picker: UIDocumentPickerViewController, for call: CAPPluginCall,
                         then: @escaping ([URL]?) -> Void) {
        guard let presenter = presenter() else { return call.reject(.busy) }
        let dialog = Dialog { [weak self] urls in
            self?.dialog = nil
            then(urls)
        }
        self.dialog = dialog
        picker.delegate = dialog
        presenter.present(picker, animated: true)
        picker.presentationController?.delegate = dialog
    }

    private var origin: URL { bridge?.config.localURL ?? URL(string: "capacitor://localhost")! }

    private func address(_ area: DocumentURL.Area, _ folder: String, _ name: String) -> String {
        return DocumentURL.make(origin: origin, area: area, folder: folder, name: name)
    }

    private func json(_ info: DocumentInfo) -> [String: Any] {
        ["ref": info.ref, "name": info.name, "size": info.size, "url": address(.open, info.folder, info.file),
         "canOverwrite": info.canOverwrite, "isLasting": info.isLasting, "sha256": info.sha256]
    }

    private func json(_ batch: Arrivals<DocumentInfo>.Batch) -> [String: Any] {
        ["documents": batch.documents.map(json), "failed": batch.failed]
    }
}

/// Answers exactly once, however the dialog was closed. `nil`: the user went back.
private final class Dialog: NSObject, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
    private var answer: (([URL]?) -> Void)?

    init(_ answer: @escaping ([URL]?) -> Void) {
        self.answer = answer
    }

    private func finish(_ urls: [URL]?) {
        let answer = self.answer
        self.answer = nil
        answer?(urls)
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        finish(urls)
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        finish(nil)
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        finish(nil)
    }
}

/// The same for the picture picker.
private final class PictureDialog: NSObject, PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
    private var answer: ((PHPickerResult?) -> Void)?

    init(_ answer: @escaping (PHPickerResult?) -> Void) {
        self.answer = answer
    }

    private func finish(_ result: PHPickerResult?) {
        let answer = self.answer
        self.answer = nil
        answer?(result)
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true) { self.finish(results.first) }
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        finish(nil)
    }
}

private extension CAPPluginCall {
    func required(_ name: String) throws -> String {
        guard let value = getString(name) else { throw DocumentError(.failed, "\(name) is missing") }
        return value
    }

    func reject(_ error: DocumentError) {
        reject(error.message, error.code.rawValue)
    }
}

private extension DocumentError {
    static let busy = DocumentError(.failed, "Another dialog is open")
}

private extension CGRect {
    var middle: CGRect { CGRect(x: midX, y: midY, width: 0, height: 0) }
}
