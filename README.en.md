<div align="center">
  <img src="docs/assets/videospro-icon.png" alt="VideoSPRO App Logo" width="148" height="148" />

  <h1>VideoSPRO</h1>
  <p><strong>Native Media &amp; AI Studio for Apple Silicon (Metal GPU · CoreML ANE · VideoToolbox)</strong></p>

  <p>
    <a href="README.md">Türkçe</a> ·
    <strong>English</strong> ·
    <a href="README.de.md">Deutsch</a> ·
    <a href="README.fr.md">Français</a> ·
    <a href="README.es.md">Español</a> ·
    <a href="README.it.md">Italiano</a>
  </p>

  <p>
    <a href="https://engozg.github.io/VideoSPRO/?lang=en"><strong>Live Showcase</strong></a> ·
    <a href="https://github.com/engozg/VideoSPRO/releases/latest"><strong>Download Latest (v1.1.0 DMG)</strong></a> ·
    <a href="docs/RCRAFT_ARCHITECTURE.md"><strong>Architecture Docs</strong></a> ·
    <a href="LICENSE"><strong>MIT License</strong></a>
  </p>

  <p>
    <img alt="Platform" src="https://img.shields.io/badge/macOS-14%2B%20Apple%20Silicon-0A84FF?style=flat-square&logo=apple&logoColor=white" />
    <img alt="Languages" src="https://img.shields.io/badge/Languages-TR%20|%20EN%20|%20DE%20|%20FR%20|%20ES%20|%20IT-30D158?style=flat-square" />
    <img alt="Swift 6" src="https://img.shields.io/badge/Swift-6%20Native-F05138?style=flat-square&logo=swift&logoColor=white" />
    <img alt="Tauri v2" src="https://img.shields.io/badge/Tauri-v2%20%2B%20Rust-24C8DB?style=flat-square&logo=tauri&logoColor=white" />
    <img alt="License" src="https://img.shields.io/badge/License-MIT-10B981?style=flat-square" />
  </p>
</div>

---

**VideoSPRO** is a 100% local, privacy-first, security-hardened macOS media converter, AI upscaling studio, 12-tool video editor, and ScreenCaptureKit recorder built specifically for Apple Silicon (**VideoToolbox**, **CoreML Neural Engine**, **Metal GPU**), available in **6 languages** (`Türkçe`, `English`, `Deutsch`, `Français`, `Español`, `Italiano`).

## ✨ Modules & Capabilities

| Module | Key Features |
| :--- | :--- |
| **🎬 Converter** | Level-3 GPU `scale_vt` zero-copy scaling, **Auto Copy (`-c copy`)** lossless remuxing, HEVC 10-bit (`p010le` / `hvc1`), H.264 VT, ProRes 422, SVT-AV1, VP9, GIF, AAC/FLAC/MP3, target-MB bitrate calculator, soft-subtitle (`mov_text`/`srt`) fallback, and live FPS/speed telemetry. |
| **🧰 12-Tool Video Toolbox & Batch** | Crop, rotate/flip, fisheye correction, color/deinterlace, speed & audio sync, UTF-8 CoreText watermark, merge, split, PNG snapshot, HLS (`m3u8`), lossless MKV, 3D→2D, plus a **Batch Queue & Target-MB/% Compressor**. |
| **🧠 AI Studio** | CoreML `MLComputeUnits.all` (**ANE + Metal GPU + CPU**) full-video frame-by-frame **Super Resolution (2x/4x)** and **Batch Image AI**, `Accelerate/vDSP` SSIM (`0.70`) guarded **Optical Flow Frame Interpolation**, stabilization, spectral FFT **Audio Denoise**, zoomable **Split / Side-by-Side (`25%–400%`)** preview, and timeline **In/Out trim**. |
| **📹 Screen & Camera Recorder** | Direct macOS 14+ **ScreenCaptureKit** screen + system audio + mic capture (no virtual driver needed), **Screen + Webcam PiP**, **Audio-Only (`.m4a`)**, countdown (`0/3/5s`), and live annotation board. |
| **📥 Media Downloader** | Shell-free `yt-dlp` execution using strict argument arrays, format inspection, audio extraction, and progress tracking. |
| **🛡️ Metadata & Security** | `ffprobe` stream inspection, lossless (`-c copy`) MP4/MKV/MOV tag editor, strict HTTPS iTunes lookup, and SHA-256 integrity verifier. |

## 🏗️ Hybrid A+B Architecture

```mermaid
flowchart LR
    UI["React 19 + TypeScript\n6-Language Pro Studio UI (TR/EN/DE/FR/ES/IT)\n(Zero CDN · Local Bundle)"]
    RUST["Tauri v2 (Rust)\nSecurity & Process Orchestrator\nStrict HTTPS · SHA-256 · Zero Shell"]
    SWIFT["Swift 6 (videospro-native)\nVideoToolbox · CoreML ANE\nMetal/CI · CoreText · vDSP · SCK"]
    CLI["Local Media Tools\nFFmpeg · ffprobe · yt-dlp\n(Argument Arrays Only)"]

    UI <-->|"Tauri IPC\n(JSON / Events)"| RUST
    RUST <-->|"Command::new\n(JSON / JSONL)"| SWIFT
    RUST <-->|"Command::new\n(Progress Parse)"| CLI
```

## 🔒 Security Hardening Matrix

| Area | Legacy Tools | VideoSPRO |
| :--- | :--- | :--- |
| **Network (ATS)** | Plain HTTP / `NSAllowsArbitraryLoads` | **Strict HTTPS (TLS 1.3)** enforced; `http://` model URLs are rejected. |
| **Model Integrity** | MD5 or unverified downloads | **SHA-256** (`sha2` / `CryptoKit`); tampered files are deleted immediately. |
| **Command Execution** | Shell strings (`sh -c`) | **Zero shell**; every subprocess runs via `Command::new` argument arrays. |
| **UI Assets** | External CDNs / remote scripts | **100% local `dist/` bundle** + strict Tauri CSP. |
| **CoreML Compute Units** | Often hardcoded `CPUAndGPU` | **`MLComputeUnits.all`** (ANE + Metal GPU + CPU). |

## 📦 Installation (macOS 14+ Apple Silicon)

1. Download `VideoSPRO_1.1.0_aarch64.dmg` from [Releases](https://github.com/engozg/VideoSPRO/releases/latest) and verify its checksum:
   ```bash
   shasum -a 256 -c SHA256SUMS.txt
   ```
2. Drag **VideoSPRO.app** into **Applications**.
3. Install Homebrew media dependencies and clear the ad-hoc Gatekeeper quarantine flag:
   ```bash
   brew install ffmpeg yt-dlp
   xattr -cr /Applications/VideoSPRO.app
   ```

## 🛠️ Build from Source

```bash
git clone https://github.com/engozg/VideoSPRO.git
cd VideoSPRO
./scripts/build-macos.sh
```

```bash
# Tests
npx tsc --noEmit && npm test
cd src-tauri && cargo test
```

## 📄 License & Contributing

Licensed under the [MIT License](LICENSE). The `main` branch is **protected**; please open a **Fork → Pull Request** to propose changes.
