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

    /// Like a scan: 30 pages, each with a picture of its own of random bytes, so that all of the file is real content
    /// that a reader opens page by page. The table of positions is made for it.
    static func large(megabytes: Int) -> Data {
        let pages = 30
        let side = Int((Double(megabytes << 20) / Double(pages * 3)).squareRoot())
        var data = Data()
        data.reserveCapacity((megabytes + 1) << 20)
        var positions: [Int] = []
        func add(_ text: String) { data.append(Data(text.utf8)) }
        func object(_ body: () -> Void) {
            positions.append(data.count)
            add("\(positions.count) 0 obj\n")
            body()
            add("\nendobj\n")
        }
        func stream(_ about: String, _ content: Data) {
            add("<< \(about) /Length \(content.count) >>\nstream\n")
            data.append(content)
            add("\nendstream")
        }
        add("%PDF-1.4\n")
        object { add("<< /Type /Catalog /Pages 2 0 R >>") }
        // Objects 3, 4 and 5 are the first page, what it draws and its picture; three more for each page after it.
        object {
            add("<< /Type /Pages /Count \(pages) /Kids [\((0..<pages).map { "\(3 + 3 * $0) 0 R" }.joined(separator: " "))] >>")
        }
        var state: UInt64 = 0x9E37_79B9_7F4A_7C15
        var pixels = [UInt64](repeating: 0, count: (side * side * 3 + 7) / 8)
        for page in 0..<pages {
            let first = 3 + 3 * page
            object {
                add("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents \(first + 1) 0 R "
                    + "/Resources << /XObject << /Im0 \(first + 2) 0 R >> >> >>")
            }
            object { stream("", Data("q 300 0 0 400 0 0 cm /Im0 Do Q".utf8)) }
            for index in pixels.indices {
                state ^= state << 13
                state ^= state >> 7
                state ^= state << 17
                pixels[index] = state
            }
            object {
                stream("/Type /XObject /Subtype /Image /Width \(side) /Height \(side) /ColorSpace /DeviceRGB "
                       + "/BitsPerComponent 8", pixels.withUnsafeBytes { Data($0.prefix(side * side * 3)) })
            }
        }
        let table = data.count
        add("xref\n0 \(positions.count + 1)\n0000000000 65535 f \n")
        for position in positions { add(String(format: "%010d 00000 n \n", position)) }
        add("trailer\n<< /Size \(positions.count + 1) /Root 1 0 R >>\nstartxref\n\(table)\n%%EOF\n")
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
