import Foundation

struct ProgressEvent: Codable {
    let event: String
    let progress: Double
}

struct ErrorPayload: Codable {
    let error: String
}

func emitJSON<T: Encodable>(_ value: T) {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys]
    if let data = try? encoder.encode(value),
       let text = String(data: data, encoding: .utf8) {
        print(text)
        fflush(stdout)
    }
}

func emitError(_ message: String) -> Never {
    let encoder = JSONEncoder()
    if let data = try? encoder.encode(ErrorPayload(error: message)),
       let text = String(data: data, encoding: .utf8) {
        FileHandle.standardError.write((text + "\n").data(using: .utf8) ?? Data())
    }
    exit(1)
}

func argValue(_ flag: String, in args: [String]) -> String? {
    guard let idx = args.firstIndex(of: flag), idx + 1 < args.count else {
        return nil
    }
    return args[idx + 1]
}

@main
struct VideoSPROCoreCLI {
    static func main() async {
        let args = Array(CommandLine.arguments.dropFirst())
        guard let subcommand = args.first else {
            emitError("Alt komut belirtilmedi. Kullanılabilir: probe-hardware, probe-media, transcode, tile-plan, ssim, coreml-run, metal-enhance, list-capture-sources, record-screen, sha256, itunes-search")
        }
        let rest = Array(args.dropFirst())

        do {
            switch subcommand {
            case "probe-hardware":
                emitJSON(HardwareProbe.collect())

            case "probe-media":
                guard let path = rest.first else {
                    emitError("probe-media için dosya yolu gerekli.")
                }
                let result = try await VideoToolboxEngine.probeMedia(path: path)
                emitJSON(result)

            case "transcode":
                guard let input = argValue("--input", in: rest),
                      let output = argValue("--output", in: rest) else {
                    emitError("transcode için --input ve --output zorunludur.")
                }
                let codec = argValue("--codec", in: rest) ?? "hevc"
                let bitrate = argValue("--bitrate", in: rest).flatMap(Int.init)
                let width = argValue("--width", in: rest).flatMap(Int.init)
                let height = argValue("--height", in: rest).flatMap(Int.init)
                let startSec = argValue("--start", in: rest).flatMap(Double.init)
                let endSec = argValue("--end", in: rest).flatMap(Double.init)
                let result = try await VideoToolboxEngine.transcode(
                    inputPath: input,
                    outputPath: output,
                    codec: codec,
                    bitrateKbps: bitrate,
                    targetWidth: width,
                    targetHeight: height,
                    startSeconds: startSec,
                    endSeconds: endSec,
                    onProgress: { pct in
                        emitJSON(ProgressEvent(event: "progress", progress: pct))
                    }
                )
                emitJSON(result)

            case "tile-plan":
                guard let wStr = argValue("--width", in: rest), let w = Int(wStr),
                      let hStr = argValue("--height", in: rest), let h = Int(hStr) else {
                    emitError("tile-plan için --width ve --height zorunludur.")
                }
                let scale = argValue("--scale", in: rest).flatMap(Int.init) ?? 2
                let mode = argValue("--mode", in: rest) ?? "dynamic"
                emitJSON(TilePlanner.plan(width: w, height: h, scale: scale, mode: mode))

            case "ssim":
                guard let frameA = argValue("--frame-a", in: rest),
                      let frameB = argValue("--frame-b", in: rest) else {
                    emitError("ssim için --frame-a ve --frame-b zorunludur.")
                }
                let threshold = argValue("--threshold", in: rest).flatMap(Double.init) ?? 0.70
                let res = try MetalPreviewEngine.computeSSIM(frameAPath: frameA, frameBPath: frameB, threshold: threshold)
                emitJSON(res)

            case "coreml-run":
                guard let model = argValue("--model", in: rest),
                      let input = argValue("--input", in: rest),
                      let output = argValue("--output", in: rest) else {
                    emitError("coreml-run için --model, --input ve --output zorunludur.")
                }
                let compute = argValue("--compute", in: rest) ?? "all"
                let res = try CoreMLEngine.runImageModel(
                    modelPath: model,
                    inputPath: input,
                    outputPath: output,
                    computeUnitsOption: compute
                )
                emitJSON(res)

            case "coreml-video-sr":
                guard let model = argValue("--model", in: rest),
                      let input = argValue("--input", in: rest),
                      let output = argValue("--output", in: rest) else {
                    emitError("coreml-video-sr için --model, --input ve --output zorunludur.")
                }
                let compute = argValue("--compute", in: rest) ?? "all"
                let startSec = argValue("--start", in: rest).flatMap(Double.init)
                let endSec = argValue("--end", in: rest).flatMap(Double.init)
                let res = try await CoreMLEngine.runVideoModel(
                    modelPath: model,
                    inputPath: input,
                    outputPath: output,
                    computeUnitsOption: compute,
                    startSeconds: startSec,
                    endSeconds: endSec,
                    onProgress: { pct in
                        emitJSON(ProgressEvent(event: "progress", progress: pct))
                    }
                )
                emitJSON(res)

            case "render-text-png":
                guard let text = argValue("--text", in: rest),
                      let output = argValue("--output", in: rest) else {
                    emitError("render-text-png için --text ve --output zorunludur.")
                }
                let fontSize = argValue("--font-size", in: rest).flatMap(Double.init) ?? 36.0
                let opacity = argValue("--opacity", in: rest).flatMap(Double.init) ?? 0.85
                let res = try MetalPreviewEngine.renderTextPNG(
                    text: text,
                    fontSize: fontSize,
                    opacity: opacity,
                    outputPath: output
                )
                emitJSON(res)

            case "metal-enhance":
                guard let input = argValue("--input", in: rest),
                      let output = argValue("--output", in: rest) else {
                    emitError("metal-enhance için --input ve --output zorunludur.")
                }
                let scale = argValue("--scale", in: rest).flatMap(Int.init) ?? 2
                let sharpness = argValue("--sharpness", in: rest).flatMap(Double.init) ?? 0.45
                let denoise = argValue("--denoise", in: rest).flatMap(Double.init) ?? 0.30
                let res = try MetalPreviewEngine.enhanceImage(
                    inputPath: input,
                    outputPath: output,
                    scale: scale,
                    sharpness: sharpness,
                    denoise: denoise
                )
                emitJSON(res)

            case "list-capture-sources":
                let report = await ScreenRecorderEngine.listSources()
                emitJSON(report)

            case "record-screen":
                guard let output = argValue("--output", in: rest) else {
                    emitError("record-screen için --output zorunludur.")
                }
                let mode = argValue("--mode", in: rest) ?? "screen"
                let displayID = argValue("--display-id", in: rest).flatMap(UInt32.init)
                let fps = argValue("--fps", in: rest).flatMap(Int.init) ?? 60
                let codec = argValue("--codec", in: rest) ?? "hevc"
                let sysAudio = (argValue("--system-audio", in: rest) ?? "true") == "true"
                let mic = (argValue("--mic", in: rest) ?? "false") == "true"
                let dur = argValue("--duration", in: rest).flatMap(Double.init)
                let cameraID = argValue("--camera-id", in: rest)
                let res: ScreenRecordResult
                if mode == "audio_only" {
                    res = try await ScreenRecorderEngine.recordAudioOnly(
                        outputPath: output,
                        systemAudio: sysAudio,
                        microphone: mic,
                        durationSeconds: dur
                    )
                } else {
                    res = try await ScreenRecorderEngine.recordScreen(
                        outputPath: output,
                        displayID: displayID,
                        fps: fps,
                        codec: codec,
                        systemAudio: sysAudio,
                        microphone: mic,
                        durationSeconds: dur,
                        cameraID: cameraID
                    )
                }
                emitJSON(res)

            case "sha256":
                guard let path = rest.first else {
                    emitError("sha256 için dosya yolu gerekli.")
                }
                let res = try MetadataEngine.sha256(path: path)
                emitJSON(res)

            case "itunes-search":
                guard let query = argValue("--query", in: rest) else {
                    emitError("itunes-search için --query zorunludur.")
                }
                let entity = argValue("--entity", in: rest) ?? "movie"
                let country = argValue("--country", in: rest) ?? "TR"
                let res = try await MetadataEngine.searchITunes(query: query, entity: entity, country: country)
                emitJSON(res)

            default:
                emitError("Bilinmeyen alt komut: \(subcommand)")
            }
        } catch {
            emitError("İşlem hatası (\(subcommand)): \(error.localizedDescription)")
        }
    }
}
