import AVFoundation
import CoreImage
import CoreMedia
import Foundation
import ScreenCaptureKit

struct CaptureDisplayInfo: Codable {
    let displayID: UInt32
    let width: Int
    let height: Int
    let frameRateHint: Int
}

struct CaptureWindowInfo: Codable {
    let windowID: UInt32
    let title: String
    let ownerName: String
    let width: Int
    let height: Int
}

struct CaptureCameraInfo: Codable {
    let uniqueID: String
    let localizedName: String
}

struct CaptureSourcesReport: Codable {
    let permissionGranted: Bool
    let errorMessage: String?
    let displays: [CaptureDisplayInfo]
    let windows: [CaptureWindowInfo]
    let cameras: [CaptureCameraInfo]
}

final class WebcamCaptureBuffer: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
    private let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "com.videospro.recorder.camera")
    private let lock = NSLock()
    private var latestBuffer: CVPixelBuffer?

    init?(cameraID: String) {
        super.init()
        let device: AVCaptureDevice?
        if cameraID == "default" {
            device = AVCaptureDevice.default(for: .video)
        } else {
            let discovery = AVCaptureDevice.DiscoverySession(
                deviceTypes: [.builtInWideAngleCamera, .external],
                mediaType: .video,
                position: .unspecified
            )
            device = discovery.devices.first(where: { $0.uniqueID == cameraID })
                ?? AVCaptureDevice.default(for: .video)
        }
        guard let cam = device,
              let input = try? AVCaptureDeviceInput(device: cam) else {
            return nil
        }

        session.beginConfiguration()
        if session.canSetSessionPreset(.medium) {
            session.sessionPreset = .medium
        }
        guard session.canAddInput(input) else {
            session.commitConfiguration()
            return nil
        }
        session.addInput(input)

        let output = AVCaptureVideoDataOutput()
        output.videoSettings = [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
        ]
        output.alwaysDiscardsLateVideoFrames = true
        output.setSampleBufferDelegate(self, queue: queue)
        guard session.canAddOutput(output) else {
            session.commitConfiguration()
            return nil
        }
        session.addOutput(output)
        session.commitConfiguration()
    }

    func start() {
        queue.async { [weak self] in
            self?.session.startRunning()
        }
    }

    func stop() {
        queue.async { [weak self] in
            self?.session.stopRunning()
        }
    }

    func snapshot() -> CVPixelBuffer? {
        lock.lock()
        defer { lock.unlock() }
        return latestBuffer
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard let pb = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        lock.lock()
        latestBuffer = pb
        lock.unlock()
    }
}

struct ScreenRecordResult: Codable {
    let outputPath: String
    let displayID: UInt32
    let fps: Int
    let systemAudio: Bool
    let microphone: Bool
    let durationSeconds: Double
}

final class StreamOutputHandler: NSObject, SCStreamOutput, SCStreamDelegate {
    private let videoInput: AVAssetWriterInput?
    private let pixelAdaptor: AVAssetWriterInputPixelBufferAdaptor?
    private let audioInput: AVAssetWriterInput?
    private let micInput: AVAssetWriterInput?
    private let writer: AVAssetWriter
    private let webcam: WebcamCaptureBuffer?
    private let ciContext: CIContext?
    private let audioOnly: Bool
    private let queue = DispatchQueue(label: "com.videospro.recorder.sample")
    private var sessionStarted = false
    private(set) var firstSampleTime: CMTime = .invalid
    private(set) var lastSampleTime: CMTime = .invalid

