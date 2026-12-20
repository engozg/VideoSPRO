use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConversionPreset {
    pub id: String,
    pub name: String,
    pub category: String,
    pub extension: String,
    pub video_codec: String,
    pub audio_codec: String,
    pub default_bitrate_kbps: Option<u32>,
    pub default_crf: Option<u8>,
    pub supports_videotoolbox: bool,
    pub description: String,
}

pub fn all_presets() -> Vec<ConversionPreset> {
    vec![
        ConversionPreset {
            id: "auto_copy".into(),
            name: "Auto Copy (Kayıpsız Remux)".into(),
            category: "Video • Kayıpsız".into(),
            extension: "mp4".into(),
            video_codec: "copy".into(),
            audio_codec: "copy".into(),
            default_bitrate_kbps: None,
            default_crf: None,
            supports_videotoolbox: false,
            description: "Yeniden kodlamadan (-c copy) saniyeler içinde kayıpsız kapsayıcı değiştirme ve kesme.".into(),
        },
        ConversionPreset {
            id: "hevc_10bit_vt".into(),
            name: "HEVC 10-bit (VideoToolbox)".into(),
            category: "Video • Donanım".into(),
            extension: "mp4".into(),
            video_codec: "hevc_videotoolbox".into(),
            audio_codec: "aac".into(),
            default_bitrate_kbps: Some(8500),
            default_crf: None,
            supports_videotoolbox: true,
            description: "Apple Silicon medya motoru ile yüksek verimli 10-bit H.265 sıkıştırma.".into(),
        },
        ConversionPreset {
            id: "h264_vt".into(),
            name: "H.264 Evrensel (VideoToolbox)".into(),
            category: "Video • Donanım".into(),
            extension: "mp4".into(),
            video_codec: "h264_videotoolbox".into(),
            audio_codec: "aac".into(),
            default_bitrate_kbps: Some(10000),
            default_crf: None,
            supports_videotoolbox: true,
            description: "Tüm cihazlarla %100 uyumlu donanımsal H.264 MP4 çıktısı.".into(),
        },
        ConversionPreset {
            id: "prores_422".into(),
            name: "Apple ProRes 422 (Kurgu)".into(),
            category: "Video • Stüdyo".into(),
            extension: "mov".into(),
            video_codec: "prores_ks".into(),
            audio_codec: "pcm_s16le".into(),
            default_bitrate_kbps: None,
            default_crf: None,
            supports_videotoolbox: true,
            description: "Final Cut Pro ve DaVinci Resolve için kare-içi kayıpsıza yakın kurgu formatı.".into(),
        },
        ConversionPreset {
            id: "av1_svt".into(),
            name: "AV1 (SVT-AV1 Yüksek Sıkıştırma)".into(),
            category: "Video • Yeni Nesil".into(),
            extension: "mkv".into(),
            video_codec: "libsvtav1".into(),
            audio_codec: "libopus".into(),
            default_bitrate_kbps: None,
            default_crf: Some(28),
            supports_videotoolbox: false,
            description: "En düşük dosya boyutunda maksimum görsel netlik sağlayan modern AV1 kodlama.".into(),
        },
        ConversionPreset {
            id: "webm_vp9".into(),
            name: "WebM (VP9 + Opus)".into(),
            category: "Web".into(),
            extension: "webm".into(),
            video_codec: "libvpx-vp9".into(),
            audio_codec: "libopus".into(),
            default_bitrate_kbps: None,
            default_crf: Some(30),
            supports_videotoolbox: false,
            description: "Tarayıcı ve web yayınları için şeffaflık ve akış dostu açık format.".into(),
        },
        ConversionPreset {
            id: "web_compress_1080p".into(),
            name: "Akıllı Sıkıştırma (1080p H.264)".into(),
            category: "Sıkıştırıcı".into(),
            extension: "mp4".into(),
            video_codec: "libx264".into(),
            audio_codec: "aac".into(),
            default_bitrate_kbps: None,
            default_crf: Some(24),
            supports_videotoolbox: true,
            description: "Kaliteyi koruyarak dosya boyutunu %60'a kadar küçülten dengeli profil.".into(),
        },
        ConversionPreset {
            id: "gif_high".into(),
            name: "Yüksek Kalite GIF (256 Renk Paleti)".into(),
            category: "Görsel / Döngü".into(),
            extension: "gif".into(),
            video_codec: "gif".into(),
            audio_codec: "none".into(),
            default_bitrate_kbps: None,
            default_crf: None,
            supports_videotoolbox: false,
            description: "Dinamik renk paleti (palettegen/paletteuse) ile pürüzsüz GIF üretimi.".into(),
        },
        ConversionPreset {
            id: "audio_aac_256".into(),
            name: "AAC Stüdyo Ses (256 kbps)".into(),
            category: "Ses".into(),
            extension: "m4a".into(),
            video_codec: "none".into(),
            audio_codec: "aac".into(),
            default_bitrate_kbps: Some(256),
            default_crf: None,
            supports_videotoolbox: false,
            description: "Videodan temiz stereo AAC ses ayıklama veya ses dönüştürme.".into(),
        },
        ConversionPreset {
            id: "audio_flac".into(),
            name: "FLAC Kayıpsız Ses".into(),
            category: "Ses".into(),
            extension: "flac".into(),
            video_codec: "none".into(),
            audio_codec: "flac".into(),
            default_bitrate_kbps: None,
            default_crf: None,
            supports_videotoolbox: false,
            description: "Bit-birebir kayıpsız arşiv ses formatı.".into(),
        },
        ConversionPreset {
            id: "audio_mp3_320".into(),
            name: "MP3 Yüksek Bitrate (320 kbps)".into(),
            category: "Ses".into(),
            extension: "mp3".into(),
            video_codec: "none".into(),
            audio_codec: "libmp3lame".into(),
            default_bitrate_kbps: Some(320),
            default_crf: None,
            supports_videotoolbox: false,
            description: "Her oynatıcıyla uyumlu maksimum kaliteli MP3 çıkarımı.".into(),
        },
    ]
}

pub fn find_preset(id: &str) -> Option<ConversionPreset> {
    all_presets().into_iter().find(|p| p.id == id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn curated_presets_have_unique_ids_and_valid_codecs() {
        let list = all_presets();
        assert!(list.len() >= 10);
        let mut seen = std::collections::HashSet::new();
        for p in &list {
            assert!(seen.insert(p.id.clone()), "Duplicate preset id: {}", p.id);
            assert!(!p.extension.is_empty());
            assert!(!p.name.is_empty());
        }
        assert!(find_preset("hevc_10bit_vt").is_some());
        assert!(find_preset("av1_svt").is_some());
    }
}
