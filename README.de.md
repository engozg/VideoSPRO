<div align="center">
  <img src="docs/assets/videospro-icon.png" alt="VideoSPRO App-Logo" width="148" height="148" />

  <h1>VideoSPRO</h1>
  <p><strong>Lokales Medien- &amp; KI-Studio für Apple Silicon (Metal GPU · CoreML ANE · VideoToolbox)</strong></p>

  <p>
    <a href="README.md">Türkçe</a> ·
    <a href="README.en.md">English</a> ·
    <strong>Deutsch</strong> ·
    <a href="README.fr.md">Français</a> ·
    <a href="README.es.md">Español</a> ·
    <a href="README.it.md">Italiano</a>
  </p>

  <p>
    <a href="https://engozg.github.io/VideoSPRO/?lang=de"><strong>Live-Webseite</strong></a> ·
    <a href="https://github.com/engozg/VideoSPRO/releases/latest"><strong>Download (v1.1.0 DMG)</strong></a> ·
    <a href="docs/RCRAFT_ARCHITECTURE.md"><strong>Architektur</strong></a> ·
    <a href="LICENSE"><strong>MIT-Lizenz</strong></a>
  </p>

  <p>
    <img alt="Plattform" src="https://img.shields.io/badge/macOS-14%2B%20Apple%20Silicon-0A84FF?style=flat-square&logo=apple&logoColor=white" />
    <img alt="Sprachen" src="https://img.shields.io/badge/Sprachen-TR%20|%20EN%20|%20DE%20|%20FR%20|%20ES%20|%20IT-30D158?style=flat-square" />
    <img alt="Swift 6" src="https://img.shields.io/badge/Swift-6%20Native-F05138?style=flat-square&logo=swift&logoColor=white" />
    <img alt="Tauri v2" src="https://img.shields.io/badge/Tauri-v2%20%2B%20Rust-24C8DB?style=flat-square&logo=tauri&logoColor=white" />
    <img alt="Lizenz" src="https://img.shields.io/badge/Lizenz-MIT-10B981?style=flat-square" />
  </p>
</div>

---

**VideoSPRO** ist ein vollständig lokales, datenschutzfreundliches und sicherheitsgehärtetes macOS-Medienstudio für Apple Silicon (**VideoToolbox**, **CoreML Neural Engine**, **Metal GPU**) mit **6 Sprachen** (`Türkçe`, `English`, `Deutsch`, `Français`, `Español`, `Italiano`).

## ✨ Module & Funktionen

| Modul | Hauptfunktionen |
| :--- | :--- |
| **🎬 Konverter** | Level-3-GPU `scale_vt`, verlustfreies **Auto Copy (`-c copy`)**, HEVC 10-bit (`p010le` / `hvc1`), H.264 VT, ProRes 422, SVT-AV1, VP9, GIF, AAC/FLAC/MP3, Ziel-MB-Bitratenrechner und Live-FPS-Telemetrie. |
| **🧰 12 Videowerkzeuge & Stapel** | Zuschneiden, Drehen/Spiegeln, Fischaugen-Korrektur, Farbe/Deinterlace, Tempo & Audio-Sync, UTF-8 CoreText-Wasserzeichen, Zusammenführen, Teilen, Schnappschuss, HLS (`m3u8`), verlustfreies MKV, 3D→2D sowie **Stapelwarteschlange & Ziel-MB/%-Kompressor**. |
| **🧠 KI-Studio** | CoreML `MLComputeUnits.all` (**ANE + Metal GPU + CPU**) für **Super Resolution (2x/4x)** und **Stapel-Bild-KI**, SSIM-geschützte (`0.70`) **Optische-Fluss-Interpolation**, Stabilisierung, FFT-**Audio-Entrauschung**, zoombarer **Geteilt/Nebeneinander-Vergleich (`25%–400%`)** und In/Out-Schnitt. |
| **📹 Bildschirmaufnahme** | Direktes macOS 14+ **ScreenCaptureKit** (kein virtueller Audiotreiber), **Bildschirm + Kamera-PiP**, **Nur Audio (`.m4a`)**, Countdown (`0/3/5s`) und Live-Zeichentafel. |
| **📥 Medien-Downloader** | Shell-freies `yt-dlp` über Argument-Arrays, Formatanalyse und Audioextraktion. |
| **🛡️ Metadaten & Sicherheit** | `ffprobe`-Analyse, verlustfreies `-c copy`-Tagging, Strict-HTTPS-iTunes-Suche und SHA-256-Prüfung. |

## 🏗️ Hybride A+B-Architektur

```mermaid
flowchart LR
    UI["React 19 + TypeScript\n6-Sprachen Pro Studio UI\n(Ohne CDN · Lokales Bundle)"]
    RUST["Tauri v2 (Rust)\nSicherheit & Orchestrierung\nStrict HTTPS · SHA-256 · Kein Shell"]
    SWIFT["Swift 6 (videospro-native)\nVideoToolbox · CoreML ANE\nMetal/CI · CoreText · vDSP · SCK"]
    CLI["Lokale Werkzeuge\nFFmpeg · ffprobe · yt-dlp\n(Nur Argument-Arrays)"]

    UI <-->|"Tauri IPC"| RUST
    RUST <-->|"Command::new"| SWIFT
    RUST <-->|"Command::new"| CLI
```

## 📦 Installation (macOS 14+ Apple Silicon)

```bash
# 1. VideoSPRO_1.1.0_aarch64.dmg von Releases laden und optional prüfen:
shasum -a 256 -c SHA256SUMS.txt

# 2. Nach Programme ziehen, danach Abhängigkeiten installieren & Quarantäne entfernen:
brew install ffmpeg yt-dlp
xattr -cr /Applications/VideoSPRO.app
```

## 🛠️ Aus dem Quellcode erstellen

```bash
git clone https://github.com/engozg/VideoSPRO.git
cd VideoSPRO
./scripts/build-macos.sh
```

## 📄 Lizenz

Veröffentlicht unter der [MIT-Lizenz](LICENSE). Der Zweig `main` ist **geschützt** – Beiträge bitte über **Fork → Pull Request**.
