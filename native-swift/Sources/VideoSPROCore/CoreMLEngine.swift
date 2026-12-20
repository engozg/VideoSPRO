import AVFoundation
import CoreGraphics
import CoreML
import CoreVideo
import Foundation
import ImageIO
import UniformTypeIdentifiers

struct TileRect: Codable {
    let x: Int
    let y: Int
    let width: Int
    let height: Int
}

struct TilePlanResult: Codable {
    let inputWidth: Int
    let inputHeight: Int
    let scale: Int
    let mode: String
    let alignmentMultiple: Int
    let alignedWidth: Int
    let alignedHeight: Int
    let tileWidth: Int
    let tileHeight: Int
    let overlap: Int
    let tiles: [TileRect]
}

struct CoreMLRunResult: Codable {
    let modelPath: String
    let inputPath: String
    let outputPath: String
    let computeUnits: String
    let inputWidth: Int
    let inputHeight: Int
    let outputWidth: Int
    let outputHeight: Int
    let elapsedMs: Double
}

struct CoreMLVideoResult: Codable {
    let modelPath: String
    let inputPath: String
    let outputPath: String
    let computeUnits: String
    let framesProcessed: Int
    let outputWidth: Int
    let outputHeight: Int
    let elapsedMs: Double
}

enum TilePlanner {
    /// Clean-room alignment & tiling planner:
    /// - scale 4 -> 8px multiple
    /// - scale 2 -> 16px multiple
    /// - scale 1 -> 32px multiple
    static func plan(width: Int, height: Int, scale: Int, mode: String) -> TilePlanResult {
        let safeW = max(16, width)
        let safeH = max(16, height)
        let alignment: Int
        switch scale {
        case 4: alignment = 8
        case 2: alignment = 16
        default: alignment = 32
        }

        let alignedW = ((safeW + alignment - 1) / alignment) * alignment
        let alignedH = ((safeH + alignment - 1) / alignment) * alignment

        let maxTile = mode.lowercased() == "static" ? 960 : 1280
        let tileW = min(alignedW, maxTile)
        let tileH = min(alignedH, maxTile)
        let overlap = (alignedW > tileW || alignedH > tileH) ? 32 : 0

        var tiles: [TileRect] = []
        let stepX = max(1, tileW - overlap)
        let stepY = max(1, tileH - overlap)

        var y = 0
        while y < alignedH {
            let curH = min(tileH, alignedH - y)
            let startY = max(0, min(y, alignedH - tileH))
            var x = 0
            while x < alignedW {
                let curW = min(tileW, alignedW - x)
                let startX = max(0, min(x, alignedW - tileW))
                tiles.append(TileRect(x: startX, y: startY, width: max(curW, min(tileW, alignedW)), height: max(curH, min(tileH, alignedH))))
                if x + tileW >= alignedW { break }
                x += stepX
            }
            if y + tileH >= alignedH { break }
            y += stepY
        }

        return TilePlanResult(
            inputWidth: safeW,
            inputHeight: safeH,
            scale: scale,
            mode: mode,
            alignmentMultiple: alignment,
            alignedWidth: alignedW,
            alignedHeight: alignedH,
            tileWidth: tileW,
            tileHeight: tileH,
            overlap: overlap,
            tiles: tiles
        )
    }
}

enum CoreMLEngine {
    static func runImageModel(
        modelPath: String,
        inputPath: String,
        outputPath: String,
        computeUnitsOption: String
    ) throws -> CoreMLRunResult {
        let start = Date()
        let rawModelURL = URL(fileURLWithPath: modelPath)
        guard FileManager.default.fileExists(atPath: rawModelURL.path) else {
            throw NSError(domain: "VideoSPRO.CoreML", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "CoreML model dosyası bulunamadı: \(modelPath)"
            ])
        }

        let compiledURL: URL
        if rawModelURL.pathExtension.lowercased() == "mlmodelc" {
            compiledURL = rawModelURL
        } else {
            compiledURL = try MLModel.compileModel(at: rawModelURL)
        }

        let config = MLModelConfiguration()
        let normalizedCompute: String
        switch computeUnitsOption.lowercased() {
        case "cpuandgpu", "cpu_and_gpu":
            config.computeUnits = .cpuAndGPU
            normalizedCompute = "cpuAndGPU"
        case "cpuonly", "cpu_only":
            config.computeUnits = .cpuOnly
            normalizedCompute = "cpuOnly"
        default:
            // Default to .all so Apple Neural Engine + Metal GPU work together
            config.computeUnits = .all
            normalizedCompute = "all"
        }

        let model = try MLModel(contentsOf: compiledURL, configuration: config)
        guard let inputDesc = model.modelDescription.inputDescriptionsByName.values.first else {
            throw NSError(domain: "VideoSPRO.CoreML", code: 2, userInfo: [
                NSLocalizedDescriptionKey: "CoreML model giriş tanımı bulunamadı."
            ])
        }

