use crate::native_bridge::{emit_progress, find_binary, AppState};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Stdio;
use tauri::AppHandle;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadFormatItem {
    pub format_id: String,
    pub ext: String,
    pub resolution: String,
    pub vcodec: String,
    pub acodec: String,
    pub filesize_approx: Option<u64>,
    pub format_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadInspectResult {
    pub title: String,
    pub uploader: Option<String>,
    pub duration_seconds: Option<f64>,
    pub thumbnail: Option<String>,
    pub webpage_url: String,
    pub is_playlist: bool,
    pub playlist_count: usize,
    pub formats: Vec<DownloadFormatItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadStartRequest {
    pub url: String,
    pub output_dir: String,
    pub format_id: Option<String>,
    pub audio_only: bool,
    pub proxy: Option<String>,
}

pub fn validate_media_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("Geçersiz URL: Yalnızca http:// veya https:// adresleri desteklenir.".to_string());
    }
    if trimmed.contains('\n') || trimmed.contains('\r') {
        return Err("URL içinde geçersiz satır sonu karakteri var.".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn default_downloads_dir() -> PathBuf {
    let base = dirs::download_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("/tmp"));
    base.join("VideoSPRO")
}

pub async fn inspect_url(url: &str, proxy: Option<String>) -> Result<DownloadInspectResult, String> {
    let clean_url = validate_media_url(url)?;
    let yt_dlp = find_binary("yt-dlp")
        .ok_or_else(|| "yt-dlp bulunamadı. Lütfen `brew install yt-dlp` ile kurun.".to_string())?;

    let mut args = vec![
        "--dump-single-json".to_string(),
        "--no-warnings".to_string(),
        "--flat-playlist".to_string(),
    ];
    if let Some(p) = proxy.filter(|s| !s.trim().is_empty()) {
        args.push("--proxy".into());
        args.push(p);
    }
    args.push(clean_url.clone());

    let out = Command::new(&yt_dlp)
        .args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .await
        .map_err(|e| format!("yt-dlp çalıştırılamadı: {e}"))?;

    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(format!("Bağlantı analiz edilemedi: {err}"));
    }

    let val: serde_json::Value = serde_json::from_slice(&out.stdout)
        .map_err(|e| format!("yt-dlp JSON çıktısı okunamadı: {e}"))?;

    let title = val
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("Adsız Medya")
        .to_string();
    let uploader = val.get("uploader").and_then(|v| v.as_str()).map(str::to_string);
    let duration_seconds = val.get("duration").and_then(|v| v.as_f64());
    let thumbnail = val.get("thumbnail").and_then(|v| v.as_str()).map(str::to_string);
    let entries = val.get("entries").and_then(|v| v.as_array());
    let is_playlist = entries.is_some();
    let playlist_count = entries.map(|a| a.len()).unwrap_or(0);

    let mut formats = Vec::new();
    if let Some(arr) = val.get("formats").and_then(|v| v.as_array()) {
        for f in arr.iter().rev() {
            let format_id = f.get("format_id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let ext = f.get("ext").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let resolution = f
                .get("resolution")
                .and_then(|v| v.as_str())
                .unwrap_or("ses/bilinmiyor")
                .to_string();
            let vcodec = f.get("vcodec").and_then(|v| v.as_str()).unwrap_or("none").to_string();
            let acodec = f.get("acodec").and_then(|v| v.as_str()).unwrap_or("none").to_string();
            let filesize_approx = f
                .get("filesize")
                .or_else(|| f.get("filesize_approx"))
                .and_then(|v| v.as_u64());
            let format_note = f
                .get("format_note")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            if !format_id.is_empty() {
                formats.push(DownloadFormatItem {
                    format_id,
                    ext,
                    resolution,
                    vcodec,
                    acodec,
                    filesize_approx,
                    format_note,
                });
            }
            if formats.len() >= 24 {
                break;
            }
        }
    }

    Ok(DownloadInspectResult {
        title,
        uploader,
        duration_seconds,
        thumbnail,
        webpage_url: clean_url,
        is_playlist,
        playlist_count,
        formats,
    })
}

pub async fn start_download(
    app: Option<&AppHandle>,
    state: &AppState,
    job_id: String,
    req: DownloadStartRequest,
) -> Result<String, String> {
    let clean_url = validate_media_url(&req.url)?;
    let yt_dlp = find_binary("yt-dlp")
        .ok_or_else(|| "yt-dlp bulunamadı.".to_string())?;

    let out_dir = if req.output_dir.trim().is_empty() {
        default_downloads_dir()
    } else {
        PathBuf::from(&req.output_dir)
    };
    std::fs::create_dir_all(&out_dir).map_err(|e| format!("İndirme klasörü oluşturulamadı: {e}"))?;
    let template = out_dir.join("%(title).120B [%(id)s].%(ext)s");

    let mut args = vec![
        "--newline".to_string(),
        "--no-warnings".to_string(),
        "-o".to_string(),
        template.display().to_string(),
    ];

    if let Some(ffmpeg) = find_binary("ffmpeg") {
        args.push("--ffmpeg-location".into());
        args.push(ffmpeg.display().to_string());
    }
    if req.audio_only {
        args.push("-x".into());
        args.push("--audio-format".into());
        args.push("m4a".into());
    } else if let Some(fid) = req.format_id.filter(|s| !s.trim().is_empty()) {
        args.push("-f".into());
        args.push(format!("{fid}+bestaudio/best"));
        args.push("--merge-output-format".into());
        args.push("mp4".into());
    } else {
        args.push("-f".into());
        args.push("bv*+ba/b".into());
        args.push("--merge-output-format".into());
        args.push("mp4".into());
    }
    if let Some(p) = req.proxy.filter(|s| !s.trim().is_empty()) {
        args.push("--proxy".into());
        args.push(p);
    }
    args.push(clean_url.clone());

    state
        .push_log(app, "info", "downloader", format!("İndirme başlatıldı: {clean_url}"))
        .await;
    emit_progress(app, &job_id, "downloader", "running", 1.0, "İndirme başlatılıyor...", None);

    let mut child = Command::new(&yt_dlp)
        .args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("yt-dlp başlatılamadı: {e}"))?;

    if let Some(pid) = child.id() {
        state.register_child(&job_id, pid, "downloader", false).await;
    }

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "yt-dlp akışı alınamadı.".to_string())?;
    let mut lines = BufReader::new(stdout).lines();
    let mut last_dest: Option<String> = None;

    while let Ok(Some(line)) = lines.next_line().await {
        if let Some(path_part) = line.strip_prefix("[download] Destination: ") {
            last_dest = Some(path_part.trim().to_string());
        } else if let Some(merge_part) = line.strip_prefix("[Merger] Merging formats into \"") {
            last_dest = Some(merge_part.trim_end_matches('"').to_string());
        } else if line.contains("[download]") && line.contains('%') {
            if let Some(pct) = parse_ytdlp_percent(&line) {
                emit_progress(
                    app,
                    &job_id,
                    "downloader",
                    "running",
                    pct,
                    format!("İndiriliyor: %{pct:.1}"),
                    last_dest.clone(),
                );
            }
        }
    }

    let out = child
        .wait_with_output()
        .await
        .map_err(|e| format!("yt-dlp beklenirken hata: {e}"))?;
    state.unregister_child(&job_id).await;

    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let msg = format!("İndirme başarısız: {err}");
        emit_progress(app, &job_id, "downloader", "failed", 0.0, msg.clone(), None);
        state.push_log(app, "error", "downloader", msg.clone()).await;
        return Err(msg);
    }

    let result_path = last_dest.unwrap_or_else(|| out_dir.display().to_string());
    emit_progress(
        app,
        &job_id,
        "downloader",
        "completed",
        100.0,
        "Medya indirme tamamlandı.",
        Some(result_path.clone()),
    );
    state
        .push_log(app, "success", "downloader", format!("İndirme tamamlandı: {result_path}"))
        .await;
    Ok(result_path)
}

fn parse_ytdlp_percent(line: &str) -> Option<f64> {
    for tok in line.split_whitespace() {
        if let Some(num) = tok.strip_suffix('%') {
            if let Ok(pct) = num.parse::<f64>() {
                return Some(pct.clamp(0.0, 99.9));
            }
        }
    }
    None
}
