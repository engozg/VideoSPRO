<div align="center">
  <img src="docs/assets/videospro-icon.png" alt="Logo VideoSPRO" width="148" height="148" />

  <h1>VideoSPRO</h1>
  <p><strong>Studio Média &amp; IA local pour Apple Silicon (Metal GPU · CoreML ANE · VideoToolbox)</strong></p>

  <p>
    <a href="README.md">Türkçe</a> ·
    <a href="README.en.md">English</a> ·
    <a href="README.de.md">Deutsch</a> ·
    <strong>Français</strong> ·
    <a href="README.es.md">Español</a> ·
    <a href="README.it.md">Italiano</a>
  </p>

  <p>
    <a href="https://engozg.github.io/VideoSPRO/?lang=fr"><strong>Page Vitrine</strong></a> ·
    <a href="https://github.com/engozg/VideoSPRO/releases/latest"><strong>Télécharger (v1.1.0 DMG)</strong></a> ·
    <a href="docs/RCRAFT_ARCHITECTURE.md"><strong>Architecture</strong></a> ·
    <a href="LICENSE"><strong>Licence MIT</strong></a>
  </p>

  <p>
    <img alt="Plateforme" src="https://img.shields.io/badge/macOS-14%2B%20Apple%20Silicon-0A84FF?style=flat-square&logo=apple&logoColor=white" />
    <img alt="Langues" src="https://img.shields.io/badge/Langues-TR%20|%20EN%20|%20DE%20|%20FR%20|%20ES%20|%20IT-30D158?style=flat-square" />
    <img alt="Swift 6" src="https://img.shields.io/badge/Swift-6%20Native-F05138?style=flat-square&logo=swift&logoColor=white" />
    <img alt="Tauri v2" src="https://img.shields.io/badge/Tauri-v2%20%2B%20Rust-24C8DB?style=flat-square&logo=tauri&logoColor=white" />
    <img alt="Licence" src="https://img.shields.io/badge/Licence-MIT-10B981?style=flat-square" />
  </p>
</div>

---

**VideoSPRO** est un studio vidéo macOS entièrement local, axé sur la confidentialité et la sécurité, conçu pour Apple Silicon (**VideoToolbox**, **CoreML Neural Engine**, **Metal GPU**) en **6 langues** (`Türkçe`, `English`, `Deutsch`, `Français`, `Español`, `Italiano`).

## ✨ Modules Principaux

| Module | Fonctionnalités Clés |
| :--- | :--- |
| **🎬 Convertisseur** | GPU Level-3 `scale_vt`, **Auto Copy (`-c copy`)** sans perte, HEVC 10 bits (`p010le` / `hvc1`), H.264 VT, ProRes 422, SVT-AV1, VP9, GIF, AAC/FLAC/MP3, calculateur de débit Mo cible et télémétrie FPS en direct. |
| **🧰 12 Outils & Compresseur** | Recadrage, rotation/miroir, fisheye, couleur/désentrelacement, vitesse & sync audio, filigrane CoreText UTF-8, fusion, découpe, capture PNG, HLS (`m3u8`), MKV sans perte, 3D→2D et **File par lots**. |
| **🧠 Studio IA** | CoreML `MLComputeUnits.all` (**ANE + Metal GPU**) pour **Super Résolution (2x/4x)** et **IA Image par lots**, **Flux optique** protégé par SSIM (`0.70`), stabilisation, débruitage audio FFT, aperçu **Divisé/Côte à côte (`25%–400%`)** et coupe In/Out. |
| **📹 Enregistreur d'écran** | **ScreenCaptureKit** direct (sans pilote virtuel), **Écran + Webcam PiP**, **Audio seul (`.m4a`)**, compte à rebours (`0/3/5s`) et tableau blanc. |
| **📥 Téléchargeur** | `yt-dlp` sans shell (tableaux d'arguments), inspection des formats et extraction audio. |
| **🛡️ Métadonnées & Sécurité** | Analyse `ffprobe`, tags `-c copy` sans perte, recherche iTunes HTTPS stricte et vérificateur SHA-256. |

## 📦 Installation (macOS 14+ Apple Silicon)

```bash
# 1. Télécharger VideoSPRO_1.1.0_aarch64.dmg depuis Releases puis vérifier :
shasum -a 256 -c SHA256SUMS.txt

# 2. Glisser dans Applications, puis installer les dépendances :
brew install ffmpeg yt-dlp
xattr -cr /Applications/VideoSPRO.app
```

## 🛠️ Compilation depuis les sources

```bash
git clone https://github.com/engozg/VideoSPRO.git
cd VideoSPRO
./scripts/build-macos.sh
```

## 📄 Licence

Distribué sous [Licence MIT](LICENSE). La branche `main` est **protégée** ; utilisez **Fork → Pull Request** pour contribuer.