    init(
        writer: AVAssetWriter,
        videoInput: AVAssetWriterInput?,
        pixelAdaptor: AVAssetWriterInputPixelBufferAdaptor? = nil,
        audioInput: AVAssetWriterInput?,
        micInput: AVAssetWriterInput?,
        webcam: WebcamCaptureBuffer? = nil,
        audioOnly: Bool = false
    ) {
        self.writer = writer
        self.videoInput = videoInput
        self.pixelAdaptor = pixelAdaptor
        self.audioInput = audioInput
        self.micInput = micInput
        self.webcam = webcam
        self.audioOnly = audioOnly
        self.ciContext = (webcam != nil) ? CIContext() : nil
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard sampleBuffer.isValid else { return }
        queue.async { [weak self] in
            guard let self else { return }
            let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
            if !self.sessionStarted {
                let isMicTrigger: Bool
                if #available(macOS 15.0, *) {
                    isMicTrigger = type == .microphone
                } else {
                    isMicTrigger = false
                }
                let isTrigger = self.audioOnly ? (type == .audio || isMicTrigger) : (type == .screen)
                if !isTrigger { return }
                if self.writer.status == .unknown {
                    self.writer.startWriting()
                    self.writer.startSession(atSourceTime: pts)
                    self.sessionStarted = true
                    self.firstSampleTime = pts
                }
            }
            guard self.writer.status == .writing else { return }
            self.lastSampleTime = pts

            switch type {
            case .screen:
                if self.audioOnly { return }
                guard let vIn = self.videoInput, vIn.isReadyForMoreMediaData else { return }
                if let adaptor = self.pixelAdaptor,
                   let cam = self.webcam,
                   let camPB = cam.snapshot(),
                   let screenPB = CMSampleBufferGetImageBuffer(sampleBuffer),
                   let ctx = self.ciContext,
                   let pool = adaptor.pixelBufferPool {
                    var outPBOpt: CVPixelBuffer?
                    if CVPixelBufferPoolCreatePixelBuffer(nil, pool, &outPBOpt) == kCVReturnSuccess,
                       let outPB = outPBOpt {
                        let baseImg = CIImage(cvPixelBuffer: screenPB)
                        let camRaw = CIImage(cvPixelBuffer: camPB)
                        let baseExtent = baseImg.extent
                        let targetW = max(120, baseExtent.width * 0.22)
                        let scaleFactor = targetW / max(1, camRaw.extent.width)
                        let margin = max(18, baseExtent.width * 0.02)
                        let posX = baseExtent.width - targetW - margin
                        let posY = margin
                        let scaledCam = camRaw
                            .transformed(by: CGAffineTransform(scaleX: scaleFactor, y: scaleFactor))
                            .transformed(by: CGAffineTransform(translationX: posX, y: posY))
                        let composed = scaledCam.composited(over: baseImg)
                        ctx.render(composed, to: outPB, bounds: baseExtent, colorSpace: CGColorSpaceCreateDeviceRGB())
                        adaptor.append(outPB, withPresentationTime: pts)
                        return
                    }
                }
                vIn.append(sampleBuffer)
            case .audio:
                if let audioInput = self.audioInput, audioInput.isReadyForMoreMediaData {
                    audioInput.append(sampleBuffer)
                }
            case .microphone:
                if let micInput = self.micInput, micInput.isReadyForMoreMediaData {
                    micInput.append(sampleBuffer)
                }
            @unknown default:
                break
            }
        }
    }

    func flushQueue() async {
        await withCheckedContinuation { continuation in
            queue.async {
                continuation.resume()
            }
        }
    }
}

enum ScreenRecorderEngine {
    static func discoverCameras() -> [CaptureCameraInfo] {
        let discovery = AVCaptureDevice.DiscoverySession(
            deviceTypes: [.builtInWideAngleCamera, .external],
            mediaType: .video,
            position: .unspecified
        )
        return discovery.devices.map {
            CaptureCameraInfo(uniqueID: $0.uniqueID, localizedName: $0.localizedName)
        }
    }

    static func listSources() async -> CaptureSourcesReport {
        let cameras = discoverCameras()
        do {
            let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
            let displays = content.displays.map {
                CaptureDisplayInfo(
                    displayID: $0.displayID,
                    width: $0.width,
                    height: $0.height,
                    frameRateHint: 60
                )
            }
            let windows = content.windows.compactMap { win -> CaptureWindowInfo? in
                let title = win.title ?? ""
                let owner = win.owningApplication?.applicationName ?? ""
                if title.isEmpty && owner.isEmpty { return nil }
                return CaptureWindowInfo(
                    windowID: win.windowID,
                    title: title.isEmpty ? "(Başlıksız Pencere)" : title,
                    ownerName: owner,
                    width: Int(win.frame.width),
                    height: Int(win.frame.height)
                )
            }
            return CaptureSourcesReport(
                permissionGranted: true,
                errorMessage: nil,
                displays: displays,
                windows: windows,
                cameras: cameras
            )
        } catch {
            return CaptureSourcesReport(
                permissionGranted: false,
                errorMessage: "ScreenCaptureKit ekran kaydı izni verilmedi veya içerik alınamadı: \(error.localizedDescription)",
                displays: [],
                windows: [],
                cameras: cameras
            )
        }
    }

