import Accelerate
import CoreGraphics
import CoreImage
import CoreText
import Foundation
import ImageIO
import Metal
import UniformTypeIdentifiers

struct MetalEnhanceResult: Codable {
    let inputPath: String
    let outputPath: String
    let gpuName: String
    let scale: Int
    let inputWidth: Int
    let inputHeight: Int
    let outputWidth: Int
    let outputHeight: Int
    let sharpness: Double
    let denoise: Double
    let elapsedMs: Double
}

struct SsimResult: Codable {
    let frameA: String
    let frameB: String
    let width: Int
    let height: Int
    let ssim: Double
    let threshold: Double
    let isSceneCut: Bool
}

struct TextRenderResult: Codable {
    let outputPath: String
    let width: Int
    let height: Int
}

enum MetalPreviewEngine {
    static func enhanceImage(
        inputPath: String,
        outputPath: String,
        scale: Int,
        sharpness: Double,
        denoise: Double
    ) throws -> MetalEnhanceResult {
        let start = Date()
        let inURL = URL(fileURLWithPath: inputPath)
        guard let src = CGImageSourceCreateWithURL(inURL as CFURL, nil),
              let cgInput = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
            throw NSError(domain: "VideoSPRO.Metal", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "Girdi görüntüsü okunamadı: \(inputPath)"
            ])
        }

        let inW = cgInput.width
        let inH = cgInput.height
        let safeScale = max(1, min(4, scale))
        let outW = inW * safeScale
        let outH = inH * safeScale

        let device = MTLCreateSystemDefaultDevice()
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        var current = CIImage(cgImage: cgInput)
        let targetRect = CGRect(x: 0, y: 0, width: outW, height: outH)

        if denoise > 0.001, let noiseFilter = CIFilter(name: "CINoiseReduction") {
            noiseFilter.setValue(current, forKey: kCIInputImageKey)
            noiseFilter.setValue(denoise * 0.04, forKey: "inputNoiseLevel")
            noiseFilter.setValue(0.4, forKey: "inputSharpness")
            if let out = noiseFilter.outputImage {
                current = out.cropped(to: CGRect(x: 0, y: 0, width: inW, height: inH))
            }
        }

        if safeScale > 1, let scaleFilter = CIFilter(name: "CILanczosScaleTransform") {
            scaleFilter.setValue(current, forKey: kCIInputImageKey)
            scaleFilter.setValue(Double(safeScale), forKey: kCIInputScaleKey)
            scaleFilter.setValue(1.0, forKey: kCIInputAspectRatioKey)
            if let out = scaleFilter.outputImage {
                current = out.cropped(to: targetRect)
            }
        }

        if sharpness > 0.001, let sharpFilter = CIFilter(name: "CISharpenLuminance") {
            sharpFilter.setValue(current, forKey: kCIInputImageKey)
            sharpFilter.setValue(sharpness, forKey: kCIInputSharpnessKey)
            if let out = sharpFilter.outputImage {
                current = out.cropped(to: targetRect)
            }
        }

        let finalImage = current.cropped(to: targetRect)
        var renderedCG: CGImage? = nil
        var usedEngine = device?.name ?? "CoreImage Software Renderer"

        if let dev = device {
            let mtlCtx = CIContext(mtlDevice: dev, options: [.workingColorSpace: colorSpace])
            renderedCG = mtlCtx.createCGImage(finalImage, from: targetRect)
        }
        if renderedCG == nil {
            let swCtx = CIContext(options: [
                .useSoftwareRenderer: true,
                .workingColorSpace: colorSpace
            ])
            renderedCG = swCtx.createCGImage(finalImage, from: targetRect)
            if device == nil {
                usedEngine = "CoreImage Software Renderer"
            }
        }
        if renderedCG == nil {
            // Ultimate CoreGraphics high-interpolation fallback (never fails inside headless sandboxes)
            if let cgCtx = CGContext(
                data: nil,
                width: outW,
                height: outH,
                bitsPerComponent: 8,
                bytesPerRow: outW * 4,
                space: colorSpace,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ) {
                cgCtx.interpolationQuality = .high
                cgCtx.draw(cgInput, in: targetRect)
                renderedCG = cgCtx.makeImage()
                usedEngine = "CoreGraphics High-Quality Fallback"
            }
        }
        guard let outCG = renderedCG else {
            throw NSError(domain: "VideoSPRO.Metal", code: 2, userInfo: [
                NSLocalizedDescriptionKey: "Metal/CoreImage çıktısı CGImage'a dönüştürülemedi."
            ])
        }

        let outURL = URL(fileURLWithPath: outputPath)
        try FileManager.default.createDirectory(at: outURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        guard let dest = CGImageDestinationCreateWithURL(outURL as CFURL, UTType.png.identifier as CFString, 1, nil) else {
            throw NSError(domain: "VideoSPRO.Metal", code: 3, userInfo: [
                NSLocalizedDescriptionKey: "PNG hedefi oluşturulamadı: \(outputPath)"
            ])
        }
        CGImageDestinationAddImage(dest, outCG, nil)
        guard CGImageDestinationFinalize(dest) else {
            throw NSError(domain: "VideoSPRO.Metal", code: 4, userInfo: [
                NSLocalizedDescriptionKey: "PNG dosyası diske yazılamadı: \(outputPath)"
            ])
        }

        return MetalEnhanceResult(
            inputPath: inURL.path,
            outputPath: outURL.path,
            gpuName: usedEngine,
            scale: safeScale,
            inputWidth: inW,
            inputHeight: inH,
            outputWidth: outCG.width,
            outputHeight: outCG.height,
            sharpness: sharpness,
            denoise: denoise,
            elapsedMs: Date().timeIntervalSince(start) * 1000.0
        )
    }

    /// Computes global grayscale SSIM using Accelerate vDSP for scene-cut detection (default threshold 0.70).
    static func computeSSIM(frameAPath: String, frameBPath: String, threshold: Double = 0.70) throws -> SsimResult {
        let imgA = try loadGrayscaleFloat(path: frameAPath, targetSize: nil)
        let imgB = try loadGrayscaleFloat(path: frameBPath, targetSize: (imgA.width, imgA.height))

        let count = imgA.pixels.count
        let n = vDSP_Length(count)
        let meanA = vDSP.mean(imgA.pixels)
        let meanB = vDSP.mean(imgB.pixels)

        var diffA = [Float](repeating: 0, count: count)
        var diffB = [Float](repeating: 0, count: count)
        var negMeanA = -meanA
        var negMeanB = -meanB
        vDSP_vsadd(imgA.pixels, 1, &negMeanA, &diffA, 1, n)
        vDSP_vsadd(imgB.pixels, 1, &negMeanB, &diffB, 1, n)

        var varA: Float = 0
        var varB: Float = 0
        var covAB: Float = 0
        vDSP_dotpr(diffA, 1, diffA, 1, &varA, n)
        vDSP_dotpr(diffB, 1, diffB, 1, &varB, n)
        vDSP_dotpr(diffA, 1, diffB, 1, &covAB, n)

        let denom = Float(max(1, count - 1))
        varA /= denom
        varB /= denom
        covAB /= denom

        let c1: Float = (0.01 * 255.0) * (0.01 * 255.0)
        let c2: Float = (0.03 * 255.0) * (0.03 * 255.0)

        let num = (2.0 * meanA * meanB + c1) * (2.0 * covAB + c2)
        let den = (meanA * meanA + meanB * meanB + c1) * (varA + varB + c2)
        let ssim = Double(den > 0 ? (num / den) : 1.0)

        return SsimResult(
            frameA: frameAPath,
            frameB: frameBPath,
            width: imgA.width,
            height: imgA.height,
            ssim: max(-1.0, min(1.0, ssim)),
            threshold: threshold,
            isSceneCut: ssim < threshold
        )
    }

    private static func loadGrayscaleFloat(path: String, targetSize: (Int, Int)?) throws -> (width: Int, height: Int, pixels: [Float]) {
        let url = URL(fileURLWithPath: path)
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
              let cgImage = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
            throw NSError(domain: "VideoSPRO.SSIM", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "Kare görüntüsü okunamadı: \(path)"
            ])
        }

        let w = targetSize?.0 ?? cgImage.width
        let h = targetSize?.1 ?? cgImage.height
        var bytes = [UInt8](repeating: 0, count: w * h)
        guard let ctx = CGContext(
            data: &bytes,
            width: w,
            height: h,
            bitsPerComponent: 8,
            bytesPerRow: w,
            space: CGColorSpaceCreateDeviceGray(),
            bitmapInfo: CGImageAlphaInfo.none.rawValue
        ) else {
            throw NSError(domain: "VideoSPRO.SSIM", code: 2, userInfo: [
                NSLocalizedDescriptionKey: "Gri tonlamalı CGContext oluşturulamadı."
            ])
        }
        ctx.interpolationQuality = .medium
        ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: w, height: h))

        var floats = [Float](repeating: 0, count: w * h)
        vDSP_vfltu8(bytes, 1, &floats, 1, vDSP_Length(w * h))
        return (w, h, floats)
    }

    static func renderTextPNG(
        text: String,
        fontSize: Double,
        opacity: Double,
        outputPath: String
    ) throws -> TextRenderResult {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            throw NSError(domain: "VideoSPRO.Text", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "Filigran metni boş olamaz."
            ])
        }

        let safeSize = CGFloat(max(12.0, min(160.0, fontSize)))
        let safeOpacity = CGFloat(max(0.1, min(1.0, opacity)))
        let font = CTFontCreateWithName("HelveticaNeue-Bold" as CFString, safeSize, nil)
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        guard let whiteColor = CGColor(colorSpace: colorSpace, components: [1.0, 1.0, 1.0, safeOpacity]),
              let shadowColor = CGColor(colorSpace: colorSpace, components: [0.0, 0.0, 0.0, min(0.85, safeOpacity * 0.85)]) else {
            throw NSError(domain: "VideoSPRO.Text", code: 2, userInfo: [
                NSLocalizedDescriptionKey: "Renk nesnesi oluşturulamadı."
            ])
        }

        let attrs: [NSAttributedString.Key: Any] = [
            NSAttributedString.Key(kCTFontAttributeName as String): font,
            NSAttributedString.Key(kCTForegroundColorAttributeName as String): whiteColor
        ]
        let attrStr = NSAttributedString(string: trimmed, attributes: attrs)
        let line = CTLineCreateWithAttributedString(attrStr)

        var ascent: CGFloat = 0
        var descent: CGFloat = 0
        var leading: CGFloat = 0
        let rawWidth = CGFloat(CTLineGetTypographicBounds(line, &ascent, &descent, &leading))
        let padX: CGFloat = max(14, safeSize * 0.4)
        let padY: CGFloat = max(10, safeSize * 0.3)
        let width = max(16, Int(ceil(rawWidth + padX * 2)))
        let height = max(16, Int(ceil(ascent + descent + padY * 2)))

        guard let ctx = CGContext(
            data: nil,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: width * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else {
            throw NSError(domain: "VideoSPRO.Text", code: 3, userInfo: [
                NSLocalizedDescriptionKey: "Metin çizim bağlamı oluşturulamadı."
            ])
        }

        ctx.clear(CGRect(x: 0, y: 0, width: width, height: height))
        ctx.setShadow(offset: CGSize(width: 0, height: -2), blur: max(3, safeSize * 0.1), color: shadowColor)
        ctx.textMatrix = .identity
        ctx.textPosition = CGPoint(x: padX, y: padY + descent)
        CTLineDraw(line, ctx)

        guard let cgImg = ctx.makeImage() else {
            throw NSError(domain: "VideoSPRO.Text", code: 4, userInfo: [
                NSLocalizedDescriptionKey: "Metin PNG görüntüsü üretilemedi."
            ])
        }

        let outURL = URL(fileURLWithPath: outputPath)
        try FileManager.default.createDirectory(at: outURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        guard let dest = CGImageDestinationCreateWithURL(outURL as CFURL, UTType.png.identifier as CFString, 1, nil) else {
            throw NSError(domain: "VideoSPRO.Text", code: 5, userInfo: [
                NSLocalizedDescriptionKey: "PNG hedefi oluşturulamadı: \(outputPath)"
            ])
        }
        CGImageDestinationAddImage(dest, cgImg, nil)
        guard CGImageDestinationFinalize(dest) else {
            throw NSError(domain: "VideoSPRO.Text", code: 6, userInfo: [
                NSLocalizedDescriptionKey: "Filigran PNG dosyası diske yazılamadı."
            ])
        }

        return TextRenderResult(outputPath: outURL.path, width: cgImg.width, height: cgImg.height)
    }
}
