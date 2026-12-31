import SwiftUI
import UIKit

/// Another app with PDF files of its own, as the user's other apps are. It shows what its files hold, so that a test
/// can tell what a save really wrote.
@main
struct FileOwnerApp: App {
    var body: some Scene {
        WindowGroup { FileList() }
    }
}

enum Fixtures {
    static let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]

    /// Launched with `-reset`: the folder holds exactly the fixtures. With `-large <megabytes>`, one large file too.
    static func make() {
        let arguments = ProcessInfo.processInfo.arguments
        guard arguments.contains("-reset") else { return }
        for old in (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? [] {
            try? FileManager.default.removeItem(at: old)
        }
        write("fixture.pdf", pdf("Namat fixture"))
        write("second.pdf", pdf("Second fixture"))
        if let at = arguments.firstIndex(of: "-large"), at + 1 < arguments.count, let megabytes = Int(arguments[at + 1]) {
            var data = pdf("Large fixture")
            // A comment at the end keeps it a PDF.
            data.append(Data("%".utf8))
            // Every 4 KB carry their own number, so that a piece in the wrong place is seen.
            var block = [UInt8](repeating: UInt8(ascii: "x"), count: 1 << 20)
            for megabyte in 0..<megabytes {
                for page in 0..<256 {
                    var number = UInt32(megabyte * 256 + page)
                    for at in 0..<8 {
                        block[page * 4096 + at] = UInt8(ascii: "0") + UInt8(number % 10)
                        number /= 10
                    }
                }
                data.append(contentsOf: block)
            }
            data.append(Data("\n%%EOF\n".utf8))
            write("large.pdf", data)
        }
    }

    static func write(_ name: String, _ data: Data) {
        // The test cannot work without them.
        try! data.write(to: folder.appendingPathComponent(name))
    }

    static func pdf(_ text: String) -> Data {
        UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 300, height: 400)).pdfData { context in
            context.beginPage()
            (text as NSString).draw(at: CGPoint(x: 30, y: 30), withAttributes: [.font: UIFont.systemFont(ofSize: 18)])
        }
    }

    static func hash(_ data: Data) -> String {
        var h: UInt32 = 0x811c9dc5
        data.withUnsafeBytes { bytes in
            for byte in bytes { h = (h ^ UInt32(byte)) &* 0x01000193 }
        }
        return String(format: "%08x", h)
    }

    static func describe() -> [String] {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        return files.filter { $0.pathExtension == "pdf" }.sorted { $0.lastPathComponent < $1.lastPathComponent }.map {
            guard let data = try? Data(contentsOf: $0) else { return "\($0.lastPathComponent) unreadable" }
            return "\($0.lastPathComponent) size=\(data.count) hash=\(hash(data))"
        }
    }
}

struct FileList: View {
    @Environment(\.scenePhase) private var phase
    @State private var lines: [String] = []
    @State private var shared: URL?

    var body: some View {
        List {
            Button("refresh") { lines = Fixtures.describe() }
            // For a test that opens the picker here.
            Text(Fixtures.folder.path)
            ForEach(lines, id: \.self) { line in
                Text(line)
                let name = String(line.split(separator: " ")[0])
                Button("share \(name)") { share(Fixtures.folder.appendingPathComponent(name)) }
            }
        }
        .onAppear {
            Fixtures.make()
            lines = Fixtures.describe()
        }
        .onChange(of: phase) { _, now in
            if now == .active { lines = Fixtures.describe() }
        }
    }

    private func share(_ url: URL) {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        guard let root = scene?.windows.first?.rootViewController else { return }
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = root.view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: root.view.bounds.midX, y: root.view.bounds.midY, width: 0, height: 0)
        root.present(sheet, animated: true)
    }
}
