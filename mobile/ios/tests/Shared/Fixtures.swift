import UIKit

/// The documents the tests work with, made by the app that owns files and by the tests themselves.
enum Fixtures {
    static let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]

    /// Launched with `-reset`: the app's folder holds exactly the fixtures.
    static func make() {
        let arguments = ProcessInfo.processInfo.arguments
        guard arguments.contains("-reset") else { return }
        for old in (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? [] {
            try? FileManager.default.removeItem(at: old)
        }
        write("fixture.pdf", pdf("Namat fixture"), in: folder)
        write("second.pdf", pdf("Second fixture"), in: folder)
    }

    static func large(megabytes: Int) -> Data {
        let small = pdf("Large fixture")
        // The bulk is the content of an object that nothing refers to, just before the table of positions: the parts
        // keep their places, and a reader never opens it. (A long comment there had to be read through by PDF.js.)
        // Every 4 KB carry their own number, so that a piece in the wrong place is seen.
        guard let table = small.range(of: Data("\nxref".utf8), options: .backwards)?.lowerBound,
              let start = small.range(of: Data("startxref".utf8), options: .backwards)?.lowerBound else {
            fatalError("The system writes PDF files without a table of positions")
        }
        var data = small.subdata(in: small.startIndex..<table)
        data.append(Data("\n999 0 obj\n<< /Length \(megabytes << 20) >>\nstream\n".utf8))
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
        data.append(Data("\nendstream\nendobj".utf8))
        let position = data.count + 1
        data.append(small.subdata(in: table..<start))
        data.append(Data("startxref\n\(position)\n%%EOF\n".utf8))
        return data
    }

    static func write(_ name: String, _ data: Data, in folder: URL) {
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
