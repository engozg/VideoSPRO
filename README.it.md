<div align="center">
  <img src="docs/assets/videospro-icon.png" alt="Logo VideoSPRO" width="148" height="148" />

  <h1>VideoSPRO</h1>
  <p><strong>Studio Media &amp; IA locale per Apple Silicon (Metal GPU · CoreML ANE · VideoToolbox)</strong></p>

  <p>
    <a href="README.md">Türkçe</a> ·
    <a href="README.en.md">English</a> ·
    <a href="README.de.md">Deutsch</a> ·
    <a href="README.fr.md">Français</a> ·
    <a href="README.es.md">Español</a> ·
    <strong>Italiano</strong>
  </p>

  <p>
    <a href="https://engozg.github.io/VideoSPRO/?lang=it"><strong>Pagina Vetrina</strong></a> ·
    <a href="https://github.com/engozg/VideoSPRO/releases/latest"><strong>Scarica (v1.1.0 DMG)</strong></a> ·
    <a href="docs/RCRAFT_ARCHITECTURE.md"><strong>Architettura</strong></a> ·
    <a href="LICENSE"><strong>Licenza MIT</strong></a>
  </p>

  <p>
    <img alt="Piattaforma" src="https://img.shields.io/badge/macOS-14%2B%20Apple%20Silicon-0A84FF?style=flat-square&logo=apple&logoColor=white" />
    <img alt="Lingue" src="https://img.shields.io/badge/Lingue-TR%20|%20EN%20|%20DE%20|%20FR%20|%20ES%20|%20IT-30D158?style=flat-square" />
    <img alt="Swift 6" src="https://img.shields.io/badge/Swift-6%20Native-F05138?style=flat-square&logo=swift&logoColor=white" />
    <img alt="Tauri v2" src="https://img.shields.io/badge/Tauri-v2%20%2B%20Rust-24C8DB?style=flat-square&logo=tauri&logoColor=white" />
    <img alt="Licenza" src="https://img.shields.io/badge/Licenza-MIT-10B981?style=flat-square" />
  </p>
</div>

---

**VideoSPRO** è uno studio multimediale macOS 100% locale, sicuro e privato progettato per Apple Silicon (**VideoToolbox**, **CoreML Neural Engine**, **Metal GPU**), disponibile in **6 lingue** (`Türkçe`, `English`, `Deutsch`, `Français`, `Español`, `Italiano`).

## ✨ Moduli Principali

| Modulo | Funzionalità Chiave |
| :--- | :--- |
| **🎬 Convertitore** | GPU Level-3 `scale_vt`, **Auto Copy (`-c copy`)** senza perdita, HEVC 10-bit (`p010le` / `hvc1`), H.264 VT, ProRes 422, SVT-AV1, VP9, GIF, AAC/FLAC/MP3, bitrate target MB e telemetria FPS. |
| **🧰 12 Strumenti & Batch** | Ritaglia, ruota/specchia, fisheye, colore/deinterlace, velocità e sync audio, filigrana CoreText UTF-8, unisci, dividi, istantanea PNG, HLS (`m3u8`), MKV lossless, 3D→2D e **Coda batch**. |
| **🧠 Studio IA** | CoreML `MLComputeUnits.all` (**ANE + Metal GPU**) per **Super Risoluzione (2x/4x)** e **IA immagini batch**, **Flusso ottico** protetto da SSIM (`0.70`), stabilizzazione, riduzione rumore FFT, anteprima **Divisa/Affiancata (`25%–400%`)** e taglio In/Out. |
| **📹 Registratore schermo** | **ScreenCaptureKit** diretto (nessun driver virtuale), **Schermo + Webcam PiP**, **Solo audio (`.m4a`)**, conto alla rovescia (`0/3/5s`) e lavagna dal vivo. |
| **📥 Downloader** | `yt-dlp` senza shell (array di argomenti), analisi formati ed estrazione audio. |
| **🛡️ Metadati & Sicurezza** | Analisi `ffprobe`, tag `-c copy`, ricerca iTunes HTTPS rigorosa e verifica SHA-256. |

## 📦 Installazione (macOS 14+ Apple Silicon)

```bash
# 1. Scarica VideoSPRO_1.1.0_aarch64.dmg da Releases e verifica:
shasum -a 256 -c SHA256SUMS.txt

# 2. Trascina in Applicazioni e installa le dipendenze:
brew install ffmpeg yt-dlp
xattr -cr /Applications/VideoSPRO.app
```

## 🛠️ Compilazione dai sorgenti

```bash
git clone https://github.com/engozg/VideoSPRO.git
cd VideoSPRO
./scripts/build-macos.sh
```

## 📄 Licenza

Rilasciato sotto [Licenza MIT](LICENSE). Il branch `main` è **protetto**: apri una **Fork → Pull Request** per contribuire.
