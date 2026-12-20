use crate::ai_studio::run_ai_video_encode_with_fallback;
use crate::converter::{probe_media, run_convert_job, run_ffmpeg_with_progress, ConvertRequest};
use crate::native_bridge::{emit_progress, run_native_json, AppState};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ToolboxRequest {
    pub tool: String, // crop | rotate_flip | fisheye | color_effects | speed_sync | watermark | merge | split | snapshot | hls_m3u8 | lossless_mkv | stereo_3d_to_2d
    pub input_path: String,
    #[serde(default)]
    pub extra_inputs: Vec<String>,
    pub output_path: String,
    #[serde(default)]
    pub crop_w: Option<u32>,
    #[serde(default)]
    pub crop_h: Option<u32>,
    #[serde(default)]
    pub crop_x: Option<u32>,
    #[serde(default)]
    pub crop_y: Option<u32>,
    #[serde(default)]
    pub rotate_mode: Option<String>, // cw90 | ccw90 | r180 | hflip | vflip
    #[serde(default)]
    pub fisheye_k1: Option<f64>,
    #[serde(default)]
    pub fisheye_k2: Option<f64>,
    #[serde(default)]
    pub brightness: Option<f64>,
    #[serde(default)]
    pub contrast: Option<f64>,
    #[serde(default)]
    pub saturation: Option<f64>,
    #[serde(default)]
    pub gamma: Option<f64>,
    #[serde(default)]
    pub deinterlace: Option<bool>,
    #[serde(default)]
    pub speed_factor: Option<f64>,
    #[serde(default)]
    pub audio_delay_sec: Option<f64>,
    #[serde(default)]
    pub watermark_text: Option<String>,
    #[serde(default)]
    pub watermark_image_path: Option<String>,
    #[serde(default)]
    pub watermark_position: Option<String>, // top_left | top_right | bottom_left | bottom_right | center
    #[serde(default)]
    pub watermark_opacity: Option<f64>,
    #[serde(default)]
    pub watermark_font_size: Option<f64>,
    #[serde(default)]
    pub split_segments: Option<u32>,
    #[serde(default)]
    pub split_seconds: Option<f64>,
    #[serde(default)]
    pub snapshot_sec: Option<f64>,
    #[serde(default)]
    pub hls_segment_sec: Option<u32>,
    #[serde(default)]
    pub stereo_mode: Option<String>, // sbsl | abl
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolboxResult {
    pub job_id: String,
    pub tool: String,
    pub outputs: Vec<String>,
    pub elapsed_ms: u128,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchConvertRequest {
    pub inputs: Vec<String>,
    pub output_dir: String,
    pub preset_id: String,
    pub use_videotoolbox: bool,
    #[serde(default)]
    pub auto_copy: bool,
    #[serde(default)]
    pub target_size_mb: Option<f64>,
    #[serde(default)]
    pub compression_pct: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchItemResult {
    pub input_path: String,
    pub output_path: Option<String>,
    pub success: bool,
    pub error: Option<String>,
    pub elapsed_ms: u128,
}

pub fn build_atempo_chain(speed: f64) -> String {
    let mut rem = speed.clamp(0.25, 4.0);
    let mut parts: Vec<String> = Vec::new();
    while rem > 2.0 {
        parts.push("atempo=2.0".into());
        rem /= 2.0;
    }
    while rem < 0.5 {
        parts.push("atempo=0.5".into());
        rem /= 0.5;
    }
    parts.push(format!("atempo={rem:.4}"));
    parts.join(",")
}

fn overlay_expr(pos: &str) -> &'static str {
    match pos {
        "top_left" => "20:20",
        "top_right" => "main_w-overlay_w-20:20",
        "bottom_left" => "20:main_h-overlay_h-20",
        "center" => "(main_w-overlay_w)/2:(main_h-overlay_h)/2",
        _ => "main_w-overlay_w-20:main_h-overlay_h-20",
    }
}

pub async fn run_toolbox_job(
    app: Option<&AppHandle>,
    state: &AppState,
    job_id: String,
    req: ToolboxRequest,
) -> Result<ToolboxResult, String> {
    let start_ts = std::time::Instant::now();
    if req.input_path.trim().is_empty() || !Path::new(&req.input_path).is_file() {
        return Err(format!("Girdi dosyası bulunamadı: {}", req.input_path));
    }
    if req.tool != "split" {
        if let Some(parent) = Path::new(&req.output_path).parent() {
            if !parent.as_os_str().is_empty() {
                let _ = std::fs::create_dir_all(parent);
            }
        }
    }

    let probe = probe_media(&req.input_path).await?;
    let total_dur = probe.duration_seconds.max(0.1);
    state
        .push_log(
            app,
            "info",
            "toolbox",
            format!("Araç çalıştırılıyor: {} → {}", req.tool, req.output_path),
        )
        .await;
    emit_progress(app, &job_id, "toolbox", "running", 2.0, format!("Araç başlatıldı: {}", req.tool), None);

    let (outputs, summary): (Vec<String>, String) = match req.tool.as_str() {
        "crop" => {
            let sw = probe.width.unwrap_or(1280);
            let sh = probe.height.unwrap_or(720);
            let cw = (req.crop_w.unwrap_or(sw / 2).max(16).min(sw)) & !1;
            let ch = (req.crop_h.unwrap_or(sh / 2).max(16).min(sh)) & !1;
            let cx = req.crop_x.unwrap_or((sw.saturating_sub(cw)) / 2).min(sw.saturating_sub(cw));
            let cy = req.crop_y.unwrap_or((sh.saturating_sub(ch)) / 2).min(sh.saturating_sub(ch));
            let vf = format!("crop={cw}:{ch}:{cx}:{cy}");
            let enc = run_ai_video_encode_with_fallback(
                app, state, &job_id, &req.input_path, &req.output_path, &vf, 10000, false, None, None, total_dur,
            ).await?;
            (vec![req.output_path.clone()], format!("Kırpma {cw}×{ch} (+{cx},{cy}) • {enc}"))
        }
        "rotate_flip" => {
            let mode = req.rotate_mode.as_deref().unwrap_or("cw90");
            let vf = match mode {
                "ccw90" => "transpose=2",
                "r180" => "transpose=1,transpose=1",
                "hflip" => "hflip",
                "vflip" => "vflip",
                _ => "transpose=1",
            };
            let enc = run_ai_video_encode_with_fallback(
                app, state, &job_id, &req.input_path, &req.output_path, vf, 10000, false, None, None, total_dur,
            ).await?;
            (vec![req.output_path.clone()], format!("Döndürme/Çevirme ({mode}) • {enc}"))
        }
        "fisheye" => {
            let k1 = req.fisheye_k1.unwrap_or(-0.22).clamp(-1.0, 1.0);
            let k2 = req.fisheye_k2.unwrap_or(0.0).clamp(-1.0, 1.0);
            let vf = format!("lenscorrection=cx=0.5:cy=0.5:k1={k1:.3}:k2={k2:.3}");
            let enc = run_ai_video_encode_with_fallback(
                app, state, &job_id, &req.input_path, &req.output_path, &vf, 11000, false, None, None, total_dur,
            ).await?;
            (vec![req.output_path.clone()], format!("Lens düzeltme (k1={k1:.2}, k2={k2:.2}) • {enc}"))
        }
        "color_effects" => {
            let br = req.brightness.unwrap_or(0.0).clamp(-1.0, 1.0);
            let ct = req.contrast.unwrap_or(1.0).clamp(0.1, 3.0);
            let sat = req.saturation.unwrap_or(1.0).clamp(0.0, 3.0);
            let gm = req.gamma.unwrap_or(1.0).clamp(0.2, 4.0);
            let mut filters = vec![format!("eq=brightness={br:.2}:contrast={ct:.2}:saturation={sat:.2}:gamma={gm:.2}")];
            if req.deinterlace.unwrap_or(false) {
                filters.push("yadif=mode=0".into());
            }
            let vf = filters.join(",");
            let enc = run_ai_video_encode_with_fallback(
                app, state, &job_id, &req.input_path, &req.output_path, &vf, 10000, false, None, None, total_dur,
            ).await?;
            (vec![req.output_path.clone()], format!("Renk/Efekt ayarı • {enc}"))
        }
        "speed_sync" => {
            let speed = req.speed_factor.unwrap_or(1.5).clamp(0.25, 4.0);
            let delay = req.audio_delay_sec.unwrap_or(0.0).clamp(-30.0, 30.0);
            let vf = format!("setpts={:.5}*PTS", 1.0 / speed);
            let af = build_atempo_chain(speed);
            let mut args = vec!["-y".into(), "-hide_banner".into(), "-i".into(), req.input_path.clone()];
            if delay.abs() > 0.001 {
                args.extend(["-itsoffset".into(), format!("{delay:.3}"), "-i".into(), req.input_path.clone()]);
                args.extend(["-map".into(), "0:v:0".into(), "-map".into(), "1:a?".into()]);
            }
            args.extend(["-vf".into(), vf]);
            if probe.audio_codec.is_some() {
                args.extend(["-af".into(), af, "-c:a".into(), "aac".into(), "-b:a".into(), "192k".into()]);
            } else {
                args.push("-an".into());
            }
            args.extend([
                "-c:v".into(), "libx264".into(), "-pix_fmt".into(), "yuv420p".into(),
                "-preset".into(), "fast".into(), "-crf".into(), "21".into(),
                "-movflags".into(), "+faststart".into(),
                "-progress".into(), "pipe:1".into(), "-nostats".into(),
                req.output_path.clone(),
            ]);
            run_ffmpeg_with_progress(app, state, &job_id, "toolbox", &args, total_dur / speed).await?;
            (vec![req.output_path.clone()], format!("Hız {speed:.2}x (ses gecikmesi: {delay:.2}s)"))
        }
        "watermark" => {
            let mut temp_png: Option<PathBuf> = None;
            let wm_path = if let Some(img) = req.watermark_image_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                if !Path::new(img).is_file() {
                    return Err(format!("Filigran görseli bulunamadı: {img}"));
                }
                img.to_string()
            } else {
                let text = req.watermark_text.as_deref().map(str::trim).filter(|s| !s.is_empty())
                    .ok_or_else(|| "Filigran için metin veya görsel seçilmelidir.".to_string())?;
                let tmp = std::env::temp_dir().join(format!("videospro_wm_{job_id}.png"));
                let fsize = req.watermark_font_size.unwrap_or(36.0).clamp(12.0, 140.0).to_string();
                let opacity = req.watermark_opacity.unwrap_or(0.85).clamp(0.1, 1.0).to_string();
                let _: serde_json::Value = run_native_json(&[
                    "render-text-png",
                    "--text", text,
                    "--font-size", &fsize,
                    "--opacity", &opacity,
                    "--output", &tmp.to_string_lossy(),
                ]).await?;
                let p = tmp.to_string_lossy().to_string();
                temp_png = Some(tmp);
                p
            };

            let pos = overlay_expr(req.watermark_position.as_deref().unwrap_or("bottom_right"));
            let fc = format!("[0:v][1:v]overlay={pos}");
            let mut args = vec![
                "-y".into(), "-hide_banner".into(),
                "-i".into(), req.input_path.clone(),
                "-i".into(), wm_path,
                "-filter_complex".into(), fc,
                "-c:v".into(), "libx264".into(),
                "-pix_fmt".into(), "yuv420p".into(),
                "-preset".into(), "fast".into(),
                "-crf".into(), "20".into(),
                "-c:a".into(), "copy".into(),
                "-movflags".into(), "+faststart".into(),
                "-progress".into(), "pipe:1".into(), "-nostats".into(),
                req.output_path.clone(),
            ];
            if probe.audio_codec.is_none() {
                if let Some(i) = args.iter().position(|a| a == "-c:a") {
                    args.drain(i..=i + 1);
                }
            }
            let res = run_ffmpeg_with_progress(app, state, &job_id, "toolbox", &args, total_dur).await;
            if let Some(tp) = temp_png {
                let _ = std::fs::remove_file(tp);
            }
            res?;
            (vec![req.output_path.clone()], "Filigran başarıyla eklendi.".into())
        }
        "merge" => {
            let mut all_inputs = vec![req.input_path.clone()];
            for p in &req.extra_inputs {
                if !p.trim().is_empty() && Path::new(p).is_file() {
                    all_inputs.push(p.clone());
                }
            }
            if all_inputs.len() < 2 {
                return Err("Birleştirme için en az 2 video dosyası gereklidir.".to_string());
            }
            let list_path = std::env::temp_dir().join(format!("videospro_concat_{job_id}.txt"));
            let content: String = all_inputs
                .iter()
                .map(|p| format!("file '{}'\n", p.replace('\'', "'\\''")))
                .collect();
            std::fs::write(&list_path, content).map_err(|e| format!("Birleştirme listesi yazılamadı: {e}"))?;

            let list_str = list_path.to_string_lossy().to_string();
            let copy_args = vec![
                "-y".into(), "-hide_banner".into(),
                "-f".into(), "concat".into(), "-safe".into(), "0".into(),
                "-i".into(), list_str.clone(),
                "-c".into(), "copy".into(),
                "-movflags".into(), "+faststart".into(),
                "-progress".into(), "pipe:1".into(), "-nostats".into(),
                req.output_path.clone(),
            ];
            let copy_res = run_ffmpeg_with_progress(app, state, &job_id, "toolbox", &copy_args, total_dur * all_inputs.len() as f64).await;
            if copy_res.is_err() {
                state.push_log(app, "warn", "toolbox", "Kayıpsız birleştirme uyumlu değil; otomatik yeniden kodlama ile birleştiriliyor...").await;
                let enc_args = vec![
                    "-y".into(), "-hide_banner".into(),
                    "-f".into(), "concat".into(), "-safe".into(), "0".into(),
                    "-i".into(), list_str,
                    "-c:v".into(), "libx264".into(), "-pix_fmt".into(), "yuv420p".into(),
                    "-preset".into(), "fast".into(), "-crf".into(), "21".into(),
                    "-c:a".into(), "aac".into(), "-b:a".into(), "192k".into(),
                    "-movflags".into(), "+faststart".into(),
                    "-progress".into(), "pipe:1".into(), "-nostats".into(),
                    req.output_path.clone(),
                ];
                let enc_res = run_ffmpeg_with_progress(app, state, &job_id, "toolbox", &enc_args, total_dur * all_inputs.len() as f64).await;
                let _ = std::fs::remove_file(&list_path);
                enc_res?;
            } else {
                let _ = std::fs::remove_file(&list_path);
            }
            (vec![req.output_path.clone()], format!("{} klip birleştirildi.", all_inputs.len()))
        }
        "split" => {
            let out_dir = PathBuf::from(&req.output_path);
            std::fs::create_dir_all(&out_dir).map_err(|e| format!("Bölme çıktı klasörü oluşturulamadı: {e}"))?;
            let seg_time = if let Some(sec) = req.split_seconds.filter(|v| *v > 0.2) {
                sec
            } else {
                let parts = req.split_segments.unwrap_or(2).clamp(2, 50) as f64;
                (total_dur / parts).max(0.5)
            };
            let stem = Path::new(&req.input_path)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("parca");
            let ext = Path::new(&req.input_path)
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("mp4");
            let pattern = out_dir.join(format!("{stem}_parca_%03d.{ext}"));
            let args = vec![
                "-y".into(), "-hide_banner".into(),
                "-i".into(), req.input_path.clone(),
                "-c".into(), "copy".into(),
                "-map".into(), "0".into(),
                "-segment_time".into(), format!("{seg_time:.3}"),
                "-f".into(), "segment".into(),
                "-reset_timestamps".into(), "1".into(),
                "-progress".into(), "pipe:1".into(), "-nostats".into(),
                pattern.to_string_lossy().to_string(),
            ];
            run_ffmpeg_with_progress(app, state, &job_id, "toolbox", &args, total_dur).await?;
            let mut created: Vec<String> = std::fs::read_dir(&out_dir)
                .map(|rd| {
                    rd.flatten()
                        .map(|e| e.path())
                        .filter(|p| {
                            p.is_file()
                                && p.file_name()
                                    .and_then(|n| n.to_str())
                                    .map(|n| n.starts_with(&format!("{stem}_parca_")))
                                    .unwrap_or(false)
                        })
                        .map(|p| p.display().to_string())
                        .collect()
                })
                .unwrap_or_default();
            created.sort();
            let count = created.len();
            (created, format!("Video {count} parçaya bölündü."))
        }
        "snapshot" => {
            let ts = req.snapshot_sec.unwrap_or(0.0).clamp(0.0, total_dur);
            let args = vec![
                "-y".into(), "-hide_banner".into(),
                "-ss".into(), format!("{ts:.3}"),
                "-i".into(), req.input_path.clone(),
                "-frames:v".into(), "1".into(),
                "-q:v".into(), "2".into(),
                req.output_path.clone(),
            ];
            run_ffmpeg_with_progress(app, state, &job_id, "toolbox", &args, 1.0).await?;
            (vec![req.output_path.clone()], format!("Kare yakalandı ({ts:.1}s)."))
        }
        "hls_m3u8" => {
            let hls_sec = req.hls_segment_sec.unwrap_or(6).clamp(1, 30);
            let out_p = Path::new(&req.output_path);
            let parent = out_p.parent().unwrap_or_else(|| Path::new("."));
            std::fs::create_dir_all(parent).map_err(|e| format!("HLS klasörü oluşturulamadı: {e}"))?;
            let seg_pattern = parent.join("seg_%03d.ts");
            let args = vec![
                "-y".into(), "-hide_banner".into(),
                "-i".into(), req.input_path.clone(),
                "-c".into(), "copy".into(),
                "-hls_time".into(), hls_sec.to_string(),
                "-hls_playlist_type".into(), "vod".into(),
                "-hls_segment_filename".into(), seg_pattern.to_string_lossy().to_string(),
                "-progress".into(), "pipe:1".into(), "-nostats".into(),
                req.output_path.clone(),
            ];
            run_ffmpeg_with_progress(app, state, &job_id, "toolbox", &args, total_dur).await?;
            (vec![req.output_path.clone()], format!("HLS .m3u8 akışı üretildi ({hls_sec}s segment)."))
        }
        "lossless_mkv" => {
            let args = vec![
                "-y".into(), "-hide_banner".into(),
                "-i".into(), req.input_path.clone(),
                "-c".into(), "copy".into(),
                "-f".into(), "matroska".into(),
                "-progress".into(), "pipe:1".into(), "-nostats".into(),
                req.output_path.clone(),
            ];
            run_ffmpeg_with_progress(app, state, &job_id, "toolbox", &args, total_dur).await?;
            (vec![req.output_path.clone()], "Kayıpsız MKV kapsayıcısına aktarıldı.".into())
        }
        "stereo_3d_to_2d" => {
            let mode = req.stereo_mode.as_deref().unwrap_or("sbsl");
            let vf = if mode == "abl" { "stereo3d=abl:ml" } else { "stereo3d=sbsl:ml" };
            let enc = run_ai_video_encode_with_fallback(
                app, state, &job_id, &req.input_path, &req.output_path, vf, 10000, false, None, None, total_dur,
            ).await?;
            (vec![req.output_path.clone()], format!("3D → 2D dönüşümü ({mode}) • {enc}"))
        }
        other => return Err(format!("Bilinmeyen araç türü: {other}")),
    };

    let elapsed_ms = start_ts.elapsed().as_millis();
    emit_progress(app, &job_id, "toolbox", "completed", 100.0, summary.clone(), outputs.first().cloned());
    state.push_log(app, "success", "toolbox", format!("{summary} ({elapsed_ms} ms)")).await;

    Ok(ToolboxResult {
        job_id,
        tool: req.tool,
        outputs,
        elapsed_ms,
        summary,
    })
}

pub async fn run_batch_convert(
    app: Option<&AppHandle>,
    state: &AppState,
    req: BatchConvertRequest,
) -> Result<Vec<BatchItemResult>, String> {
    if req.inputs.is_empty() {
        return Err("Toplu kuyruk için en az bir dosya seçilmelidir.".to_string());
    }
    let out_dir = Path::new(&req.output_dir);
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("Toplu çıktı klasörü oluşturulamadı: {e}"))?;

    let ext = crate::presets::find_preset(&req.preset_id)
        .map(|p| p.extension)
        .unwrap_or_else(|| "mp4".into());

    let mut results = Vec::with_capacity(req.inputs.len());
    for input_path in &req.inputs {
        let t0 = std::time::Instant::now();
        let stem = Path::new(input_path)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("video");
        let suffix = if req.auto_copy { "copy" } else { &req.preset_id };
        let out_path = out_dir.join(format!("{stem}_{suffix}.{ext}")).display().to_string();

        let target_mb = if let Some(mb) = req.target_size_mb.filter(|v| *v > 0.5) {
            Some(mb)
        } else if let Some(pct) = req.compression_pct.filter(|v| *v > 5.0 && *v < 100.0) {
            std::fs::metadata(input_path)
                .ok()
                .map(|m| ((m.len() as f64) / (1024.0 * 1024.0)) * (pct / 100.0))
                .filter(|v| *v > 0.5)
        } else {
            None
        };

        let job_id = uuid::Uuid::new_v4().to_string();
        let single_req = ConvertRequest {
            input_path: input_path.clone(),
            output_path: out_path.clone(),
            preset_id: req.preset_id.clone(),
            use_videotoolbox: req.use_videotoolbox,
            use_swift_native_vt: false,
            target_width: None,
            target_height: None,
            bitrate_kbps: None,
            crf: None,
            start_seconds: None,
            end_seconds: None,
            subtitle_path: None,
            auto_copy: req.auto_copy,
            target_size_mb: target_mb,
            use_level3_gpu_scale: true,
        };

        match run_convert_job(app, state, job_id, single_req).await {
            Ok(res) => results.push(BatchItemResult {
                input_path: input_path.clone(),
                output_path: Some(res.output_path),
                success: true,
                error: None,
                elapsed_ms: t0.elapsed().as_millis(),
            }),
            Err(err) => results.push(BatchItemResult {
                input_path: input_path.clone(),
                output_path: None,
                success: false,
                error: Some(err),
                elapsed_ms: t0.elapsed().as_millis(),
            }),
        }
    }
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::native_bridge::find_binary;
    use tokio::process::Command;

    #[test]
    fn atempo_chain_handles_extremes() {
        assert_eq!(build_atempo_chain(4.0), "atempo=2.0,atempo=2.0000");
        assert_eq!(build_atempo_chain(0.25), "atempo=0.5,atempo=0.5000");
        assert_eq!(build_atempo_chain(1.5), "atempo=1.5000");
    }

    #[tokio::test]
    async fn toolbox_core_tools_roundtrip_on_synthetic_video() {
        let Some(ffmpeg) = find_binary("ffmpeg") else { return; };
        let dir = std::env::temp_dir().join("videospro_test_toolbox");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let in_mp4 = dir.join("sample.mp4");
        let st = Command::new(&ffmpeg)
            .args([
                "-y", "-f", "lavfi", "-i", "testsrc=duration=2.0:size=320x180:rate=30",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=2.0",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
                in_mp4.to_str().unwrap(),
            ])
            .status().await.unwrap();
        assert!(st.success());

        let state = AppState::default();
        let in_str = in_mp4.to_string_lossy().to_string();

        // 1. Crop
        let crop_out = dir.join("crop.mp4");
        let r = run_toolbox_job(None, &state, "tb-crop".into(), ToolboxRequest {
            tool: "crop".into(),
            input_path: in_str.clone(),
            output_path: crop_out.to_string_lossy().to_string(),
            crop_w: Some(160), crop_h: Some(120), crop_x: Some(40), crop_y: Some(20),
            ..Default::default()
        }).await.unwrap();
        assert!(crop_out.is_file());
        let p = probe_media(&r.outputs[0]).await.unwrap();
        assert_eq!((p.width, p.height), (Some(160), Some(120)));

        // 2. Rotate 90 CW
        let rot_out = dir.join("rot.mp4");
        let r = run_toolbox_job(None, &state, "tb-rot".into(), ToolboxRequest {
            tool: "rotate_flip".into(),
            input_path: in_str.clone(),
            output_path: rot_out.to_string_lossy().to_string(),
            rotate_mode: Some("cw90".into()),
            ..Default::default()
        }).await.unwrap();
        let p = probe_media(&r.outputs[0]).await.unwrap();
        assert_eq!((p.width, p.height), (Some(180), Some(320)));

        // 3. Lossless MKV
        let mkv_out = dir.join("lossless.mkv");
        run_toolbox_job(None, &state, "tb-mkv".into(), ToolboxRequest {
            tool: "lossless_mkv".into(),
            input_path: in_str.clone(),
            output_path: mkv_out.to_string_lossy().to_string(),
            ..Default::default()
        }).await.unwrap();
        assert!(mkv_out.is_file());

        // 4. Snapshot
        let snap_out = dir.join("snap.png");
        run_toolbox_job(None, &state, "tb-snap".into(), ToolboxRequest {
            tool: "snapshot".into(),
            input_path: in_str.clone(),
            output_path: snap_out.to_string_lossy().to_string(),
            snapshot_sec: Some(0.5),
            ..Default::default()
        }).await.unwrap();
        assert!(snap_out.is_file());

        // 5. Split
        let split_dir = dir.join("splits");
        let r = run_toolbox_job(None, &state, "tb-split".into(), ToolboxRequest {
            tool: "split".into(),
            input_path: in_str.clone(),
            output_path: split_dir.to_string_lossy().to_string(),
            split_seconds: Some(1.0),
            ..Default::default()
        }).await.unwrap();
        assert!(!r.outputs.is_empty());

        // 6. HLS m3u8
        let hls_out = dir.join("hls/index.m3u8");
        run_toolbox_job(None, &state, "tb-hls".into(), ToolboxRequest {
            tool: "hls_m3u8".into(),
            input_path: in_str.clone(),
            output_path: hls_out.to_string_lossy().to_string(),
            hls_segment_sec: Some(1),
            ..Default::default()
        }).await.unwrap();
        assert!(hls_out.is_file());

        // 7. Turkish UTF-8 Watermark (Swift render-text-png + overlay)
        if find_binary("videospro-native").is_some() {
            let wm_out = dir.join("wm.mp4");
            run_toolbox_job(None, &state, "tb-wm".into(), ToolboxRequest {
                tool: "watermark".into(),
                input_path: in_str,
                output_path: wm_out.to_string_lossy().to_string(),
                watermark_text: Some("VideoSPRO Türkçe Test ğüşıöç".into()),
                watermark_position: Some("bottom_right".into()),
                watermark_opacity: Some(0.85),
                watermark_font_size: Some(24.0),
                ..Default::default()
            }).await.unwrap();
            assert!(wm_out.is_file());
        }

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn toolbox_remaining_tools_and_batch_convert_roundtrip() {
        let Some(ffmpeg) = find_binary("ffmpeg") else { return; };
        let dir = std::env::temp_dir().join("videospro_test_toolbox_remaining");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let clip1 = dir.join("clip1.mp4");
        let clip2 = dir.join("clip2.mp4");
        let sbs = dir.join("sbs.mp4");

        for p in [&clip1, &clip2] {
            let st = Command::new(&ffmpeg)
                .args([
                    "-y", "-f", "lavfi", "-i", "testsrc=duration=2.0:size=320x180:rate=30",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=2.0",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
                    p.to_str().unwrap(),
                ])
                .status().await.unwrap();
            assert!(st.success(), "Failed generating synthetic clip");
        }
        let st_sbs = Command::new(&ffmpeg)
            .args([
                "-y", "-f", "lavfi", "-i", "testsrc=duration=1.0:size=640x180:rate=30",
                "-c:v", "libx264", "-pix_fmt", "yuv420p",
                sbs.to_str().unwrap(),
            ])
            .status().await.unwrap();
        assert!(st_sbs.success(), "Failed generating synthetic SBS clip");

        let state = AppState::default();
        let c1_str = clip1.to_string_lossy().to_string();
        let c2_str = clip2.to_string_lossy().to_string();
        let sbs_str = sbs.to_string_lossy().to_string();

        // 1. Fisheye lens correction
        let fish_out = dir.join("fisheye.mp4");
        let r = run_toolbox_job(None, &state, "tb-fish".into(), ToolboxRequest {
            tool: "fisheye".into(),
            input_path: c1_str.clone(),
            output_path: fish_out.to_string_lossy().to_string(),
            fisheye_k1: Some(-0.22),
            fisheye_k2: Some(0.05),
            ..Default::default()
        }).await.unwrap();
        assert!(fish_out.is_file());
        let p = probe_media(&r.outputs[0]).await.unwrap();
        assert_eq!((p.width, p.height), (Some(320), Some(180)));

        // 2. Color effects + deinterlace (yadif)
        let color_out = dir.join("color.mp4");
        let r = run_toolbox_job(None, &state, "tb-color".into(), ToolboxRequest {
            tool: "color_effects".into(),
            input_path: c1_str.clone(),
            output_path: color_out.to_string_lossy().to_string(),
            brightness: Some(0.08),
            contrast: Some(1.1),
            saturation: Some(1.15),
            gamma: Some(1.05),
            deinterlace: Some(true),
            ..Default::default()
        }).await.unwrap();
        assert!(color_out.is_file());
        let p = probe_media(&r.outputs[0]).await.unwrap();
        assert_eq!((p.width, p.height), (Some(320), Some(180)));

        // 3. Speed & audio sync
        let speed_out = dir.join("speed.mp4");
        let r = run_toolbox_job(None, &state, "tb-speed".into(), ToolboxRequest {
            tool: "speed_sync".into(),
            input_path: c1_str.clone(),
            output_path: speed_out.to_string_lossy().to_string(),
            speed_factor: Some(2.0),
            audio_delay_sec: Some(0.1),
            ..Default::default()
        }).await.unwrap();
        assert!(speed_out.is_file());
        let p = probe_media(&r.outputs[0]).await.unwrap();
        assert!(p.duration_seconds <= 1.4, "Expected sped-up duration <= 1.4s, got {}", p.duration_seconds);

        // 4. Merge
        let merge_out = dir.join("merged.mp4");
        let r = run_toolbox_job(None, &state, "tb-merge".into(), ToolboxRequest {
            tool: "merge".into(),
            input_path: c1_str.clone(),
            extra_inputs: vec![c2_str.clone()],
            output_path: merge_out.to_string_lossy().to_string(),
            ..Default::default()
        }).await.unwrap();
        assert!(merge_out.is_file());
        let p = probe_media(&r.outputs[0]).await.unwrap();
        assert!(p.duration_seconds >= 3.2, "Expected merged duration >= 3.2s, got {}", p.duration_seconds);

        // 5. Stereo 3D -> 2D
        let s3d_out = dir.join("s3d_2d.mp4");
        let r = run_toolbox_job(None, &state, "tb-s3d".into(), ToolboxRequest {
            tool: "stereo_3d_to_2d".into(),
            input_path: sbs_str,
            output_path: s3d_out.to_string_lossy().to_string(),
            stereo_mode: Some("sbsl".into()),
            ..Default::default()
        }).await.unwrap();
        assert!(s3d_out.is_file());
        let p = probe_media(&r.outputs[0]).await.unwrap();
        assert_eq!((p.width, p.height), (Some(320), Some(180)));

        // 6. Batch convert with target size MB
        let batch_dir = dir.join("batch_out");
        let batch_res = run_batch_convert(None, &state, BatchConvertRequest {
            inputs: vec![c1_str, c2_str],
            output_dir: batch_dir.to_string_lossy().to_string(),
            preset_id: "h264_vt".into(),
            use_videotoolbox: true,
            auto_copy: false,
            target_size_mb: Some(1.0),
            compression_pct: None,
        }).await.unwrap();
        assert_eq!(batch_res.len(), 2);
        assert!(batch_res.iter().all(|item| item.success));
        assert!(batch_res.iter().all(|item| item.output_path.as_deref().map(|p| Path::new(p).is_file()).unwrap_or(false)));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
