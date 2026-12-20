use crate::native_bridge::{
    emit_progress, emit_progress_with_telemetry, find_binary, stream_native_jsonl, AppState,
};
use crate::presets::{find_preset, ConversionPreset};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::process::Stdio;
use tauri::AppHandle;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaProbeResult {
    pub path: String,
    pub format_name: String,
    pub duration_seconds: f64,
    pub size_bytes: u64,
    pub bit_rate: Option<u64>,
    pub video_codec: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub fps: Option<f64>,
    pub audio_codec: Option<String>,
    pub sample_rate: Option<u32>,
    pub channels: Option<u32>,
    pub tags: HashMap<String, String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConvertRequest {
    pub input_path: String,
    pub output_path: String,
    pub preset_id: String,
    pub use_videotoolbox: bool,
    pub use_swift_native_vt: bool,
    pub target_width: Option<u32>,
    pub target_height: Option<u32>,
    pub bitrate_kbps: Option<u32>,
    pub crf: Option<u8>,
    pub start_seconds: Option<f64>,
    pub end_seconds: Option<f64>,
    pub subtitle_path: Option<String>,
    #[serde(default)]
    pub auto_copy: bool,
    #[serde(default)]
    pub target_size_mb: Option<f64>,
    #[serde(default = "default_true")]
    pub use_level3_gpu_scale: bool,
}

pub fn calculate_target_bitrate_kbps(target_size_mb: f64, duration_seconds: f64, audio_kbps: u32) -> u32 {
    let raw = (target_size_mb * 8192.0) / duration_seconds.max(0.5) - audio_kbps as f64;
    raw.clamp(250.0, 80_000.0).round() as u32
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConvertResult {
    pub job_id: String,
    pub output_path: String,
    pub elapsed_ms: u128,
}

pub async fn probe_media(path: &str) -> Result<MediaProbeResult, String> {
    if !Path::new(path).is_file() {
        return Err(format!("Medya dosyası bulunamadı: {path}"));
    }

    let ffprobe = find_binary("ffprobe")
        .ok_or_else(|| "ffprobe ikilisi bulunamadı. Lütfen FFmpeg kurulumunu kontrol edin.".to_string())?;

    let output = Command::new(&ffprobe)
        .args([
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            path,
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .await
        .map_err(|e| format!("ffprobe çalıştırılamadı: {e}"))?;

    if !output.status.success() {
        return Err("ffprobe medya dosyasını çözümleyemedi.".to_string());
    }

    let json: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|e| format!("ffprobe JSON hatası: {e}"))?;

    let format = json.get("format").cloned().unwrap_or(serde_json::Value::Null);
    let duration_seconds = format
        .get("duration")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or(0.0);
    let size_bytes = format
        .get("size")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);
    let bit_rate = format
        .get("bit_rate")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse::<u64>().ok());
    let format_name = format
        .get("format_name")
        .and_then(|v| v.as_str())
        .unwrap_or("bilinmiyor")
        .to_string();

    let mut tags = HashMap::new();
    if let Some(obj) = format.get("tags").and_then(|v| v.as_object()) {
        for (k, v) in obj {
            if let Some(s) = v.as_str() {
                tags.insert(k.clone(), s.to_string());
            }
        }
    }

    let mut video_codec = None;
    let mut width = None;
    let mut height = None;
    let mut fps = None;
    let mut audio_codec = None;
    let mut sample_rate = None;
    let mut channels = None;

    if let Some(streams) = json.get("streams").and_then(|v| v.as_array()) {
        for st in streams {
            let codec_type = st.get("codec_type").and_then(|v| v.as_str()).unwrap_or("");
            if codec_type == "video" && video_codec.is_none() {
                video_codec = st.get("codec_name").and_then(|v| v.as_str()).map(str::to_string);
                width = st.get("width").and_then(|v| v.as_u64()).map(|n| n as u32);
                height = st.get("height").and_then(|v| v.as_u64()).map(|n| n as u32);
                fps = st
                    .get("avg_frame_rate")
                    .and_then(|v| v.as_str())
                    .and_then(parse_fraction);
            } else if codec_type == "audio" && audio_codec.is_none() {
                audio_codec = st.get("codec_name").and_then(|v| v.as_str()).map(str::to_string);
                sample_rate = st
                    .get("sample_rate")
                    .and_then(|v| v.as_str())
                    .and_then(|s| s.parse::<u32>().ok());
                channels = st.get("channels").and_then(|v| v.as_u64()).map(|n| n as u32);
            }
        }
    }

    Ok(MediaProbeResult {
        path: path.to_string(),
        format_name,
        duration_seconds,
        size_bytes,
        bit_rate,
        video_codec,
        width,
        height,
        fps,
        audio_codec,
        sample_rate,
        channels,
        tags,
    })
}

fn parse_fraction(s: &str) -> Option<f64> {
    let mut parts = s.split('/');
    let num = parts.next()?.parse::<f64>().ok()?;
    let den = parts.next().unwrap_or("1").parse::<f64>().ok()?;
    if den == 0.0 {
        None
    } else {
        Some((num / den * 100.0).round() / 100.0)
    }
}

#[allow(dead_code)]
pub fn build_ffmpeg_args(req: &ConvertRequest, preset: &ConversionPreset) -> Result<Vec<String>, String> {
    build_ffmpeg_args_with_options(req, preset, false, false)
}

pub fn build_ffmpeg_args_with_options(
    req: &ConvertRequest,
    preset: &ConversionPreset,
    use_scale_vt: bool,
    soft_sub: bool,
) -> Result<Vec<String>, String> {
    if req.input_path.trim().is_empty() || req.output_path.trim().is_empty() {
        return Err("Girdi ve çıktı yolları boş olamaz.".to_string());
    }
    if req.input_path == req.output_path {
        return Err("Çıktı dosya yolu girdi dosyasıyla aynı olamaz.".to_string());
    }

    let is_auto_copy = req.auto_copy || preset.video_codec == "copy";
    if is_auto_copy {
        let mut args = vec!["-y".to_string(), "-hide_banner".to_string()];
        if let Some(ss) = req.start_seconds {
            if ss > 0.0 {
                args.push("-ss".into());
                args.push(format!("{ss:.3}"));
            }
        }
        if let Some(to) = req.end_seconds {
            if to > 0.0 {
                args.push("-to".into());
                args.push(format!("{to:.3}"));
            }
        }
        args.extend([
            "-i".to_string(),
            req.input_path.clone(),
            "-c:v".to_string(),
            "copy".to_string(),
            "-c:a".to_string(),
            "copy".to_string(),
        ]);
        let ext = Path::new(&req.output_path)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or(&preset.extension)
            .to_ascii_lowercase();
        if matches!(ext.as_str(), "mp4" | "mov" | "m4a") {
            args.extend(["-movflags".into(), "+faststart".into()]);
        }
        args.extend(["-progress".into(), "pipe:1".into(), "-nostats".into(), req.output_path.clone()]);
        return Ok(args);
    }

    let sub_trimmed = req
        .subtitle_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let has_scale = matches!((req.target_width, req.target_height), (Some(w), Some(h)) if w > 0 && h > 0);
    let can_scale_vt = use_scale_vt
        && req.use_videotoolbox
        && preset.supports_videotoolbox
        && preset.video_codec != "none"
        && preset.video_codec != "gif"
        && has_scale
        && (sub_trimmed.is_none() || soft_sub);

    let mut vfilters: Vec<String> = Vec::new();
    if preset.video_codec != "none" && preset.video_codec != "gif" {
        if let (Some(w), Some(h)) = (req.target_width, req.target_height) {
            if w > 0 && h > 0 {
                let ew = w & !1;
                let eh = h & !1;
                if can_scale_vt {
                    vfilters.push(format!("scale_vt=w={ew}:h={eh}"));
                } else {
                    vfilters.push(format!("scale={ew}:{eh}:flags=lanczos"));
                }
            }
        }
        if let Some(trimmed) = sub_trimmed {
            if !soft_sub {
                let escaped = trimmed.replace('\\', "\\\\").replace(':', "\\:").replace('\'', "\\'");
                vfilters.push(format!("subtitles=filename='{escaped}'"));
            }
        }
    }

    let mut args = vec!["-y".to_string(), "-hide_banner".to_string()];

    if req.use_videotoolbox
        && preset.supports_videotoolbox
        && preset.video_codec != "none"
        && preset.video_codec != "gif"
    {
        if can_scale_vt {
            args.extend([
                "-hwaccel".into(),
                "videotoolbox".into(),
                "-hwaccel_output_format".into(),
                "videotoolbox_vld".into(),
            ]);
        } else if vfilters.is_empty() {
            args.push("-hwaccel".into());
            args.push("videotoolbox".into());
        }
    }

    if let Some(ss) = req.start_seconds {
        if ss > 0.0 {
            args.push("-ss".into());
            args.push(format!("{ss:.3}"));
        }
    }
    if let Some(to) = req.end_seconds {
        if to > 0.0 {
            args.push("-to".into());
            args.push(format!("{to:.3}"));
        }
    }

    args.push("-i".into());
    args.push(req.input_path.clone());

    if soft_sub {
        if let Some(trimmed) = sub_trimmed {
            args.push("-i".into());
            args.push(trimmed.to_string());
            args.extend(["-map".into(), "0:v?".into(), "-map".into(), "0:a?".into(), "-map".into(), "1:0".into()]);
            let sub_codec = if preset.extension == "mkv" { "srt" } else { "mov_text" };
            args.extend(["-c:s".into(), sub_codec.into()]);
        }
    }

    if preset.video_codec == "none" {
        args.push("-vn".into());
    } else if preset.video_codec == "gif" {
        let scale_expr = match (req.target_width, req.target_height) {
            (Some(w), _) if w > 0 => format!("scale={w}:-1:flags=lanczos,"),
            _ => "scale=640:-1:flags=lanczos,".to_string(),
        };
        args.push("-vf".into());
        args.push(format!(
            "fps=15,{scale_expr}split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse"
        ));
    } else {
        let vcodec = if req.use_videotoolbox && preset.id == "web_compress_1080p" {
            "h264_videotoolbox"
        } else if !req.use_videotoolbox {
            match preset.video_codec.as_str() {
                "hevc_videotoolbox" => "libx265",
                "h264_videotoolbox" => "libx264",
                other => other,
            }
        } else {
            preset.video_codec.as_str()
        };
        args.push("-c:v".into());
        args.push(vcodec.to_string());

        match vcodec {
            "hevc_videotoolbox" => {
                args.push("-pix_fmt".into());
                args.push("p010le".into());
                args.push("-profile:v".into());
                args.push("main10".into());
                args.push("-tag:v".into());
                args.push("hvc1".into());
                args.push("-allow_sw".into());
                args.push("1".into());
            }
            "h264_videotoolbox" => {
                args.push("-pix_fmt".into());
                args.push("yuv420p".into());
                args.push("-allow_sw".into());
                args.push("1".into());
            }
            "libx265" => {
                args.push("-pix_fmt".into());
                args.push("yuv420p".into());
                args.push("-tag:v".into());
                args.push("hvc1".into());
                args.push("-preset".into());
                args.push("fast".into());
            }
            "libx264" => {
                args.push("-pix_fmt".into());
                args.push("yuv420p".into());
            }
            "prores_ks" => {
                args.push("-profile:v".into());
                args.push("2".into());
            }
            _ => {}
        }

        if !vfilters.is_empty() {
            args.push("-vf".into());
            args.push(vfilters.join(","));
        }

        if let Some(kbps) = req.bitrate_kbps.or(preset.default_bitrate_kbps) {
            args.push("-b:v".into());
            args.push(format!("{kbps}k"));
        } else if let Some(crf) = req.crf.or(preset.default_crf) {
            if !vcodec.ends_with("_videotoolbox") && vcodec != "prores_ks" {
                args.push("-crf".into());
                args.push(crf.to_string());
            } else if vcodec.ends_with("_videotoolbox") {
                args.push("-q:v".into());
                args.push("65".into());
            }
        }
    }

    if preset.audio_codec == "none" {
        args.push("-an".into());
    } else {
        args.push("-c:a".into());
        args.push(preset.audio_codec.clone());
        if preset.audio_codec == "aac" || preset.audio_codec == "libmp3lame" || preset.audio_codec == "libopus" {
            let akbps = if preset.video_codec == "none" {
                req.bitrate_kbps.or(preset.default_bitrate_kbps).unwrap_or(256)
            } else {
                192
            };
            args.push("-b:a".into());
            args.push(format!("{akbps}k"));
        }
    }

    if preset.extension == "mp4" || preset.extension == "mov" || preset.extension == "m4a" {
        args.push("-movflags".into());
        args.push("+faststart".into());
    }

    args.push("-progress".into());
    args.push("pipe:1".into());
    args.push("-nostats".into());
    args.push(req.output_path.clone());
    Ok(args)
}

pub async fn run_convert_job(
    app: Option<&AppHandle>,
    state: &AppState,
    job_id: String,
    req: ConvertRequest,
) -> Result<ConvertResult, String> {
    let start_ts = std::time::Instant::now();
    let preset = find_preset(&req.preset_id)
        .ok_or_else(|| format!("Bilinmeyen dönüştürme profili: {}", req.preset_id))?;

    if !Path::new(&req.input_path).is_file() {
        return Err(format!("Girdi dosyası bulunamadı: {}", req.input_path));
    }
    if let Some(parent) = Path::new(&req.output_path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }

    let probe = probe_media(&req.input_path).await?;
    let total_dur = match (req.start_seconds, req.end_seconds) {
        (Some(s), Some(e)) if e > s => e - s,
        (Some(s), None) if probe.duration_seconds > s => probe.duration_seconds - s,
        _ => probe.duration_seconds.max(0.1),
    };

    let mut effective_req = req.clone();
    if let Some(target_mb) = req.target_size_mb {
        if target_mb > 0.5 && !req.auto_copy && preset.video_codec != "copy" && preset.video_codec != "none" {
            let audio_kbps = if preset.audio_codec == "none" { 0 } else { 192 };
            let calc_kbps = calculate_target_bitrate_kbps(target_mb, total_dur, audio_kbps);
            effective_req.bitrate_kbps = Some(calc_kbps);
            state
                .push_log(
                    app,
                    "info",
                    "converter",
                    format!("Hedef boyut {target_mb:.1} MB → hesaplanan video bitrate: {calc_kbps} kbps"),
                )
                .await;
        }
    }
    let req = effective_req;

    state
        .push_log(
            app,
            "info",
            "converter",
            format!("Dönüştürme başlatıldı: {} → {}", preset.name, req.output_path),
        )
        .await;
    emit_progress(app, &job_id, "converter", "running", 1.0, "Dönüştürme hazırlanıyor...", None);

    // Optional native Swift VideoToolbox direct path
    if req.use_swift_native_vt
        && matches!(req.preset_id.as_str(), "hevc_10bit_vt" | "h264_vt" | "prores_422")
        && req.subtitle_path.as_deref().unwrap_or("").is_empty()
    {
        let codec_flag = match req.preset_id.as_str() {
            "h264_vt" => "h264",
            "prores_422" => "prores",
            _ => "hevc",
        };
        let mut swift_args = vec![
            "transcode".to_string(),
            "--input".to_string(),
            req.input_path.clone(),
            "--output".to_string(),
            req.output_path.clone(),
            "--codec".to_string(),
            codec_flag.to_string(),
        ];
        if let Some(kbps) = req.bitrate_kbps.or(preset.default_bitrate_kbps) {
            swift_args.push("--bitrate".into());
            swift_args.push(kbps.to_string());
        }
        if let (Some(w), Some(h)) = (req.target_width, req.target_height) {
            swift_args.push("--width".into());
            swift_args.push(w.to_string());
            swift_args.push("--height".into());
            swift_args.push(h.to_string());
        }
        if let Some(s) = req.start_seconds {
            swift_args.push("--start".into());
            swift_args.push(format!("{s:.3}"));
        }
        if let Some(e) = req.end_seconds {
            swift_args.push("--end".into());
            swift_args.push(format!("{e:.3}"));
        }
        let _: serde_json::Value =
            stream_native_jsonl(app, state, &job_id, "converter", &swift_args).await?;
        let elapsed_ms = start_ts.elapsed().as_millis();
        emit_progress(
            app,
            &job_id,
            "converter",
            "completed",
            100.0,
            "Native VideoToolbox dönüştürme tamamlandı.",
            Some(req.output_path.clone()),
        );
        state
            .push_log(app, "success", "converter", format!("Tamamlandı ({elapsed_ms} ms): {}", req.output_path))
            .await;
        return Ok(ConvertResult {
            job_id,
            output_path: req.output_path,
            elapsed_ms,
        });
    }

    let has_scale_vt = req.use_level3_gpu_scale
        && req.use_videotoolbox
        && preset.supports_videotoolbox
        && matches!((req.target_width, req.target_height), (Some(w), Some(h)) if w > 0 && h > 0)
        && ffmpeg_has_filter("scale_vt").await;
    let needs_soft_sub = req
        .subtitle_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .is_some()
        && !ffmpeg_has_filter("subtitles").await;

    if needs_soft_sub {
        state
            .push_log(
                app,
                "warn",
                "converter",
                "FFmpeg derlemesinde libass/subtitles filtresi yok; altyazı kayıpsız yumuşak akış (mov_text/srt) olarak gömülüyor.",
            )
            .await;
    }

    let is_auto_copy = req.auto_copy || preset.video_codec == "copy";
    let args = build_ffmpeg_args_with_options(&req, &preset, has_scale_vt, needs_soft_sub)?;
    if !is_auto_copy && req.use_videotoolbox && preset.supports_videotoolbox {
        if let Err(err) = run_ffmpeg_attempt(app, state, &job_id, "converter", &args, total_dur, false).await {
            if has_scale_vt {
                state
                    .push_log(
                        app,
                        "warn",
                        "converter",
                        format!("Level-3 scale_vt kullanılamadı ({err}); standart VideoToolbox ölçekleyici deneniyor..."),
                    )
                    .await;
                let vt_cpu_scale_args = build_ffmpeg_args_with_options(&req, &preset, false, needs_soft_sub)?;
                if let Err(err2) = run_ffmpeg_attempt(app, state, &job_id, "converter", &vt_cpu_scale_args, total_dur, false).await {
                    state
                        .push_log(
                            app,
                            "warn",
                            "converter",
                            format!("VideoToolbox kullanılamadı ({err2}); otomatik yazılım kodlayıcıya geçiliyor..."),
                        )
                        .await;
                    let mut fallback_req = req.clone();
                    fallback_req.use_videotoolbox = false;
                    let fb_args = build_ffmpeg_args_with_options(&fallback_req, &preset, false, needs_soft_sub)?;
                    run_ffmpeg_with_progress(app, state, &job_id, "converter", &fb_args, total_dur).await?;
                }
            } else {
                state
                    .push_log(
                        app,
                        "warn",
                        "converter",
                        format!("VideoToolbox kullanılamadı ({err}); otomatik yazılım kodlayıcıya geçiliyor..."),
                    )
                    .await;
                let mut fallback_req = req.clone();
                fallback_req.use_videotoolbox = false;
                let fb_args = build_ffmpeg_args_with_options(&fallback_req, &preset, false, needs_soft_sub)?;
                run_ffmpeg_with_progress(app, state, &job_id, "converter", &fb_args, total_dur).await?;
            }
        }
    } else {
        run_ffmpeg_with_progress(app, state, &job_id, "converter", &args, total_dur).await?;
    }

    let elapsed_ms = start_ts.elapsed().as_millis();
    emit_progress(
        app,
        &job_id,
        "converter",
        "completed",
        100.0,
        "Dönüştürme başarıyla tamamlandı.",
        Some(req.output_path.clone()),
    );
    state
        .push_log(app, "success", "converter", format!("Tamamlandı ({elapsed_ms} ms): {}", req.output_path))
        .await;

    Ok(ConvertResult {
        job_id,
        output_path: req.output_path,
        elapsed_ms,
    })
}

pub async fn run_ffmpeg_with_progress(
    app: Option<&AppHandle>,
    state: &AppState,
    job_id: &str,
    module: &str,
    args: &[String],
    total_dur_sec: f64,
) -> Result<(), String> {
    run_ffmpeg_attempt(app, state, job_id, module, args, total_dur_sec, true).await
}

pub async fn run_ffmpeg_attempt(
    app: Option<&AppHandle>,
    state: &AppState,
    job_id: &str,
    module: &str,
    args: &[String],
    total_dur_sec: f64,
    emit_failure_event: bool,
) -> Result<(), String> {
    let ffmpeg = find_binary("ffmpeg")
        .ok_or_else(|| "ffmpeg ikilisi bulunamadı.".to_string())?;

    let mut child = Command::new(&ffmpeg)
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("ffmpeg başlatılamadı: {e}"))?;

    if let Some(pid) = child.id() {
        state.register_child(job_id, pid, module, false).await;
    }

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "ffmpeg ilerleme akışı alınamadı.".to_string())?;
    let mut lines = BufReader::new(stdout).lines();

    let mut last_fps: Option<f64> = None;
    let mut last_speed: Option<String> = None;
    let mut last_bitrate: Option<String> = None;

    while let Ok(Some(line)) = lines.next_line().await {
        if let Some(v) = line.strip_prefix("fps=") {
            if let Ok(parsed) = v.trim().parse::<f64>() {
                if parsed > 0.0 {
                    last_fps = Some(parsed);
                }
            }
        } else if let Some(v) = line.strip_prefix("speed=") {
            let trimmed = v.trim();
            if !trimmed.is_empty() && trimmed != "N/A" {
                last_speed = Some(trimmed.to_string());
            }
        } else if let Some(v) = line.strip_prefix("bitrate=") {
            let trimmed = v.trim();
            if !trimmed.is_empty() && trimmed != "N/A" {
                last_bitrate = Some(trimmed.to_string());
            }
        } else if let Some(us_str) = line.strip_prefix("out_time_us=") {
            if let Ok(us) = us_str.trim().parse::<f64>() {
                let sec = us / 1_000_000.0;
                let pct = ((sec / total_dur_sec.max(0.1)) * 100.0).clamp(0.0, 99.5);
                emit_progress_with_telemetry(
                    app,
                    job_id,
                    module,
                    "running",
                    pct,
                    format!("İşleniyor: %{pct:.1}"),
                    None,
                    last_fps,
                    last_speed.clone(),
                    last_bitrate.clone(),
                );
            }
        }
    }

    let out = child
        .wait_with_output()
        .await
        .map_err(|e| format!("ffmpeg beklenirken hata: {e}"))?;
    state.unregister_child(job_id).await;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        let tail: String = stderr
            .lines()
            .filter(|l| !l.trim().is_empty())
            .rev()
            .take(15)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join(" | ");
        let msg = format!("FFmpeg işlemi başarısız oldu: {tail}");
        if emit_failure_event {
            emit_progress(app, job_id, module, "failed", 0.0, msg.clone(), None);
            state.push_log(app, "error", module, msg.clone()).await;
        }
        return Err(msg);
    }

    Ok(())
}

