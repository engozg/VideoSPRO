import AVFoundation
import Foundation
import VideoToolbox

struct NativeMediaProbe: Codable {
    let path: String
    let durationSeconds: Double
    let width: Int?
    let height: Int?
    let nominalFrameRate: Float?
    let videoCodec: String?
    let hasAudio: Bool
    let audioSampleRate: Double?
    let fileSizeBytes: Int64
}

struct NativeTranscodeResult: Codable {
    let input: String
    let output: String
    let codec: String
    let width: Int
    let height: Int
    let durationSeconds: Double
    let elapsedMs: Double
}

enum VideoToolboxEngine {
    static func probeMedia(path: String) async throws -> NativeMediaProbe {
        let url = URL(fileURLWithPath: path)
        guard FileManager.default.fileExists(atPath: url.path) else {
            throw NSError(domain: "VideoSPRO.Media", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "Medya dosyası bulunamadı: \(path)"
            ])
        }

        let attrs = try FileManager.default.attributesOfItem(atPath: url.path)
        let fileSize = (attrs[.size] as? NSNumber)?.int64Value ?? 0

        let asset = AVURLAsset(url: url)
        let duration = try await asset.load(.duration)
        let durationSeconds = CMTimeGetSeconds(duration)

        let videoTracks = try await asset.loadTracks(withMediaType: .video)
        let audioTracks = try await asset.loadTracks(withMediaType: .audio)

        var width: Int?
        var height: Int?
        var fps: Float?
        var videoCodec: String?

        if let vTrack = videoTracks.first {
            let naturalSize = try await vTrack.load(.naturalSize)
            let transform = try await vTrack.load(.preferredTransform)
            let transformed = naturalSize.applying(transform)
            width = Int(abs(transformed.width).rounded())
            height = Int(abs(transformed.height).rounded())
            fps = try await vTrack.load(.nominalFrameRate)
            let formatDescriptions = try await vTrack.load(.formatDescriptions)
            if let desc = formatDescriptions.first {
                let subType = CMFormatDescriptionGetMediaSubType(desc)
                videoCodec = fourCCString(subType)
            }
        }

        var audioSampleRate: Double?
        if let aTrack = audioTracks.first {
            let descriptions = try await aTrack.load(.formatDescriptions)
            if let desc = descriptions.first,
               let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(desc) {
                audioSampleRate = asbd.pointee.mSampleRate
            }
        }

