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

struct FileList: View {
    @Environment(\.scenePhase) private var phase
    @State private var lines: [String] = []
    @State private var shared: URL?
    /// The newest of the files made one after the other, each with a name of its own.
    @State private var next: String?
    /// Kept, so that a name is never used twice, also after this app was ended.
    @AppStorage("made") private var made = 0
    /// What the share sheet said when it closed.
    @State private var told = "nothing yet"

    var body: some View {
        List {
            Button("refresh") { lines = Fixtures.describe() }
            Text("told \(told)")
            Button("next file") {
                made += 1
                let name = "cold-\(made).pdf"
                Fixtures.write(name, Fixtures.pdf(name), in: Fixtures.folder)
                next = name
            }
            if let next {
                Button("share \(next)") { share(Fixtures.folder.appendingPathComponent(next)) }
            }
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
        told = "the sheet is open"
        sheet.completionWithItemsHandler = { activity, completed, _, error in
            told = "activity=\(activity?.rawValue ?? "none") completed=\(completed) error=\(error?.localizedDescription ?? "none")"
        }
        sheet.popoverPresentationController?.sourceView = root.view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: root.view.bounds.midX, y: root.view.bounds.midY, width: 0, height: 0)
        root.present(sheet, animated: true)
    }
}