pub async fn ffmpeg_has_filter(filter_name: &str) -> bool {
    let Some(ffmpeg) = find_binary("ffmpeg") else {
        return false;
    };
    let Ok(out) = Command::new(&ffmpeg)
        .args(["-hide_banner", "-filters"])
        .output()
        .await
    else {
        return false;
    };
    if !out.status.success() {
        return false;
    }
    let stdout = String::from_utf8_lossy(&out.stdout);
    stdout
        .lines()
        .any(|line| line.split_whitespace().nth(1) == Some(filter_name))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ffmpeg_args_enforce_no_shell_and_videotoolbox() {
        let preset = find_preset("hevc_10bit_vt").unwrap();
        let req_with_scale = ConvertRequest {
            input_path: "/tmp/in file.mp4".into(),
            output_path: "/tmp/out file.mp4".into(),
            preset_id: "hevc_10bit_vt".into(),
            use_videotoolbox: true,
            use_swift_native_vt: false,
            target_width: Some(1920),
            target_height: Some(1080),
            bitrate_kbps: Some(6000),
            crf: None,
            start_seconds: Some(1.5),
            end_seconds: Some(10.0),
            subtitle_path: None,
            auto_copy: false,
            target_size_mb: None,
            use_level3_gpu_scale: true,
        };
        let args = build_ffmpeg_args(&req_with_scale, &preset).unwrap();
        assert!(!args.contains(&"-hwaccel".to_string()));
        assert!(args.contains(&"hevc_videotoolbox".to_string()));
        assert!(args.windows(2).any(|w| w == ["-pix_fmt", "p010le"]));
        assert!(args.windows(2).any(|w| w == ["-profile:v", "main10"]));
        assert!(args.windows(2).any(|w| w == ["-tag:v", "hvc1"]));
        assert!(args.windows(2).any(|w| w == ["-allow_sw", "1"]));
        assert_eq!(args.last().unwrap(), "/tmp/out file.mp4");

        let mut req_no_filters = req_with_scale;
        req_no_filters.target_width = None;
        req_no_filters.target_height = None;
        let args_no_filters = build_ffmpeg_args(&req_no_filters, &preset).unwrap();
        assert!(args_no_filters.windows(2).any(|w| w == ["-hwaccel", "videotoolbox"]));
    }

    #[test]
    fn ffmpeg_args_switch_to_software_when_videotoolbox_disabled() {
        let preset = find_preset("hevc_10bit_vt").unwrap();
        let req = ConvertRequest {
            input_path: "/tmp/in.mp4".into(),
            output_path: "/tmp/out.mp4".into(),
            preset_id: "hevc_10bit_vt".into(),
            use_videotoolbox: false,
            use_swift_native_vt: false,
            target_width: None,
            target_height: None,
            bitrate_kbps: Some(5000),
            crf: None,
            start_seconds: None,
            end_seconds: None,
            subtitle_path: None,
            auto_copy: false,
            target_size_mb: None,
            use_level3_gpu_scale: true,
        };
        let args = build_ffmpeg_args(&req, &preset).unwrap();
        assert!(!args.contains(&"-hwaccel".to_string()));
        assert!(args.contains(&"libx265".to_string()));
        assert!(args.windows(2).any(|w| w == ["-pix_fmt", "yuv420p"]));
        assert!(args.windows(2).any(|w| w == ["-tag:v", "hvc1"]));
    }

    #[tokio::test]
    async fn real_ffmpeg_hevc_10bit_vt_roundtrip() {
        let Some(ffmpeg) = find_binary("ffmpeg") else {
            panic!("ffmpeg must be installed for integration verification");
        };
        let dir = std::env::temp_dir().join("videospro_test_hevc_conv");
        let _ = std::fs::create_dir_all(&dir);
        let in_mp4 = dir.join("sample_8bit_in.mp4");
        let out_mp4 = dir.join("sample_hevc_out.mp4");
        let _ = std::fs::remove_file(&in_mp4);
        let _ = std::fs::remove_file(&out_mp4);

        let status = Command::new(&ffmpeg)
            .args([
                "-y",
                "-f",
                "lavfi",
                "-i",
                "testsrc=duration=1.0:size=320x180:rate=30",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=1.0",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                in_mp4.to_str().unwrap(),
            ])
            .status()
            .await
            .unwrap();
        assert!(status.success(), "Failed generating synthetic 8-bit sample MP4");

        let state = AppState::default();
        let req = ConvertRequest {
            input_path: in_mp4.to_string_lossy().to_string(),
            output_path: out_mp4.to_string_lossy().to_string(),
            preset_id: "hevc_10bit_vt".into(),
            use_videotoolbox: true,
            use_swift_native_vt: false,
            target_width: Some(640),
            target_height: Some(360),
            bitrate_kbps: Some(2500),
            crf: None,
            start_seconds: None,
            end_seconds: None,
            subtitle_path: None,
            auto_copy: false,
            target_size_mb: None,
            use_level3_gpu_scale: true,
        };
        let res = run_convert_job(None, &state, "test-hevc-job".into(), req).await.unwrap();
        assert!(Path::new(&res.output_path).is_file());
        let out_probe = probe_media(&res.output_path).await.unwrap();
        assert_eq!(out_probe.width, Some(640));
        assert_eq!(out_probe.height, Some(360));
        assert_eq!(out_probe.video_codec.as_deref(), Some("hevc"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn real_ffmpeg_probe_and_transcode_roundtrip() {
        let Some(ffmpeg) = find_binary("ffmpeg") else {
            panic!("ffmpeg must be installed for integration verification");
        };
        let dir = std::env::temp_dir().join("videospro_test_conv");
        let _ = std::fs::create_dir_all(&dir);
        let in_mp4 = dir.join("sample_in.mp4");
        let out_mp4 = dir.join("sample_out.mp4");
        let _ = std::fs::remove_file(&in_mp4);
        let _ = std::fs::remove_file(&out_mp4);

        let status = Command::new(&ffmpeg)
            .args([
                "-y",
                "-f",
                "lavfi",
                "-i",
                "testsrc=duration=1.5:size=640x360:rate=30",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=1.5",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                in_mp4.to_str().unwrap(),
            ])
            .status()
            .await
            .unwrap();
        assert!(status.success(), "Failed generating synthetic sample MP4");

        let probe = probe_media(in_mp4.to_str().unwrap()).await.unwrap();
        assert_eq!(probe.width, Some(640));
        assert_eq!(probe.height, Some(360));
        assert!(probe.duration_seconds >= 1.0);

        let state = AppState::default();
        let req = ConvertRequest {
            input_path: in_mp4.to_string_lossy().to_string(),
            output_path: out_mp4.to_string_lossy().to_string(),
            preset_id: "h264_vt".into(),
            use_videotoolbox: true,
            use_swift_native_vt: false,
            target_width: Some(640),
            target_height: Some(360),
            bitrate_kbps: Some(1500),
            crf: None,
            start_seconds: None,
            end_seconds: None,
            subtitle_path: None,
            auto_copy: false,
            target_size_mb: None,
            use_level3_gpu_scale: true,
        };
        let res = run_convert_job(None, &state, "test-job".into(), req).await.unwrap();
        assert!(Path::new(&res.output_path).is_file());
        let out_probe = probe_media(&res.output_path).await.unwrap();
        assert_eq!(out_probe.width, Some(640));
        assert_eq!(out_probe.video_codec.as_deref(), Some("h264"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn ffmpeg_filter_detection_identifies_builtin_and_missing_filters() {
        assert!(ffmpeg_has_filter("deshake").await);
        assert!(!ffmpeg_has_filter("nonexistent_filter_xyz").await);
    }

    #[test]
    fn target_bitrate_calculator_and_scale_vt_args_work() {
        assert_eq!(calculate_target_bitrate_kbps(10.0, 10.0, 192), 8000);
        let preset = find_preset("hevc_10bit_vt").unwrap();
        let req = ConvertRequest {
            input_path: "/tmp/in.mp4".into(),
            output_path: "/tmp/out.mp4".into(),
            preset_id: "hevc_10bit_vt".into(),
            use_videotoolbox: true,
            use_swift_native_vt: false,
            target_width: Some(1280),
            target_height: Some(720),
            bitrate_kbps: Some(4000),
            crf: None,
            start_seconds: None,
            end_seconds: None,
            subtitle_path: Some("/tmp/subs.srt".into()),
            auto_copy: false,
            target_size_mb: None,
            use_level3_gpu_scale: true,
        };
        let args = build_ffmpeg_args_with_options(&req, &preset, true, true).unwrap();
        assert!(args.windows(2).any(|w| w == ["-hwaccel_output_format", "videotoolbox_vld"]));
        assert!(args.windows(2).any(|w| w == ["-vf", "scale_vt=w=1280:h=720"]));
        assert!(args.windows(2).any(|w| w == ["-c:s", "mov_text"]));
    }

    #[tokio::test]
    async fn auto_copy_lossless_remux_roundtrip() {
        let Some(ffmpeg) = find_binary("ffmpeg") else { return; };
        let dir = std::env::temp_dir().join("videospro_test_autocopy");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let in_mp4 = dir.join("in.mp4");
        let out_mp4 = dir.join("out.mp4");
        let status = Command::new(&ffmpeg)
            .args([
                "-y", "-f", "lavfi", "-i", "testsrc=duration=1.0:size=320x180:rate=30",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", in_mp4.to_str().unwrap(),
            ])
            .status().await.unwrap();
        assert!(status.success());

        let state = AppState::default();
        let req = ConvertRequest {
            input_path: in_mp4.to_string_lossy().to_string(),
            output_path: out_mp4.to_string_lossy().to_string(),
            preset_id: "auto_copy".into(),
            use_videotoolbox: false,
            use_swift_native_vt: false,
            target_width: None,
            target_height: None,
            bitrate_kbps: None,
            crf: None,
            start_seconds: None,
            end_seconds: None,
            subtitle_path: None,
            auto_copy: true,
            target_size_mb: None,
            use_level3_gpu_scale: false,
        };
        let res = run_convert_job(None, &state, "test-copy".into(), req).await.unwrap();
        assert!(Path::new(&res.output_path).is_file());
        let p = probe_media(&res.output_path).await.unwrap();
        assert_eq!(p.video_codec.as_deref(), Some("h264"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn real_ffmpeg_soft_subtitle_and_target_size_mb_roundtrip() {
        let Some(ffmpeg) = find_binary("ffmpeg") else { return; };
        let dir = std::env::temp_dir().join("videospro_test_softsub");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let in_mp4 = dir.join("in.mp4");
        let out_mp4 = dir.join("out_sub.mp4");
        let srt_path = dir.join("test.srt");

        let status = Command::new(&ffmpeg)
            .args([
                "-y", "-f", "lavfi", "-i", "testsrc=duration=1.5:size=320x180:rate=30",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=1.5",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
                in_mp4.to_str().unwrap(),
            ])
            .status().await.unwrap();
        assert!(status.success());

        std::fs::write(
            &srt_path,
            "1\n00:00:00,000 --> 00:00:01,000\nVideoSPRO Test Altyazi\n",
        ).unwrap();

        let state = AppState::default();
        let req = ConvertRequest {
            input_path: in_mp4.to_string_lossy().to_string(),
            output_path: out_mp4.to_string_lossy().to_string(),
            preset_id: "h264_vt".into(),
            use_videotoolbox: true,
            use_swift_native_vt: false,
            target_width: None,
            target_height: None,
            bitrate_kbps: None,
            crf: None,
            start_seconds: None,
            end_seconds: None,
            subtitle_path: Some(srt_path.to_string_lossy().to_string()),
            auto_copy: false,
            target_size_mb: Some(1.0),
            use_level3_gpu_scale: true,
        };
        let res = run_convert_job(None, &state, "test-softsub".into(), req).await.unwrap();
        assert!(Path::new(&res.output_path).is_file());
        let p = probe_media(&res.output_path).await.unwrap();
        assert_eq!(p.video_codec.as_deref(), Some("h264"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