        return NativeMediaProbe(
            path: url.path,
            durationSeconds: durationSeconds.isFinite ? durationSeconds : 0,
            width: width,
            height: height,
            nominalFrameRate: fps,
            videoCodec: videoCodec,
            hasAudio: !audioTracks.isEmpty,
            audioSampleRate: audioSampleRate,
            fileSizeBytes: fileSize
        )
    }

    static func transcode(
        inputPath: String,
        outputPath: String,
        codec: String,
        bitrateKbps: Int?,
        targetWidth: Int?,
        targetHeight: Int?,
        startSeconds: Double?,
        endSeconds: Double?,
        onProgress: @escaping @Sendable (Double) -> Void
    ) async throws -> NativeTranscodeResult {
        let startTime = Date()
        let inURL = URL(fileURLWithPath: inputPath)
        let outURL = URL(fileURLWithPath: outputPath)
        guard FileManager.default.fileExists(atPath: inURL.path) else {
            throw NSError(domain: "VideoSPRO.Transcode", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "Girdi dosyası bulunamadı: \(inputPath)"
            ])
        }
        if FileManager.default.fileExists(atPath: outURL.path) {
            try FileManager.default.removeItem(at: outURL)
        }

        let asset = AVURLAsset(url: inURL)
        let totalDuration = try await asset.load(.duration)
        let totalSec = max(0.01, CMTimeGetSeconds(totalDuration))

        let videoTracks = try await asset.loadTracks(withMediaType: .video)
        guard let videoTrack = videoTracks.first else {
            throw NSError(domain: "VideoSPRO.Transcode", code: 2, userInfo: [
                NSLocalizedDescriptionKey: "Video izi (track) bulunamadı."
            ])
        }
        let audioTracks = try await asset.loadTracks(withMediaType: .audio)

        let naturalSize = try await videoTrack.load(.naturalSize)
        let srcW = Int(abs(naturalSize.width).rounded())
        let srcH = Int(abs(naturalSize.height).rounded())
        let outW = max(16, (targetWidth ?? srcW) & ~1)
        let outH = max(16, (targetHeight ?? srcH) & ~1)

        let reader = try AVAssetReader(asset: asset)
        let rangeStart = CMTime(seconds: max(0, startSeconds ?? 0), preferredTimescale: 600)
        let rangeEndSec = endSeconds ?? totalSec
        let rangeDur = max(0.05, rangeEndSec - CMTimeGetSeconds(rangeStart))
        reader.timeRange = CMTimeRange(
            start: rangeStart,
            duration: CMTime(seconds: rangeDur, preferredTimescale: 600)
        )

        let videoReaderSettings: [String: Any] = [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
        ]
        let videoOutput = AVAssetReaderTrackOutput(track: videoTrack, outputSettings: videoReaderSettings)
        videoOutput.alwaysCopiesSampleData = false
        guard reader.canAdd(videoOutput) else {
            throw NSError(domain: "VideoSPRO.Transcode", code: 3, userInfo: [
                NSLocalizedDescriptionKey: "Video okuyucu çıkışı eklenemedi."
            ])
        }
        reader.add(videoOutput)

        var audioOutput: AVAssetReaderAudioMixOutput?
        if !audioTracks.isEmpty {
            let aOut = AVAssetReaderAudioMixOutput(audioTracks: audioTracks, audioSettings: [
                AVFormatIDKey: kAudioFormatLinearPCM,
                AVSampleRateKey: 48000,
                AVNumberOfChannelsKey: 2,
                AVLinearPCMBitDepthKey: 16,
                AVLinearPCMIsFloatKey: false,
                AVLinearPCMIsBigEndianKey: false,
                AVLinearPCMIsNonInterleaved: false
            ])
            if reader.canAdd(aOut) {
                reader.add(aOut)
                audioOutput = aOut
            }
        }

        let fileType: AVFileType = outURL.pathExtension.lowercased() == "mov" ? .mov : .mp4
        let writer = try AVAssetWriter(outputURL: outURL, fileType: fileType)

        let avCodec: AVVideoCodecType
        switch codec.lowercased() {
        case "h264", "h.264":
            avCodec = .h264
        case "prores", "prores422":
            avCodec = .proRes422
        default:
            avCodec = .hevc
        }

        var videoSettings: [String: Any] = [
            AVVideoCodecKey: avCodec,
            AVVideoWidthKey: outW,
            AVVideoHeightKey: outH
        ]
        if avCodec != .proRes422 {
            let bps = (bitrateKbps ?? (avCodec == .hevc ? 8000 : 12000)) * 1000
            videoSettings[AVVideoCompressionPropertiesKey] = [
                AVVideoAverageBitRateKey: bps
            ]
        }

        let videoInput = AVAssetWriterInput(mediaType: .video, outputSettings: videoSettings)
        videoInput.expectsMediaDataInRealTime = false
        guard writer.canAdd(videoInput) else {
            throw NSError(domain: "VideoSPRO.Transcode", code: 4, userInfo: [
                NSLocalizedDescriptionKey: "VideoToolbox yazıcı girişi eklenemedi."
            ])
        }
        writer.add(videoInput)

        var audioInput: AVAssetWriterInput?
        if audioOutput != nil && avCodec != .proRes422 {
            let aIn = AVAssetWriterInput(mediaType: .audio, outputSettings: [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: 48000,
                AVNumberOfChannelsKey: 2,
                AVEncoderBitRateKey: 192000
            ])
            aIn.expectsMediaDataInRealTime = false
            if writer.canAdd(aIn) {
                writer.add(aIn)
                audioInput = aIn
            }
        }

        guard reader.startReading() else {
            throw NSError(domain: "VideoSPRO.Transcode", code: 5, userInfo: [
                NSLocalizedDescriptionKey: "Okuma başlatılamadı: \(reader.error?.localizedDescription ?? "bilinmeyen hata")"
            ])
        }
        guard writer.startWriting() else {
            throw NSError(domain: "VideoSPRO.Transcode", code: 6, userInfo: [
                NSLocalizedDescriptionKey: "Yazma başlatılamadı: \(writer.error?.localizedDescription ?? "bilinmeyen hata")"
            ])
        }
        writer.startSession(atSourceTime: rangeStart)

        let group = DispatchGroup()
        let videoQueue = DispatchQueue(label: "com.videospro.vt.video")
        group.enter()
        videoInput.requestMediaDataWhenReady(on: videoQueue) {
            while videoInput.isReadyForMoreMediaData {
                if let sample = videoOutput.copyNextSampleBuffer() {
                    let pts = CMSampleBufferGetPresentationTimeStamp(sample)
                    let rel = CMTimeGetSeconds(pts) - CMTimeGetSeconds(rangeStart)
                    let pct = min(99.5, max(0.0, (rel / rangeDur) * 100.0))
                    onProgress(pct)
                    videoInput.append(sample)
                } else {
                    videoInput.markAsFinished()
                    group.leave()
                    break
                }
            }
        }

        if let aOut = audioOutput, let aIn = audioInput {
            let audioQueue = DispatchQueue(label: "com.videospro.vt.audio")
            group.enter()
            aIn.requestMediaDataWhenReady(on: audioQueue) {
                while aIn.isReadyForMoreMediaData {
                    if let sample = aOut.copyNextSampleBuffer() {
                        aIn.append(sample)
                    } else {
                        aIn.markAsFinished()
                        group.leave()
                        break
                    }
                }
            }
        }

        await withCheckedContinuation { continuation in
            group.notify(queue: DispatchQueue.global()) {
                continuation.resume()
            }
        }

        await writer.finishWriting()
        if writer.status == .failed {
            throw NSError(domain: "VideoSPRO.Transcode", code: 7, userInfo: [
                NSLocalizedDescriptionKey: "VideoToolbox kodlama hatası: \(writer.error?.localizedDescription ?? "bilinmeyen hata")"
            ])
        }

        onProgress(100.0)
        let elapsedMs = Date().timeIntervalSince(startTime) * 1000.0
        return NativeTranscodeResult(
            input: inURL.path,
            output: outURL.path,
            codec: codec,
            width: outW,
            height: outH,
            durationSeconds: rangeDur,
            elapsedMs: elapsedMs
        )
    }

    private static func fourCCString(_ code: FourCharCode) -> String {
        let bytes: [CChar] = [
            CChar(truncatingIfNeeded: (code >> 24) & 0xff),
            CChar(truncatingIfNeeded: (code >> 16) & 0xff),
            CChar(truncatingIfNeeded: (code >> 8) & 0xff),
            CChar(truncatingIfNeeded: code & 0xff),
            0
        ]
        return String(cString: bytes).trimmingCharacters(in: .whitespaces)
    }
}