        let inputImage = try loadCGImage(path: inputPath)
        let inputName = inputDesc.name

        let featureValue: MLFeatureValue
        if inputDesc.type == .image, let constraint = inputDesc.imageConstraint {
            let pb = try cgImageToPixelBuffer(
                image: inputImage,
                width: constraint.pixelsWide,
                height: constraint.pixelsHigh
            )
            featureValue = MLFeatureValue(pixelBuffer: pb)
        } else {
            let pb = try cgImageToPixelBuffer(
                image: inputImage,
                width: inputImage.width,
                height: inputImage.height
            )
            featureValue = MLFeatureValue(pixelBuffer: pb)
        }

        let provider = try MLDictionaryFeatureProvider(dictionary: [inputName: featureValue])
        let outputProvider = try model.prediction(from: provider)
        guard let outName = model.modelDescription.outputDescriptionsByName.keys.first,
              let outFeature = outputProvider.featureValue(for: outName),
              let outPB = outFeature.imageBufferValue else {
            throw NSError(domain: "VideoSPRO.CoreML", code: 3, userInfo: [
                NSLocalizedDescriptionKey: "CoreML çıktısı görüntü arabelleği üretmedi."
            ])
        }

        let outW = CVPixelBufferGetWidth(outPB)
        let outH = CVPixelBufferGetHeight(outPB)
        try savePixelBufferAsPNG(pixelBuffer: outPB, path: outputPath)

