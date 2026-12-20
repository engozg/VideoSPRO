// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "VideoSPROCore",
    platforms: [
        .macOS(.v14)
    ],
    products: [
        .executable(
            name: "videospro-native",
            targets: ["VideoSPROCore"]
        )
    ],
    targets: [
        .executableTarget(
            name: "VideoSPROCore",
            path: "Sources/VideoSPROCore",
            swiftSettings: [
                .swiftLanguageMode(.v5)
            ]
        )
    ]
)
