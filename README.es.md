<div align="center">
  <img src="docs/assets/videospro-icon.png" alt="Logotipo de VideoSPRO" width="148" height="148" />

  <h1>VideoSPRO</h1>
  <p><strong>Estudio Multimedia e IA local para Apple Silicon (Metal GPU · CoreML ANE · VideoToolbox)</strong></p>

  <p>
    <a href="README.md">Türkçe</a> ·
    <a href="README.en.md">English</a> ·
    <a href="README.de.md">Deutsch</a> ·
    <a href="README.fr.md">Français</a> ·
    <strong>Español</strong> ·
    <a href="README.it.md">Italiano</a>
  </p>

  <p>
    <a href="https://engozg.github.io/VideoSPRO/?lang=es"><strong>Página Principal</strong></a> ·
    <a href="https://github.com/engozg/VideoSPRO/releases/latest"><strong>Descargar (v1.1.0 DMG)</strong></a> ·
    <a href="docs/RCRAFT_ARCHITECTURE.md"><strong>Arquitectura</strong></a> ·
    <a href="LICENSE"><strong>Licencia MIT</strong></a>
  </p>

  <p>
    <img alt="Plataforma" src="https://img.shields.io/badge/macOS-14%2B%20Apple%20Silicon-0A84FF?style=flat-square&logo=apple&logoColor=white" />
    <img alt="Idiomas" src="https://img.shields.io/badge/Idiomas-TR%20|%20EN%20|%20DE%20|%20FR%20|%20ES%20|%20IT-30D158?style=flat-square" />
    <img alt="Swift 6" src="https://img.shields.io/badge/Swift-6%20Native-F05138?style=flat-square&logo=swift&logoColor=white" />
    <img alt="Tauri v2" src="https://img.shields.io/badge/Tauri-v2%20%2B%20Rust-24C8DB?style=flat-square&logo=tauri&logoColor=white" />
    <img alt="Licencia" src="https://img.shields.io/badge/Licencia-MIT-10B981?style=flat-square" />
  </p>
</div>

---

**VideoSPRO** es un estudio multimedia macOS 100% local, privado y reforzado en seguridad para Apple Silicon (**VideoToolbox**, **CoreML Neural Engine**, **Metal GPU**), disponible en **6 idiomas** (`Türkçe`, `English`, `Deutsch`, `Français`, `Español`, `Italiano`).

## ✨ Módulos Principales

| Módulo | Funciones Clave |
| :--- | :--- |
| **🎬 Convertidor** | GPU Level-3 `scale_vt`, **Auto Copy (`-c copy`)** sin pérdida, HEVC 10 bits (`p010le` / `hvc1`), H.264 VT, ProRes 422, SVT-AV1, VP9, GIF, AAC/FLAC/MP3, cálculo de bitrate por MB objetivo y telemetría FPS. |
| **🧰 12 Herramientas y Lotes** | Recortar, girar/voltear, ojo de pez, color/desentrelazado, velocidad y audio, marca de agua CoreText UTF-8, unir, dividir, captura PNG, HLS (`m3u8`), MKV sin pérdida, 3D→2D y **Cola por lotes**. |
| **🧠 Estudio IA** | CoreML `MLComputeUnits.all` (**ANE + Metal GPU**) para **Super Resolución (2x/4x)** e **IA de imágenes por lotes**, **Flujo óptico** protegido por SSIM (`0.70`), estabilización, reducción FFT de ruido, vista **Dividida/Lado a lado (`25%–400%`)** y recorte In/Out. |
| **📹 Grabador de pantalla** | **ScreenCaptureKit** directo (sin controlador virtual), **Pantalla + Cámara PiP**, **Solo audio (`.m4a`)**, cuenta atrás (`0/3/5s`) y pizarra en vivo. |
| **📥 Descargador** | `yt-dlp` sin shell (arreglos de argumentos), análisis de formatos y extracción de audio. |
| **🛡️ Metadatos y Seguridad** | Inspección `ffprobe`, etiquetas `-c copy`, búsqueda iTunes HTTPS estricta y verificador SHA-256. |

## 📦 Instalación (macOS 14+ Apple Silicon)

```bash
# 1. Descargar VideoSPRO_1.1.0_aarch64.dmg desde Releases y verificar:
shasum -a 256 -c SHA256SUMS.txt

# 2. Arrastrar a Aplicaciones e instalar dependencias:
brew install ffmpeg yt-dlp
xattr -cr /Applications/VideoSPRO.app
```

## 🛠️ Compilar desde el código fuente

```bash
git clone https://github.com/engozg/VideoSPRO.git
cd VideoSPRO
./scripts/build-macos.sh
```

## 📄 Licencia

Bajo [Licencia MIT](LICENSE). La rama `main` está **protegida**; usa **Fork → Pull Request** para contribuir.
