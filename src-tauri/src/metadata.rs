use crate::converter::probe_media;
use crate::native_bridge::find_binary;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::process::Stdio;
use tokio::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MetadataTagsPayload {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub genre: Option<String>,
    pub date: Option<String>,
    pub comment: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OnlineMetadataMatch {
    pub title: String,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub genre: Option<String>,
    pub release_year: Option<String>,
    pub description: Option<String>,
    pub artwork_url: Option<String>,
}

pub async fn read_metadata(path: &str) -> Result<HashMap<String, String>, String> {
    let probe = probe_media(path).await?;
    Ok(probe.tags)
}

pub async fn write_metadata_lossless(
    input_path: &str,
    output_path: &str,
    tags: MetadataTagsPayload,
) -> Result<String, String> {
    if !Path::new(input_path).is_file() {
        return Err(format!("Girdi dosyası bulunamadı: {input_path}"));
    }
    if input_path == output_path {
        return Err("Güvenlik kuralı: Çıktı yolu girdiyle aynı olamaz; yeni bir çıktı dosya adı belirtin.".to_string());
    }
    let ffmpeg = find_binary("ffmpeg").ok_or_else(|| "ffmpeg bulunamadı.".to_string())?;

    let mut args = vec![
        "-y".to_string(),
        "-i".to_string(),
        input_path.to_string(),
        "-map".to_string(),
        "0".to_string(),
        "-c".to_string(),
        "copy".to_string(),
    ];

    let pairs = [
        ("title", tags.title),
        ("artist", tags.artist),
        ("album", tags.album),
        ("genre", tags.genre),
        ("date", tags.date),
        ("comment", tags.comment),
        ("description", tags.description),
    ];

    for (k, v_opt) in pairs {
        if let Some(v) = v_opt {
            args.push("-metadata".into());
            args.push(format!("{k}={v}"));
        }
    }

    args.push(output_path.to_string());

    let out = Command::new(&ffmpeg)
        .args(&args)
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .output()
        .await
        .map_err(|e| format!("Metadata yazımı başarısız: {e}"))?;

    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(format!("FFmpeg metadata yazım hatası: {err}"));
    }
    Ok(output_path.to_string())
}

pub async fn search_metadata_online(query: &str, entity: &str) -> Result<Vec<OnlineMetadataMatch>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Err("Arama sorgusu boş olamaz.".to_string());
    }

    let safe_entity = match entity {
        "tvEpisode" | "musicTrack" | "movie" => entity,
        _ => "movie",
    };

    let client = reqwest::Client::builder()
        .https_only(true)
        .build()
        .map_err(|e| format!("HTTPS istemcisi başlatılamadı: {e}"))?;

    let resp = client
        .get("https://itunes.apple.com/search")
        .query(&[
            ("term", trimmed),
            ("entity", safe_entity),
            ("country", "TR"),
            ("limit", "12"),
        ])
        .send()
        .await
        .map_err(|e| format!("iTunes Store HTTPS sorgusu başarısız: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("iTunes Store HTTP {} döndürdü.", resp.status()));
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("iTunes Store yanıtı çözümlenemedi: {e}"))?;

    let mut matches = Vec::new();
    if let Some(arr) = json.get("results").and_then(|v| v.as_array()) {
        for item in arr {
            let title = item
                .get("trackName")
                .or_else(|| item.get("collectionName"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            if title.is_empty() {
                continue;
            }
            let artist = item.get("artistName").and_then(|v| v.as_str()).map(str::to_string);
            let album = item.get("collectionName").and_then(|v| v.as_str()).map(str::to_string);
            let genre = item.get("primaryGenreName").and_then(|v| v.as_str()).map(str::to_string);
            let release_year = item
                .get("releaseDate")
                .and_then(|v| v.as_str())
                .and_then(|s| s.get(0..4))
                .map(str::to_string);
            let description = item
                .get("longDescription")
                .or_else(|| item.get("shortDescription"))
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let artwork_url = item
                .get("artworkUrl100")
                .and_then(|v| v.as_str())
                .map(|s| s.replace("100x100bb", "300x300bb"));
            matches.push(OnlineMetadataMatch {
                title,
                artist,
                album,
                genre,
                release_year,
                description,
                artwork_url,
            });
        }
    }
    Ok(matches)
}