    static func recordAudioOnly(
        outputPath: String,
        systemAudio: Bool,
        microphone: Bool,
        durationSeconds: Double?
    ) async throws -> ScreenRecordResult {
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        guard let targetDisplay = content.displays.first else {
            throw NSError(domain: "VideoSPRO.Recorder", code: 2, userInfo: [
                NSLocalizedDescriptionKey: "Ses yakalama için uygun ekran bağlamı bulunamadı."
            ])
        }

        let outURL = URL(fileURLWithPath: outputPath)
        try FileManager.default.createDirectory(at: outURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        if FileManager.default.fileExists(atPath: outURL.path) {
            try FileManager.default.removeItem(at: outURL)
        }

        let captureSys = systemAudio || !microphone
        let filter = SCContentFilter(display: targetDisplay, excludingWindows: [])
        let config = SCStreamConfiguration()
        config.width = 2
        config.height = 2
        config.minimumFrameInterval = CMTime(value: 1, timescale: 1)
        config.capturesAudio = captureSys
        if captureSys {
            config.sampleRate = 48000
            config.channelCount = 2
        }
        if #available(macOS 15.0, *), microphone {
            config.captureMicrophone = true
        }

        let writer = try AVAssetWriter(outputURL: outURL, fileType: .m4a)
        var audioInput: AVAssetWriterInput?
        if captureSys {
            let aIn = AVAssetWriterInput(mediaType: .audio, outputSettings: [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: 48000,
                AVNumberOfChannelsKey: 2,
                AVEncoderBitRateKey: 192000
            ])
            aIn.expectsMediaDataInRealTime = true
            if writer.canAdd(aIn) {
                writer.add(aIn)
                audioInput = aIn
            }
        }
        var micInput: AVAssetWriterInput?
        if #available(macOS 15.0, *), microphone {
            let mIn = AVAssetWriterInput(mediaType: .audio, outputSettings: [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: 48000,
                AVNumberOfChannelsKey: 2,
                AVEncoderBitRateKey: 192000
            ])
            mIn.expectsMediaDataInRealTime = true
            if writer.canAdd(mIn) {
                writer.add(mIn)
                micInput = mIn
            }
        }

