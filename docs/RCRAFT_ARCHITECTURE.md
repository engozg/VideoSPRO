# VideoSPRO — RCRAFT Temiz Oda (Clean-Room) Mimarisi

`VideoSPRO`, modern Apple Silicon öncelikli, güvenlik sertleştirmeli (hardened) ve tek bir birleşik kod tabanında tasarlanan temiz oda (clean-room) **A+B hibrit** masaüstü medya & yapay zekâ stüdyosudur:

- **Katman A (`native-swift/` — `videospro-native`)**: Swift 6 + Metal + CoreML (`MLComputeUnits.all` ile ANE + GPU) + VideoToolbox + ScreenCaptureKit + Accelerate/vDSP + CryptoKit.
- **Katman B (`src-tauri/` + `src/`)**: Tauri v2 (Rust) süreç/güvenlik orkestratörü + yerelleştirilmiş (sıfır CDN) Dark Glassmorphism React 19 / TypeScript arayüzü + FFmpeg 9 & `yt-dlp` alt süreç köprüsü.

---

## 1. Dört Fazlı Modül Haritası

| Faz | Modül | Sorumlu Motor | Öne Çıkan İyileştirmeler |
| :--- | :--- | :--- | :--- |
| **Faz 1** | Dönüştürücü & Sıkıştırıcı | FFmpeg 9 (`-hwaccel videotoolbox`) + Swift `VideoToolboxEngine` | 2016 dönemi 260 cihaz JSON kalabalığı yerine 10 modern format/codec profili (HEVC 10-bit, H.264 VT, ProRes 422, SVT-AV1, VP9, GIF, AAC/FLAC/MP3). |
| **Faz 2** | AI Stüdyo | Swift `CoreMLEngine` + `MetalPreviewEngine` + FFmpeg `minterpolate`/`afftdn`/`vidstab` | `MLComputeUnits.all` (Apple Neural Engine + Metal GPU) desteği, 8/16/32 piksel hizalı karo planlayıcı (`TilePlanner`), `Accelerate/vDSP` SSIM sahne kesimi koruması (`0.70`), canlı öncesi/sonrası `SplitPreview`. |
| **Faz 3** | Ekran & Ses Kaydedici | Swift `ScreenRecorderEngine` (`ScreenCaptureKit` + `AVAssetWriter`) | Eski nesil üçüncü parti sanal ses sürücüleri yerine doğrudan macOS 14+ `ScreenCaptureKit` ile sistem sesi + ekran + mikrofon + Webcam PiP yakalama. |
| **Faz 4** | Medya İndirici & Metadata | Rust `downloader.rs` (`yt-dlp`) + `metadata.rs` (`ffprobe`/`ffmpeg` + HTTPS iTunes Search) | Kabuk enjeksiyonu olmadan argüman dizisiyle `yt-dlp` yürütme, kayıpsız (`-c copy`) metadata yazma ve strict HTTPS iTunes Store arama. |

---

## 2. Güvenlik Sertleştirme Matrisi (Geleneksel Araçlar vs VideoSPRO)

| Denetim Alanı | Geleneksel Masaüstü Araçları | VideoSPRO RCRAFT Çözümü |
| :--- | :--- | :--- |
| **Ağ Güvenliği (ATS)** | `NSAllowsArbitraryLoads: true` (düz HTTP model & TheTVDB trafiği) | Strict **HTTPS (TLS 1.3)** zorunluluğu; `http://` model indirmeleri Rust seviyesinde reddedilir. |
| **Model Bütünlüğü** | Kırılmış **MD5** özeti ile model doğrulama | **SHA-256** (`sha2` / `CryptoKit`) doğrulaması; uyuşmazlıkta bozuk dosya anında silinir. |
| **Entitlements** | Bozuk entitlements blob'u (macOS yok sayıyor) | `plutil -lint` doğrulamalı geçerli XML `Entitlements.plist` (en az yetki). |
| **Komut Yürütme** | — | Sıfır kabuk (`sh -c` yasak); tüm dış ikililer (`ffmpeg`, `ffprobe`, `yt-dlp`, `videospro-native`) yalnızca argüman dizisiyle (`Command::new`) çağrılır. |
| **Ön Yüz (UI) Güvenliği** | — | Harici CDN, uzaktan font veya üçüncü parti script sıfır; tüm varlıklar `dist/` içine paketlenir ve Tauri CSP ile korunur. |
| **CoreML & Donanım** | `MLComputeUnitsCPUAndGPU` (`1` sabit, ANE kapalı) | `MLComputeUnits.all` varsayılan (ANE + Metal GPU + CPU). |

---

## 3. Yerel İkili Protokolü (`videospro-native`)

Rust arka ucu (`native_bridge.rs`) Swift çekirdeğini argüman dizisiyle çağırır; çıktı **stdout** üzerinde tekil JSON (veya uzun işlemlerde satır bazlı JSONL ilerleme olayı), hatalar ise **stderr** üzerinde Türkçe JSON (`{"error": "..."}`) olarak üretilir:

- `probe-hardware` — Apple GPU, VideoToolbox codec desteği, CoreML ANE ve macOS sürüm telemetrisi.
- `probe-media <dosya>` — `AVURLAsset` tabanlı hızlı video/ses/süre incelemesi.
- `transcode` — Donanımsal VideoToolbox/AVFoundation dönüştürme (JSONL ilerleme akışı).
- `tile-plan` — Ölçeğe göre 8px (`4x`), 16px (`2x`), 32px (`1x`) hizalama ve örtüşen karo ızgarası.
- `ssim` — `vDSP` tabanlı gri tonlamalı SSIM skoru (`0.0 .. 1.0`).
- `coreml-run` — `MLComputeUnits.all` / `cpuAndGPU` / `cpuOnly` ile CoreML çıkarımı.
- `metal-enhance` — `CIContext(mtlDevice:)` ile Metal GPU Lanczos + gürültü azaltma + keskinleştirme.
- `list-capture-sources` — `ScreenCaptureKit` ekran ve pencere listesi.
- `record-screen` — `SCStream` + `AVAssetWriter` (HEVC/H.264), `SIGINT`/`SIGTERM` ile güvenli sonlandırma.
- `sha256 <dosya>` — `CryptoKit` SHA-256 özeti.
- `itunes-search` — Strict HTTPS `itunes.apple.com/search` sorgusu.