        return CoreMLRunResult(
            modelPath: rawModelURL.path,
            inputPath: inputPath,
            outputPath: outputPath,
            computeUnits: normalizedCompute,
            inputWidth: inputImage.width,
            inputHeight: inputImage.height,
            outputWidth: outW,
            outputHeight: outH,
            elapsedMs: Date().timeIntervalSince(start) * 1000.0
        )
    }

    static func runVideoModel(
        modelPath: String,
        inputPath: String,
        outputPath: String,
        computeUnitsOption: String,
        startSeconds: Double?,
        endSeconds: Double?,
        onProgress: (Double) -> Void
    ) async throws -> CoreMLVideoResult {
        let start = Date()
        let rawModelURL = URL(fileURLWithPath: modelPath)
        guard FileManager.default.fileExists(atPath: rawModelURL.path) else {
            throw NSError(domain: "VideoSPRO.CoreML", code: 10, userInfo: [
                NSLocalizedDescriptionKey: "CoreML model dosyası bulunamadı: \(modelPath)"
            ])
        }

        let compiledURL: URL
        if rawModelURL.pathExtension.lowercased() == "mlmodelc" {
            compiledURL = rawModelURL
        } else {
            compiledURL = try await MLModel.compileModel(at: rawModelURL)
        }

        let config = MLModelConfiguration()
        let normalizedCompute: String
        switch computeUnitsOption.lowercased() {
        case "cpuandgpu", "cpu_and_gpu":
            config.computeUnits = .cpuAndGPU
            normalizedCompute = "cpuAndGPU"
        case "cpuonly", "cpu_only":
            config.computeUnits = .cpuOnly
            normalizedCompute = "cpuOnly"
        default:
            config.computeUnits = .all
            normalizedCompute = "all"
        }

        let model = try MLModel(contentsOf: compiledURL, configuration: config)
        guard let inputDesc = model.modelDescription.inputDescriptionsByName.values.first,
              let outName = model.modelDescription.outputDescriptionsByName.keys.first else {
            throw NSError(domain: "VideoSPRO.CoreML", code: 11, userInfo: [
                NSLocalizedDescriptionKey: "CoreML model giriş/çıkış tanımı okunamadı."
            ])
        }

        let inURL = URL(fileURLWithPath: inputPath)
        let asset = AVURLAsset(url: inURL)
        guard let videoTrack = try await asset.loadTracks(withMediaType: .video).first else {
            throw NSError(domain: "VideoSPRO.CoreML", code: 12, userInfo: [
                NSLocalizedDescriptionKey: "Videoda görüntü akışı bulunamadı."
            ])
        }

        let fullDuration = try await asset.load(.duration)
        let fullSec = CMTimeGetSeconds(fullDuration)
        let trimStart = max(0.0, startSeconds ?? 0.0)
        let trimEnd = endSeconds.map { min(fullSec, max(trimStart + 0.1, $0)) } ?? fullSec
        let rangeDuration = max(0.1, trimEnd - trimStart)

        let reader = try AVAssetReader(asset: asset)
        reader.timeRange = CMTimeRange(
            start: CMTime(seconds: trimStart, preferredTimescale: 600),
            end: CMTime(seconds: trimEnd, preferredTimescale: 600)
        )
        let outputSettings: [String: Any] = [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
        ]
        let readerOutput = AVAssetReaderTrackOutput(track: videoTrack, outputSettings: outputSettings)
        readerOutput.alwaysCopiesSampleData = false
        guard reader.canAdd(readerOutput) else {
            throw NSError(domain: "VideoSPRO.CoreML", code: 13, userInfo: [
                NSLocalizedDescriptionKey: "AVAssetReader çıktı akışı eklenemedi."
            ])
        }
        reader.add(readerOutput)
        guard reader.startReading() else {
            throw NSError(domain: "VideoSPRO.CoreML", code: 14, userInfo: [
                NSLocalizedDescriptionKey: "Video okuma başlatılamadı: \(reader.error?.localizedDescription ?? "bilinmeyen hata")"
            ])
        }

        let outURL = URL(fileURLWithPath: outputPath)
        try FileManager.default.createDirectory(at: outURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        if FileManager.default.fileExists(atPath: outURL.path) {
            try FileManager.default.removeItem(at: outURL)
        }

        let fileType: AVFileType = outURL.pathExtension.lowercased() == "mov" ? .mov : .mp4
        var writer: AVAssetWriter?
        var writerInput: AVAssetWriterInput?
        var adaptor: AVAssetWriterInputPixelBufferAdaptor?
        var outWidth = 0
        var outHeight = 0
        var frames = 0
        let inputName = inputDesc.name

        while let sample = readerOutput.copyNextSampleBuffer() {
            guard let inPB = CMSampleBufferGetImageBuffer(sample) else { continue }
            let pts = CMSampleBufferGetPresentationTimeStamp(sample)

            let featureValue: MLFeatureValue
            if inputDesc.type == .image, let constraint = inputDesc.imageConstraint {
                let targetW = constraint.pixelsWide
                let targetH = constraint.pixelsHigh
                if CVPixelBufferGetWidth(inPB) == targetW && CVPixelBufferGetHeight(inPB) == targetH {
                    featureValue = MLFeatureValue(pixelBuffer: inPB)
                } else {
                    let resized = try resizePixelBuffer(inPB, width: targetW, height: targetH)
                    featureValue = MLFeatureValue(pixelBuffer: resized)
                }
            } else {
                featureValue = MLFeatureValue(pixelBuffer: inPB)
            }

            let provider = try MLDictionaryFeatureProvider(dictionary: [inputName: featureValue])
            let outputProvider = try await model.prediction(from: provider)
            guard let outFeature = outputProvider.featureValue(for: outName),
                  let outPB = outFeature.imageBufferValue else {
                throw NSError(domain: "VideoSPRO.CoreML", code: 15, userInfo: [
                    NSLocalizedDescriptionKey: "CoreML video karesi görüntü arabelleği üretmedi."
                ])
            }

            if writer == nil {
                outWidth = CVPixelBufferGetWidth(outPB)
                outHeight = CVPixelBufferGetHeight(outPB)
                let newWriter = try AVAssetWriter(outputURL: outURL, fileType: fileType)
                let newInput = AVAssetWriterInput(mediaType: .video, outputSettings: [
                    AVVideoCodecKey: AVVideoCodecType.hevc,
                    AVVideoWidthKey: outWidth,
                    AVVideoHeightKey: outHeight,
                    AVVideoCompressionPropertiesKey: [
                        AVVideoAverageBitRateKey: 16_000_000
                    ]
                ])
                newInput.expectsMediaDataInRealTime = false
                let newAdaptor = AVAssetWriterInputPixelBufferAdaptor(
                    assetWriterInput: newInput,
                    sourcePixelBufferAttributes: [
                        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
                        kCVPixelBufferWidthKey as String: outWidth,
                        kCVPixelBufferHeightKey as String: outHeight
                    ]
                )
                guard newWriter.canAdd(newInput) else {
                    throw NSError(domain: "VideoSPRO.CoreML", code: 16, userInfo: [
                        NSLocalizedDescriptionKey: "AVAssetWriter video girişi eklenemedi."
                    ])
                }
                newWriter.add(newInput)
                newWriter.startWriting()
                newWriter.startSession(atSourceTime: pts)
                writer = newWriter
                writerInput = newInput
                adaptor = newAdaptor
            }

            if let wIn = writerInput, let ad = adaptor {
                while !wIn.isReadyForMoreMediaData {
                    try await Task.sleep(nanoseconds: 2_000_000)
                }
                ad.append(outPB, withPresentationTime: pts)
            }

            frames += 1
            if frames % 5 == 0 {
                let elapsedSec = max(0.0, CMTimeGetSeconds(pts) - trimStart)
                let pct = min(99.0, (elapsedSec / rangeDuration) * 100.0)
                onProgress(pct)
            }
        }

        guard let activeWriter = writer, let activeInput = writerInput else {
            throw NSError(domain: "VideoSPRO.CoreML", code: 17, userInfo: [
                NSLocalizedDescriptionKey: "Videodan hiçbir kare işlenemedi."
            ])
        }

        activeInput.markAsFinished()
        await activeWriter.finishWriting()
        onProgress(100.0)

        return CoreMLVideoResult(
            modelPath: rawModelURL.path,
            inputPath: inputPath,
            outputPath: outputPath,
            computeUnits: normalizedCompute,
            framesProcessed: frames,
            outputWidth: outWidth,
            outputHeight: outHeight,
            elapsedMs: Date().timeIntervalSince(start) * 1000.0
        )
    }

    private static func resizePixelBuffer(_ source: CVPixelBuffer, width: Int, height: Int) throws -> CVPixelBuffer {
        CVPixelBufferLockBaseAddress(source, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(source, .readOnly) }
        let srcW = CVPixelBufferGetWidth(source)
        let srcH = CVPixelBufferGetHeight(source)
        guard let srcCtx = CGContext(
            data: CVPixelBufferGetBaseAddress(source),
            width: srcW,
            height: srcH,
            bitsPerComponent: 8,
            bytesPerRow: CVPixelBufferGetBytesPerRow(source),
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
        ), let cgImg = srcCtx.makeImage() else {
            throw NSError(domain: "VideoSPRO.CoreML", code: 18, userInfo: [
                NSLocalizedDescriptionKey: "Video karesi yeniden boyutlandırılamadı."
            ])
        }
        return try cgImageToPixelBuffer(image: cgImg, width: width, height: height)
    }

    private static func loadCGImage(path: String) throws -> CGImage {
        let url = URL(fileURLWithPath: path)
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
              let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
            throw NSError(domain: "VideoSPRO.CoreML", code: 4, userInfo: [
                NSLocalizedDescriptionKey: "Görüntü okunamadı: \(path)"
            ])
        }
        return img
    }

    private static func cgImageToPixelBuffer(image: CGImage, width: Int, height: Int) throws -> CVPixelBuffer {
        var pb: CVPixelBuffer?
        let attrs: [String: Any] = [
            kCVPixelBufferCGImageCompatibilityKey as String: true,
            kCVPixelBufferCGBitmapContextCompatibilityKey as String: true,
            kCVPixelBufferMetalCompatibilityKey as String: true
        ]
        let status = CVPixelBufferCreate(
            kCFAllocatorDefault,
            width,
            height,
            kCVPixelFormatType_32BGRA,
            attrs as CFDictionary,
            &pb
        )
        guard status == kCVReturnSuccess, let pixelBuffer = pb else {
            throw NSError(domain: "VideoSPRO.CoreML", code: 5, userInfo: [
                NSLocalizedDescriptionKey: "CVPixelBuffer oluşturulamadı."
            ])
        }
        CVPixelBufferLockBaseAddress(pixelBuffer, [])
        defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, []) }
        guard let ctx = CGContext(
            data: CVPixelBufferGetBaseAddress(pixelBuffer),
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: CVPixelBufferGetBytesPerRow(pixelBuffer),
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
        ) else {
            throw NSError(domain: "VideoSPRO.CoreML", code: 6, userInfo: [
                NSLocalizedDescriptionKey: "CGContext oluşturulamadı."
            ])
        }
        ctx.interpolationQuality = .high
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        return pixelBuffer
    }

    private static func savePixelBufferAsPNG(pixelBuffer: CVPixelBuffer, path: String) throws {
        CVPixelBufferLockBaseAddress(pixelBuffer, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, .readOnly) }
        let width = CVPixelBufferGetWidth(pixelBuffer)
        let height = CVPixelBufferGetHeight(pixelBuffer)
        guard let ctx = CGContext(
            data: CVPixelBufferGetBaseAddress(pixelBuffer),
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: CVPixelBufferGetBytesPerRow(pixelBuffer),
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
        ), let outImg = ctx.makeImage() else {
            throw NSError(domain: "VideoSPRO.CoreML", code: 7, userInfo: [
                NSLocalizedDescriptionKey: "Çıktı görüntüsü oluşturulamadı."
            ])
        }
        let outURL = URL(fileURLWithPath: path)
        guard let dest = CGImageDestinationCreateWithURL(outURL as CFURL, UTType.png.identifier as CFString, 1, nil) else {
            throw NSError(domain: "VideoSPRO.CoreML", code: 8, userInfo: [
                NSLocalizedDescriptionKey: "PNG hedefi açılamadı: \(path)"
            ])
        }
        CGImageDestinationAddImage(dest, outImg, nil)
        guard CGImageDestinationFinalize(dest) else {
            throw NSError(domain: "VideoSPRO.CoreML", code: 9, userInfo: [
                NSLocalizedDescriptionKey: "PNG dosyası yazılamadı."
            ])
        }
    }
}