        let handler = StreamOutputHandler(
            writer: writer,
            videoInput: nil,
            audioInput: audioInput,
            micInput: micInput,
            audioOnly: true
        )
        let stream = SCStream(filter: filter, configuration: config, delegate: handler)
        if captureSys {
            try stream.addStreamOutput(handler, type: .audio, sampleHandlerQueue: nil)
        }
        if #available(macOS 15.0, *), microphone {
            try stream.addStreamOutput(handler, type: .microphone, sampleHandlerQueue: nil)
        }

        signal(SIGINT, SIG_IGN)
        signal(SIGTERM, SIG_IGN)
        let sigintSrc = DispatchSource.makeSignalSource(signal: SIGINT, queue: DispatchQueue.global())
        let sigtermSrc = DispatchSource.makeSignalSource(signal: SIGTERM, queue: DispatchQueue.global())

        try await stream.startCapture()
        let start = Date()
        await waitForStopSignal(sigintSrc: sigintSrc, sigtermSrc: sigtermSrc, durationSeconds: durationSeconds)

        try? await stream.stopCapture()
        await handler.flushQueue()
        audioInput?.markAsFinished()
        micInput?.markAsFinished()
        if writer.status == .writing {
            await writer.finishWriting()
        }

        return ScreenRecordResult(
            outputPath: outURL.path,
            displayID: targetDisplay.displayID,
            fps: 0,
            systemAudio: captureSys,
            microphone: microphone,
            durationSeconds: Date().timeIntervalSince(start)
        )
    }

    private static func waitForStopSignal(
        sigintSrc: DispatchSourceSignal,
        sigtermSrc: DispatchSourceSignal,
        durationSeconds: Double?
    ) async {
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            var resumed = false
            let lock = NSLock()
            let finish: () -> Void = {
                lock.lock()
                defer { lock.unlock() }
                guard !resumed else { return }
                resumed = true
                sigintSrc.cancel()
                sigtermSrc.cancel()
                continuation.resume()
            }

            sigintSrc.setEventHandler(handler: finish)
            sigtermSrc.setEventHandler(handler: finish)
            sigintSrc.resume()
            sigtermSrc.resume()

            if let dur = durationSeconds, dur > 0 {
                DispatchQueue.global().asyncAfter(deadline: .now() + dur, execute: finish)
            }
        }
    }

    static func recordScreen(
        outputPath: String,
        displayID: UInt32?,
        fps: Int,
        codec: String,
        systemAudio: Bool,
        microphone: Bool,
        durationSeconds: Double?,
        cameraID: String? = nil
    ) async throws -> ScreenRecordResult {
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        guard let targetDisplay = content.displays.first(where: { displayID == nil || $0.displayID == displayID }) else {
            throw NSError(domain: "VideoSPRO.Recorder", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "Seçilen ekran bulunamadı."
            ])
        }

        let outURL = URL(fileURLWithPath: outputPath)
        try FileManager.default.createDirectory(at: outURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        if FileManager.default.fileExists(atPath: outURL.path) {
            try FileManager.default.removeItem(at: outURL)
        }

        let filter = SCContentFilter(display: targetDisplay, excludingWindows: [])
        let config = SCStreamConfiguration()
        config.width = targetDisplay.width * 2
        config.height = targetDisplay.height * 2
        let safeFPS = max(15, min(120, fps))
        config.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(safeFPS))
        config.showsCursor = true
        config.capturesAudio = systemAudio
        if systemAudio {
            config.sampleRate = 48000
            config.channelCount = 2
        }
        if #available(macOS 15.0, *), microphone {
            config.captureMicrophone = true
        }

        let fileType: AVFileType = outURL.pathExtension.lowercased() == "mov" ? .mov : .mp4
        let writer = try AVAssetWriter(outputURL: outURL, fileType: fileType)

        let avCodec: AVVideoCodecType = codec.lowercased() == "h264" ? .h264 : .hevc
        let videoInput = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: avCodec,
            AVVideoWidthKey: config.width,
            AVVideoHeightKey: config.height,
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: 16_000_000
            ]
        ])
        videoInput.expectsMediaDataInRealTime = true
        writer.add(videoInput)

        var audioInput: AVAssetWriterInput?
        if systemAudio {
            let aIn = AVAssetWriterInput(mediaType: .audio, outputSettings: [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: 48000,
                AVNumberOfChannelsKey: 2,
                AVEncoderBitRateKey: 192000
            ])
            aIn.expectsMediaDataInRealTime = true
            if writer.canAdd(aIn) {
                writer.add(aIn)
                audioInput = aIn
            }
        }

        var micInput: AVAssetWriterInput?
        if #available(macOS 15.0, *), microphone {
            let mIn = AVAssetWriterInput(mediaType: .audio, outputSettings: [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: 48000,
                AVNumberOfChannelsKey: 2,
                AVEncoderBitRateKey: 128000
            ])
            mIn.expectsMediaDataInRealTime = true
            if writer.canAdd(mIn) {
                writer.add(mIn)
                micInput = mIn
            }
        }

        let webcam: WebcamCaptureBuffer? = (cameraID != nil && !cameraID!.isEmpty)
            ? WebcamCaptureBuffer(cameraID: cameraID!)
            : nil
        var pixelAdaptor: AVAssetWriterInputPixelBufferAdaptor?
        if webcam != nil {
            pixelAdaptor = AVAssetWriterInputPixelBufferAdaptor(
                assetWriterInput: videoInput,
                sourcePixelBufferAttributes: [
                    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
                    kCVPixelBufferWidthKey as String: config.width,
                    kCVPixelBufferHeightKey as String: config.height
                ]
            )
        }

        let handler = StreamOutputHandler(
            writer: writer,
            videoInput: videoInput,
            pixelAdaptor: pixelAdaptor,
            audioInput: audioInput,
            micInput: micInput,
            webcam: webcam
        )
        let stream = SCStream(filter: filter, configuration: config, delegate: handler)
        try stream.addStreamOutput(handler, type: .screen, sampleHandlerQueue: nil)
        if systemAudio {
            try stream.addStreamOutput(handler, type: .audio, sampleHandlerQueue: nil)
        }
        if #available(macOS 15.0, *), microphone {
            try stream.addStreamOutput(handler, type: .microphone, sampleHandlerQueue: nil)
        }

        // Handle SIGINT / SIGTERM cleanly so parent Rust process can stop recording gracefully
        signal(SIGINT, SIG_IGN)
        signal(SIGTERM, SIG_IGN)
        let sigintSrc = DispatchSource.makeSignalSource(signal: SIGINT, queue: DispatchQueue.global())
        let sigtermSrc = DispatchSource.makeSignalSource(signal: SIGTERM, queue: DispatchQueue.global())

        webcam?.start()
        try await stream.startCapture()
        let start = Date()

        await waitForStopSignal(sigintSrc: sigintSrc, sigtermSrc: sigtermSrc, durationSeconds: durationSeconds)

        webcam?.stop()
        try? await stream.stopCapture()
        await handler.flushQueue()
        videoInput.markAsFinished()
        audioInput?.markAsFinished()
        micInput?.markAsFinished()
        if writer.status == .writing {
            await writer.finishWriting()
        }

        let elapsed = Date().timeIntervalSince(start)
        return ScreenRecordResult(
            outputPath: outURL.path,
            displayID: targetDisplay.displayID,
            fps: safeFPS,
            systemAudio: systemAudio,
            microphone: microphone,
            durationSeconds: elapsed
        )
    }
}
