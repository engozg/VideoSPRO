import Foundation
import Metal
import VideoToolbox

struct VideoToolboxSupport: Codable {
    let h264Decode: Bool
    let hevcDecode: Bool
    let proresDecode: Bool
    let av1Decode: Bool
}

struct HardwareProbeReport: Codable {
    let cpuBrand: String
    let architecture: String
    let physicalMemoryBytes: UInt64
    let processorCount: Int
    let macosVersion: String
    let gpuName: String
    let metalSupported: Bool
    let coremlComputeUnits: String
    let screenCaptureKitAvailable: Bool
    let videoToolbox: VideoToolboxSupport
}

enum HardwareProbe {
    static func collect() -> HardwareProbeReport {
        let cpuBrand = sysctlString("machdep.cpu.brand_string") ?? "Apple Silicon / macOS"
        #if arch(arm64)
        let arch = "arm64"
        #elseif arch(x86_64)
        let arch = "x86_64"
        #else
        let arch = "unknown"
        #endif

        let processInfo = ProcessInfo.processInfo
        let osVer = processInfo.operatingSystemVersion
        let versionString = "\(osVer.majorVersion).\(osVer.minorVersion).\(osVer.patchVersion)"

        let device = MTLCreateSystemDefaultDevice()
        let gpuName = device?.name ?? "Metal GPU Bulunamadı"
        let metalSupported = device != nil

        let vt = VideoToolboxSupport(
            h264Decode: VTIsHardwareDecodeSupported(kCMVideoCodecType_H264),
            hevcDecode: VTIsHardwareDecodeSupported(kCMVideoCodecType_HEVC),
            proresDecode: VTIsHardwareDecodeSupported(kCMVideoCodecType_AppleProRes422),
            av1Decode: VTIsHardwareDecodeSupported(kCMVideoCodecType_AV1)
        )

        return HardwareProbeReport(
            cpuBrand: cpuBrand,
            architecture: arch,
            physicalMemoryBytes: processInfo.physicalMemory,
            processorCount: processInfo.processorCount,
            macosVersion: versionString,
            gpuName: gpuName,
            metalSupported: metalSupported,
            coremlComputeUnits: "all",
            screenCaptureKitAvailable: true,
            videoToolbox: vt
        )
    }

    private static func sysctlString(_ key: String) -> String? {
        var size: Int = 0
        guard sysctlbyname(key, nil, &size, nil, 0) == 0, size > 0 else {
            return nil
        }
        var buffer = [CChar](repeating: 0, count: size)
        guard sysctlbyname(key, &buffer, &size, nil, 0) == 0 else {
            return nil
        }
        return String(cString: buffer).trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
