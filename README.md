<div align="center">
  <img src="docs/assets/videospro-icon.png" alt="VideoSPRO Uygulama Logosu" width="148" height="148" />

  <h1>VideoSPRO</h1>
  <p><strong>Apple Silicon (Metal GPU · CoreML ANE · VideoToolbox) için Yerel Medya &amp; AI Stüdyosu</strong></p>

  <p>
    <strong>Türkçe</strong> ·
    <a href="README.en.md">English</a> ·
    <a href="README.de.md">Deutsch</a> ·
    <a href="README.fr.md">Français</a> ·
    <a href="README.es.md">Español</a> ·
    <a href="README.it.md">Italiano</a>
  </p>

  <p>
    <a href="https://engozg.github.io/VideoSPRO/?lang=tr"><strong>Vitrin Sayfası</strong></a> ·
    <a href="https://github.com/engozg/VideoSPRO/releases/latest"><strong>Son Sürümü İndir (v1.1.0 DMG)</strong></a> ·
    <a href="docs/RCRAFT_ARCHITECTURE.md"><strong>Mimari Belgesi</strong></a> ·
    <a href="LICENSE"><strong>MIT Lisansı</strong></a>
  </p>

  <p>
    <img alt="Platform" src="https://img.shields.io/badge/macOS-14%2B%20Apple%20Silicon-0A84FF?style=flat-square&logo=apple&logoColor=white" />
    <img alt="Diller" src="https://img.shields.io/badge/Diller-TR%20|%20EN%20|%20DE%20|%20FR%20|%20ES%20|%20IT-30D158?style=flat-square" />
    <img alt="Swift 6" src="https://img.shields.io/badge/Swift-6%20Native-F05138?style=flat-square&logo=swift&logoColor=white" />
    <img alt="Tauri v2" src="https://img.shields.io/badge/Tauri-v2%20%2B%20Rust-24C8DB?style=flat-square&logo=tauri&logoColor=white" />
    <img alt="License" src="https://img.shields.io/badge/Lisans-MIT-10B981?style=flat-square" />
  </p>
</div>

---

**VideoSPRO**, Apple Silicon (M serisi) işlemcilerin donanım hızlandırma birimlerini (**VideoToolbox**, **CoreML Neural Engine** ve **Metal GPU**) doğrudan kullanan, tamamen yerel, gizlilik odaklı, **6 dilli** (`Türkçe`, `English`, `Deutsch`, `Français`, `Español`, `Italiano`) ve güvenlik sertleştirmeli bir masaüstü video dönüştürme, yapay zekâ iyileştirme, düzenleme ve ekran kaydetme stüdyosudur.

## ✨ Öne Çıkan Modüller

| Modül | Öne Çıkan Yetenekler |
| :--- | :--- |
| **🎬 Dönüştürücü** | Level-3 GPU `scale_vt` sıfır kopyalı ölçekleme, **Auto Copy (`-c copy`)** kayıpsız yeniden paketleme, HEVC 10-bit (`p010le` / `hvc1`), H.264 VT, ProRes 422, SVT-AV1, VP9, GIF, AAC/FLAC/MP3, hedef MB bitrate hesaplayıcı, yumuşak altyazı (`mov_text`/`srt`) geri dönüşü ve canlı FPS/hız/bitrate telemetrisi. |
| **🧰 12'li Video Toolbox & Sıkıştırıcı** | Kırpma (`crop`), döndürme/çevirme (`rotate_flip`), lens düzeltme (`fisheye`), renk efektleri (`color_effects`), hız & ses senkronu (`speed_sync`), CoreText UTF-8 filigran (`watermark`), birleştirme (`merge`), bölme (`split`), kare yakalama (`snapshot`), HLS (`m3u8`), kayıpsız MKV (`lossless_mkv`), 3D→2D (`stereo_3d_to_2d`) ve **Toplu Kuyruk + Hedef MB/% Sıkıştırıcı**. |
| **🧠 AI Stüdyo** | CoreML `MLComputeUnits.all` (**ANE + Metal GPU + CPU**) ile tam video kare bazlı **Süper Çözünürlük (2x/4x)** ve **Toplu Görsel AI**, Metal GPU öncelikli hızlı geliştirme, `Accelerate/vDSP` SSIM (`0.70`) sahne kesimi korumalı **Optik Akış Kare Enterpolasyonu**, otomatik `deshake` geri dönüşlü **Stabilizasyon**, spektral FFT **Ses Gürültü Giderme**, **Bölünmüş / Yan Yana yakınlaştırmalı (`%25–%400`)** canlı önizleme ve **In/Out kesim**. |
| **📹 Ekran & Kamera Kaydedici** | Doğrudan macOS 14+ **ScreenCaptureKit** ile sistem sesi + ekran + mikrofon yakalama, **Ekran + Webcam PiP** (`CIContext` birleştirme), **Sadece Ses (`.m4a`)**, geri sayım (`0/3/5s`) ve canlı işaretleme tuvali. |
| **📥 Medya İndirici** | Argüman dizisiyle güvenli `yt-dlp` yürütmesi (sıfır kabuk), çözünürlük/ses seçimi ve canlı ilerleme takibi. |
| **🛡️ Metadata & Güvenlik** | `ffprobe` teknik akış analizi, kayıpsız (`-c copy`) MP4/MKV/MOV etiket düzenleme, strict HTTPS iTunes kapak/metadata sorgusu ve güvenlik denetim paneli. |

