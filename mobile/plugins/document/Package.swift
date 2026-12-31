// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "NamatDocument",
    // The app's lowest version is 17.4. A package can only say 17, because Capacitor's generated package above it does.
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "NamatDocument", targets: ["NamatDocumentPlugin"])
    ],
    dependencies: [
        .package(name: "capacitor-ios", path: "../../ios/App/CapApp-SPM/symlinks/capacitor-ios")
    ],
    targets: [
        // Plain Swift: everything that can be tested without the web view.
        .target(name: "NamatDocumentCore", path: "ios/Sources/NamatDocumentCore"),
        .target(
            name: "NamatDocumentPlugin",
            dependencies: [
                "NamatDocumentCore",
                .product(name: "Capacitor", package: "capacitor-ios")
            ],
            path: "ios/Sources/NamatDocumentPlugin"),
        .testTarget(
            name: "NamatDocumentCoreTests",
            dependencies: ["NamatDocumentCore"],
            path: "ios/Tests/NamatDocumentCoreTests")
    ]
)