---

## 🏗️ Hibrit A+B Mimari

```mermaid
flowchart LR
    UI["React 19 + TypeScript\n6 Dilli Pro Studio UI (TR/EN/DE/FR/ES/IT)\n(Sıfır CDN · Yerel Bundle)"]
    RUST["Tauri v2 (Rust)\nGüvenlik & Süreç Orkestratörü\nStrict HTTPS · SHA-256 · Zero Shell"]
    SWIFT["Swift 6 (videospro-native)\nVideoToolbox · CoreML ANE\nMetal/CI · CoreText · vDSP · SCK"]
    CLI["Yerel Medya Araçları\nFFmpeg · ffprobe · yt-dlp\n(Yalnızca Argüman Dizisi)"]

    UI <-->|"Tauri IPC\n(JSON / Event)"| RUST
    RUST <-->|"Command::new\n(JSON / JSONL)"| SWIFT
    RUST <-->|"Command::new\n(Progress Parse)"| CLI
```

Ayrıntılı mimari belge: [docs/RCRAFT_ARCHITECTURE.md](docs/RCRAFT_ARCHITECTURE.md).

---

## 🔒 Güvenlik Sertleştirme Matrisi

| Denetim Alanı | Geleneksel Araçlar | VideoSPRO |
| :--- | :--- | :--- |
| **Ağ Güvenliği (ATS)** | Düz HTTP / `NSAllowsArbitraryLoads` | **Strict HTTPS (TLS 1.3)** zorunlu; `http://` model URL'leri reddedilir. |
| **Model Bütünlüğü** | MD5 veya doğrulamasız indirme | **SHA-256** (`sha2` / `CryptoKit`); uyuşmayan dosya anında silinir. |
| **Komut Yürütme** | Kabuk dizgisi (`sh -c`) riski | **Sıfır kabuk**; tüm alt süreçler yalnızca argüman dizisiyle (`Command::new`) çalışır. |
| **Arayüz & Varlıklar** | Harici CDN / uzaktan script | **%100 yerel `dist/` paketi** + Tauri CSP kısıtı. |
| **CoreML Donanım Seçimi** | Çoğunlukla sabit `CPUAndGPU` | **`MLComputeUnits.all`** (Apple Neural Engine + Metal GPU + CPU). |

---

## 📦 Kurulum (macOS 14+ Apple Silicon)

1. [Releases](https://github.com/engozg/VideoSPRO/releases/latest) sayfasından `VideoSPRO_1.1.0_aarch64.dmg` dosyasını indirin ve isteğe bağlı olarak doğrulayın:
   ```bash
   shasum -a 256 -c SHA256SUMS.txt
   ```
2. **VideoSPRO.app** uygulamasını **Applications (Uygulamalar)** klasörüne sürükleyin.
3. Gerekli medya araçlarını kurun ve ad-hoc imza karantinasını kaldırın:
   ```bash
   brew install ffmpeg yt-dlp
   xattr -cr /Applications/VideoSPRO.app
   ```

---

## 🛠️ Kaynak Koddan Derleme

```bash
git clone https://github.com/engozg/VideoSPRO.git
cd VideoSPRO
./scripts/build-macos.sh
```

```bash
# Testler
npx tsc --noEmit && npm test
cd src-tauri && cargo test
```

## 📄 Lisans & Katkı

Bu proje [MIT Lisansı](LICENSE) altında sunulmaktadır. Ana dal (`main`) **korumalıdır**; katkı için lütfen **Fork → Pull Request** açın.
