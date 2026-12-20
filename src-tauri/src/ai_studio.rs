use crate::converter::{ffmpeg_has_filter, probe_media, run_ffmpeg_attempt, run_ffmpeg_with_progress};
use crate::native_bridge::{emit_progress, find_binary, run_native_json, stream_native_jsonl, AppState};
use base64::Engine;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tauri::AppHandle;
use tokio::process::Command;

pub(crate) fn push_trim_input_args(
    args: &mut Vec<String>,
    input_path: &str,
    start_seconds: Option<f64>,
    end_seconds: Option<f64>,
) {
    if let Some(ss) = start_seconds {
        if ss > 0.0 {
            args.push("-ss".into());
            args.push(format!("{ss:.3}"));
        }
    }
    if let Some(to) = end_seconds {
        if to > 0.0 {
            args.push("-to".into());
            args.push(format!("{to:.3}"));
        }
    }
    args.push("-i".into());
    args.push(input_path.to_string());
}

fn build_ai_video_encode_args(
    input_path: &str,
    output_path: &str,
    vf: &str,
    bitrate_kbps: u32,
    ten_bit_vt: bool,
    use_vt: bool,
    start_seconds: Option<f64>,
    end_seconds: Option<f64>,
) -> Vec<String> {
    let mut args = vec!["-y".to_string(), "-hide_banner".to_string()];
    push_trim_input_args(&mut args, input_path, start_seconds, end_seconds);
    args.extend(["-vf".to_string(), vf.to_string()]);

    if use_vt {
        args.extend(["-c:v".to_string(), "hevc_videotoolbox".to_string()]);
        if ten_bit_vt {
            args.extend([
                "-pix_fmt".to_string(),
                "p010le".to_string(),
                "-profile:v".to_string(),
                "main10".to_string(),
            ]);
        } else {
            args.extend(["-pix_fmt".to_string(), "yuv420p".to_string()]);
        }
        args.extend([
            "-tag:v".to_string(),
            "hvc1".to_string(),
            "-allow_sw".to_string(),
            "1".to_string(),
            "-b:v".to_string(),
            format!("{bitrate_kbps}k"),
        ]);
    } else {
        args.extend([
            "-c:v".to_string(),
            "libx265".to_string(),
            "-pix_fmt".to_string(),
            "yuv420p".to_string(),
            "-tag:v".to_string(),
            "hvc1".to_string(),
            "-preset".to_string(),
            "fast".to_string(),
            "-crf".to_string(),
            "20".to_string(),
        ]);
    }

    args.extend([
        "-c:a".to_string(),
        "copy".to_string(),
        "-movflags".to_string(),
        "+faststart".to_string(),
        "-progress".to_string(),
        "pipe:1".to_string(),
        "-nostats".to_string(),
        output_path.to_string(),
    ]);
    args
}

#[allow(clippy::too_many_arguments)]
pub(crate) async fn run_ai_video_encode_with_fallback(
    app: Option<&AppHandle>,
    state: &AppState,
    job_id: &str,
    input_path: &str,
    output_path: &str,
    vf: &str,
    bitrate_kbps: u32,
    ten_bit_vt: bool,
    start_seconds: Option<f64>,
    end_seconds: Option<f64>,
    total_dur: f64,
) -> Result<&'static str, String> {
    let vt_args = build_ai_video_encode_args(
        input_path,
        output_path,
        vf,
        bitrate_kbps,
        ten_bit_vt,
        true,
        start_seconds,
        end_seconds,
    );
    match run_ffmpeg_attempt(app, state, job_id, "ai_studio", &vt_args, total_dur, false).await {
        Ok(()) => Ok("VideoToolbox HEVC"),
        Err(err) => {
            state
                .push_log(
                    app,
                    "warn",
                    "ai_studio",
                    format!(
                        "VideoToolbox HEVC kodlayıcı kullanılamadı ({err}); otomatik libx265 yazılım kodlayıcısına geçiliyor..."
                    ),
                )
                .await;
            let sw_args = build_ai_video_encode_args(
                input_path,
                output_path,
                vf,
                bitrate_kbps,
                ten_bit_vt,
                false,
                start_seconds,
                end_seconds,
            );
            run_ffmpeg_with_progress(app, state, job_id, "ai_studio", &sw_args, total_dur).await?;
            Ok("libx265 (Yazılım Yedek)")
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchImageAiRequest {
    pub inputs: Vec<String>,
    pub output_dir: String,
    pub engine: String,
    pub scale: u32,
    pub sharpness: f64,
    pub denoise_strength: f64,
    pub coreml_model_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchImageAiItemResult {
    pub input_path: String,
    pub output_path: Option<String>,
    pub engine_used: Option<String>,
    pub success: bool,
    pub error: Option<String>,
}

pub async fn run_batch_image_ai(
    app: Option<&AppHandle>,
    state: &AppState,
    req: BatchImageAiRequest,
) -> Result<Vec<BatchImageAiItemResult>, String> {
    if req.inputs.is_empty() {
        return Err("Toplu görsel AI için en az bir görsel seçilmelidir.".to_string());
    }
    let out_dir = Path::new(&req.output_dir);
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("Çıktı klasörü oluşturulamadı ({}): {e}", out_dir.display()))?;

    let mut results = Vec::with_capacity(req.inputs.len());
    let total = req.inputs.len();
    for (idx, input_path) in req.inputs.iter().enumerate() {
        let stem = Path::new(input_path)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("gorsel");
        let out_path = out_dir
            .join(format!("{stem}_ai_{}x.png", req.scale.clamp(1, 4)))
            .display()
            .to_string();
        let job_id = uuid::Uuid::new_v4().to_string();
        state
            .push_log(
                app,
                "info",
                "ai_studio",
                format!("Toplu Görsel AI [{}/{}]: {}", idx + 1, total, input_path),
            )
            .await;

        let single_req = AiJobRequest {
            task_type: "super_resolution".into(),
            input_path: input_path.clone(),
            output_path: out_path.clone(),
            engine: req.engine.clone(),
            scale: req.scale,
            fps_multiplier: 2,
            min_ssim: 0.72,
            denoise_strength: req.denoise_strength,
            sharpness: req.sharpness,
            coreml_model_path: req.coreml_model_path.clone(),
            start_seconds: None,
            end_seconds: None,
        };
        match run_ai_job(app, state, job_id, single_req).await {
            Ok(res) => results.push(BatchImageAiItemResult {
                input_path: input_path.clone(),
                output_path: Some(res.output_path),
                engine_used: Some(res.engine_used),
                success: true,
                error: None,
            }),
            Err(err) => results.push(BatchImageAiItemResult {
                input_path: input_path.clone(),
                output_path: None,
                engine_used: None,
                success: false,
                error: Some(err),
            }),
        }
    }
    Ok(results)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiModelCatalogItem {
    pub id: String,
    pub name: String,
    pub category: String,
    pub backend: String, // "coreml_ane" | "metal_gpu" | "ffmpeg_filter"
    pub scale: u32,
    pub alignment_multiple: u32,
    pub url: String,
    pub sha256: String,
    pub size_mb: f64,
    pub local_path: Option<String>,
    pub downloaded: bool,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiJobRequest {
    pub task_type: String, // "super_resolution" | "frame_interpolation" | "audio_denoise" | "video_stabilization"
    pub input_path: String,
    pub output_path: String,
    pub engine: String, // "coreml_ane" | "metal_gpu" | "cpu"
    pub scale: u32,
    pub fps_multiplier: u32,
    pub min_ssim: f64,
    pub denoise_strength: f64,
    pub sharpness: f64,
    pub coreml_model_path: Option<String>,
    #[serde(default)]
    pub start_seconds: Option<f64>,
    #[serde(default)]
    pub end_seconds: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiJobResult {
    pub job_id: String,
    pub output_path: String,
    pub engine_used: String,
    pub elapsed_ms: u128,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PreviewPair {
    pub before_data_uri: String,
    pub after_data_uri: String,
    pub gpu_name: String,
    pub input_width: u32,
    pub input_height: u32,
    pub output_width: u32,
    pub output_height: u32,
    pub elapsed_ms: f64,
}

pub fn models_dir() -> PathBuf {
    let base = dirs::data_dir().unwrap_or_else(|| PathBuf::from("/tmp"));
    base.join("VideoSPRO").join("models")
}

pub fn validate_https_model_url(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") {
        return Err(format!(
            "Güvenlik ihlali: Model indirmeleri yalnızca HTTPS üzerinden yapılabilir (reddedilen URL: {trimmed})."
        ));
    }
    Ok(())
}

pub fn compute_file_sha256(path: &Path) -> Result<String, String> {
    let mut file =
        std::fs::File::open(path).map_err(|e| format!("Dosya açılamadı ({}): {e}", path.display()))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Dosya okunamadı: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

pub fn verify_sha256_file(path: &Path, expected_hex: &str) -> Result<String, String> {
    let actual = compute_file_sha256(path)?;
    let expected = expected_hex.trim().to_ascii_lowercase();
    if actual != expected {
        return Err(format!(
            "SHA-256 bütünlük doğrulaması başarısız! Beklenen: {expected}, Bulunan: {actual}"
        ));
    }
    Ok(actual)
}

pub fn get_ai_catalog() -> Vec<AiModelCatalogItem> {
    let root = models_dir();
    let items = vec![
        AiModelCatalogItem {
            id: "metal_lanczos_pro".into(),
            name: "VideoSPRO Metal GPU Süper Keskinleştirme (Yerleşik)".into(),
            category: "super_resolution".into(),
            backend: "metal_gpu".into(),
            scale: 2,
            alignment_multiple: 16,
            url: "https://videospro.local/builtin/metal-lanczos".into(),
            sha256: "builtin".into(),
            size_mb: 0.0,
            local_path: Some("Yerleşik Metal GPU Çekirdeği".into()),
            downloaded: true,
            description: "Ek indirme gerektirmeyen, Apple Metal CIContext + Lanczos + VideoToolbox boru hattı.".into(),
        },
        AiModelCatalogItem {
            id: "coreml_esrgan_x4v3".into(),
            name: "Real-ESRGAN x4v3 Hızlı (CoreML ANE + GPU)".into(),
            category: "super_resolution".into(),
            backend: "coreml_ane".into(),
            scale: 4,
            alignment_multiple: 8,
            url: "https://huggingface.co/VincentGOURBIN/RealESRGAN-CoreML/resolve/main/RealESRGAN-x4v3.mlpackage.zip".into(),
            sha256: "5a59e554794371b95fe61274b8a2040f1b3e274479abf15595dcdad0535afad4".into(),
            size_mb: 2.2,
            local_path: None,
            downloaded: root.join("coreml_esrgan_x4v3.mlpackage").exists(),
            description: "Hafif SRVGGNetCompact mimarisi (2.2 MB); Apple Neural Engine + Metal GPU ile hızlı 4x keskinleştirme.".into(),
        },
        AiModelCatalogItem {
            id: "coreml_esrgan_x4plus".into(),
            name: "Real-ESRGAN x4plus Pro (CoreML ANE + GPU)".into(),
            category: "super_resolution".into(),
            backend: "coreml_ane".into(),
            scale: 4,
            alignment_multiple: 8,
            url: "https://huggingface.co/VincentGOURBIN/RealESRGAN-CoreML/resolve/main/RealESRGAN-x4plus.mlpackage.zip".into(),
            sha256: "61d44a58bb8549a0c0485c95d2b384c598b48a648231206b3e7c2ac221e64599".into(),
            size_mb: 29.6,
            local_path: None,
            downloaded: root.join("coreml_esrgan_x4plus.mlpackage").exists(),
            description: "Yüksek doğruluklu RRDBNet x4plus Float16 (29.6 MB); MLComputeUnits.all ile detaylı 4x süper çözünürlük.".into(),
        },
        AiModelCatalogItem {
            id: "ffmpeg_minterpolate_ssim".into(),
            name: "Optik Akış Kare Enterpolasyonu (SSIM 0.70 Korumalı)".into(),
            category: "frame_interpolation".into(),
            backend: "ffmpeg_filter".into(),
            scale: 2,
            alignment_multiple: 16,
            url: "https://videospro.local/builtin/minterpolate".into(),
            sha256: "builtin".into(),
            size_mb: 0.0,
            local_path: Some("Yerleşik Optik Akış + SSIM Eşiği".into()),
            downloaded: true,
            description: "Sahne geçişlerinde hayalet kareleri önlemek için SSIM/fdiff sahne eşiği (0.70) uygular.".into(),
        },
        AiModelCatalogItem {
            id: "ffmpeg_afftdn_studio".into(),
            name: "Spektral FFT Ses Gürültü Giderme (Yerleşik)".into(),
            category: "audio_denoise".into(),
            backend: "ffmpeg_filter".into(),
            scale: 1,
            alignment_multiple: 32,
            url: "https://videospro.local/builtin/afftdn".into(),
            sha256: "builtin".into(),
            size_mb: 0.0,
            local_path: Some("Yerleşik FFT Ses Filtresi".into()),
            downloaded: true,
            description: "Videoyu yeniden kodlamadan (-c:v copy) arka plan uğultusunu ve dip gürültüyü temizler.".into(),
        },
    ];

    items
        .into_iter()
        .map(|mut item| {
            let candidate = root.join(format!("{}.mlpackage", item.id));
            if candidate.exists() {
                item.downloaded = true;
                item.local_path = Some(candidate.display().to_string());
            }
            item
        })
        .collect()
}

async fn extract_mlpackage_zip(
    zip_path: &Path,
    target_mlpackage_path: &Path,
) -> Result<PathBuf, String> {
    let parent = target_mlpackage_path
        .parent()
        .ok_or_else(|| "Hedef model klasörü belirlenemedi.".to_string())?;
    let stage_dir = parent.join(format!(".extract_{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&stage_dir)
        .map_err(|e| format!("Geçici arşiv açma klasörü oluşturulamadı: {e}"))?;

    let out = Command::new("/usr/bin/ditto")
        .args([
            "-x",
            "-k",
            &zip_path.to_string_lossy(),
            &stage_dir.to_string_lossy(),
        ])
        .output()
        .await;

    let cmd_out = match out {
        Ok(o) if o.status.success() => o,
        Ok(o) => {
            let err = String::from_utf8_lossy(&o.stderr).trim().to_string();
            let _ = std::fs::remove_dir_all(&stage_dir);
            return Err(format!("Arşiv açılamadı (ditto): {err}"));
        }
        Err(e) => {
            let _ = std::fs::remove_dir_all(&stage_dir);
            return Err(format!("/usr/bin/ditto çalıştırılamadı: {e}"));
        }
    };
    let _ = cmd_out;

    let mut found_pkg: Option<PathBuf> = None;
    if let Ok(entries) = std::fs::read_dir(&stage_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if name == "__MACOSX" {
                continue;
            }
            if p.is_dir() && name.ends_with(".mlpackage") {
                found_pkg = Some(p);
                break;
            }
            if p.is_dir() {
                if let Ok(sub_entries) = std::fs::read_dir(&p) {
                    for sub in sub_entries.flatten() {
                        let sp = sub.path();
                        let sname = sub.file_name().to_string_lossy().to_string();
                        if sp.is_dir() && sname.ends_with(".mlpackage") {
                            found_pkg = Some(sp);
                            break;
                        }
                    }
                }
                if found_pkg.is_some() {
                    break;
                }
            }
        }
    }

    let src_pkg = match found_pkg {
        Some(p) => p,
        None => {
            let _ = std::fs::remove_dir_all(&stage_dir);
            return Err("İndirilen ZIP arşivinin içinde .mlpackage paketi bulunamadı.".to_string());
        }
    };

    if target_mlpackage_path.exists() {
        let _ = std::fs::remove_dir_all(target_mlpackage_path);
    }
    if let Err(e) = std::fs::rename(&src_pkg, target_mlpackage_path) {
        let _ = std::fs::remove_dir_all(&stage_dir);
        return Err(format!(".mlpackage paketi taşınamadı: {e}"));
    }

    let _ = std::fs::remove_dir_all(&stage_dir);
    let _ = std::fs::remove_file(zip_path);
    Ok(target_mlpackage_path.to_path_buf())
}

pub async fn download_and_verify_model(
    app: Option<&AppHandle>,
    state: &AppState,
    url: &str,
    filename: &str,
    expected_sha256: &str,
) -> Result<String, String> {
    validate_https_model_url(url)?;
    if filename.contains("..") || filename.contains('/') || filename.contains('\\') {
        return Err("Geçersiz model dosya adı.".to_string());
    }
    let dir = models_dir();
    std::fs::create_dir_all(&dir).map_err(|e| format!("Model klasörü oluşturulamadı: {e}"))?;
    let dest = dir.join(filename);
    let tmp = dir.join(format!("{filename}.part"));
    let _ = std::fs::remove_file(&tmp);

    let job_id = uuid::Uuid::new_v4().to_string();
    state
        .push_log(app, "info", "ai_studio", format!("HTTPS model indiriliyor: {url}"))
        .await;

    let client = reqwest::Client::builder()
        .https_only(true)
        .user_agent("VideoSPRO/1.0")
        .build()
        .map_err(|e| format!("TLS istemcisi başlatılamadı: {e}"))?;

    match client.get(url).send().await {
        Ok(resp) => {
            if !resp.status().is_success() {
                return Err(format!("Model sunucusu HTTP {} döndürdü.", resp.status()));
            }
            let total = resp.content_length().unwrap_or(0);
            let mut downloaded: u64 = 0;
            let mut out_file = tokio::fs::File::create(&tmp)
                .await
                .map_err(|e| format!("Geçici dosya açılamadı: {e}"))?;
            let mut stream = resp.bytes_stream();

            use tokio::io::AsyncWriteExt;
            while let Some(chunk_res) = stream.next().await {
                let chunk = chunk_res.map_err(|e| format!("Akış okuma hatası: {e}"))?;
                out_file
                    .write_all(&chunk)
                    .await
                    .map_err(|e| format!("Diske yazma hatası: {e}"))?;
                downloaded += chunk.len() as u64;
                if total > 0 {
                    let pct = (downloaded as f64 / total as f64) * 100.0;
                    emit_progress(
                        app,
                        &job_id,
                        "ai_studio",
                        "running",
                        pct,
                        format!("İndiriliyor: %{pct:.1}"),
                        None,
                    );
                }
            }
            out_file
                .flush()
                .await
                .map_err(|e| format!("Tampon boşaltma hatası: {e}"))?;
            drop(out_file);
        }
        Err(req_err) => {
            state
                .push_log(
                    app,
                    "warn",
                    "ai_studio",
                    format!(
                        "Rust TLS isteği başarısız oldu ({req_err}); macOS yerel HTTPS aktarımına (/usr/bin/curl SecureTransport/proxy) geçiliyor..."
                    ),
                )
                .await;
            emit_progress(
                app,
                &job_id,
                "ai_studio",
                "running",
                15.0,
                "macOS yerel HTTPS ile indiriliyor...",
                None,
            );
            let curl_out = Command::new("/usr/bin/curl")
                .args([
                    "--proto",
                    "=https",
                    "--proto-redir",
                    "=https",
                    "--tlsv1.2",
                    "-f",
                    "-S",
                    "-L",
                    "--connect-timeout",
                    "20",
                    "-A",
                    "VideoSPRO/1.0",
                    "-o",
                    &tmp.to_string_lossy(),
                    url,
                ])
                .output()
                .await
                .map_err(|e| format!("Model indirme hatası (curl başlatılamadı): {e}"))?;

            if !curl_out.status.success() {
                let _ = std::fs::remove_file(&tmp);
                let stderr = String::from_utf8_lossy(&curl_out.stderr).trim().to_string();
                return Err(format!("Model indirme hatası: {stderr}"));
            }
        }
    }

    let actual_sha = compute_file_sha256(&tmp)?;
    if !expected_sha256.trim().is_empty() && actual_sha != expected_sha256.trim().to_ascii_lowercase() {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!(
            "SHA-256 doğrulama hatası nedeniyle indirilen dosya silindi! Beklenen: {expected_sha256}, Bulunan: {actual_sha}"
        ));
    }

    std::fs::rename(&tmp, &dest).map_err(|e| format!("Model dosyası taşınamadı: {e}"))?;

    let final_path = if filename.ends_with(".mlpackage.zip") {
        let target_pkg = dir.join(filename.trim_end_matches(".zip"));
        extract_mlpackage_zip(&dest, &target_pkg).await?
    } else {
        dest
    };

    emit_progress(
        app,
        &job_id,
        "ai_studio",
        "completed",
        100.0,
        "Model SHA-256 ile doğrulandı.",
        Some(final_path.display().to_string()),
    );
    state
        .push_log(
            app,
            "success",
            "ai_studio",
            format!("Model doğrulandı ({actual_sha}): {}", final_path.display()),
        )
        .await;
    Ok(final_path.display().to_string())
}

fn is_image_path(path: &str) -> bool {
    let ext = Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "tiff" | "bmp")
}

pub async fn extract_preview_pair(
    input_path: &str,
    timestamp_sec: f64,
    scale: u32,
    sharpness: f64,
    denoise: f64,
    coreml_model_path: Option<String>,
) -> Result<PreviewPair, String> {
    if !Path::new(input_path).is_file() {
        return Err(format!("Önizleme için girdi dosyası bulunamadı: {input_path}"));
    }

    let tmp_dir = std::env::temp_dir().join(format!("videospro_prev_{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&tmp_dir).map_err(|e| format!("Geçici dizin oluşturulamadı: {e}"))?;
    let before_png = tmp_dir.join("before.png");
    let after_png = tmp_dir.join("after.png");

    if is_image_path(input_path) {
        let ffmpeg = find_binary("ffmpeg")
            .ok_or_else(|| "ffmpeg bulunamadı.".to_string())?;
        let status = Command::new(&ffmpeg)
            .args(["-y", "-i", input_path, before_png.to_str().unwrap()])
            .status()
            .await
            .map_err(|e| format!("Görsel kopyalanamadı: {e}"))?;
        if !status.success() {
            return Err("Girdi görseli PNG olarak hazırlanamadı.".to_string());
        }
    } else {
        let ffmpeg = find_binary("ffmpeg")
            .ok_or_else(|| "ffmpeg bulunamadı.".to_string())?;
        let ts = format!("{:.3}", timestamp_sec.max(0.0));
        let status = Command::new(&ffmpeg)
            .args([
                "-y",
                "-ss",
                &ts,
                "-i",
                input_path,
                "-frames:v",
                "1",
                before_png.to_str().unwrap(),
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .status()
            .await
            .map_err(|e| format!("Kare çıkarılamadı: {e}"))?;
        if !status.success() || !before_png.is_file() {
            return Err("Videodan önizleme karesi çıkarılamadı.".to_string());
        }
    }

    let gpu_name: String;
    let in_w: u32;
    let in_h: u32;
    let out_w: u32;
    let out_h: u32;
    let elapsed_ms: f64;

    if let Some(model_path) = coreml_model_path.filter(|s| !s.trim().is_empty() && Path::new(s).exists()) {
        let res: serde_json::Value = run_native_json(&[
            "coreml-run",
            "--model",
            &model_path,
            "--input",
            before_png.to_str().unwrap(),
            "--output",
            after_png.to_str().unwrap(),
            "--compute",
            "all",
        ])
        .await?;
        gpu_name = format!(
            "CoreML ({})",
            res.get("computeUnits").and_then(|v| v.as_str()).unwrap_or("all")
        );
        in_w = res.get("inputWidth").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
        in_h = res.get("inputHeight").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
        out_w = res.get("outputWidth").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
        out_h = res.get("outputHeight").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
        elapsed_ms = res.get("elapsedMs").and_then(|v| v.as_f64()).unwrap_or(0.0);
    } else {
        let s_str = scale.clamp(1, 4).to_string();
        let sh_str = format!("{:.2}", sharpness.clamp(0.0, 2.0));
        let dn_str = format!("{:.2}", denoise.clamp(0.0, 2.0));
        let res: serde_json::Value = run_native_json(&[
            "metal-enhance",
            "--input",
            before_png.to_str().unwrap(),
            "--output",
            after_png.to_str().unwrap(),
            "--scale",
            &s_str,
            "--sharpness",
            &sh_str,
            "--denoise",
            &dn_str,
        ])
        .await?;
        gpu_name = res.get("gpuName").and_then(|v| v.as_str()).unwrap_or("Apple Metal GPU").to_string();
        in_w = res.get("inputWidth").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
        in_h = res.get("inputHeight").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
        out_w = res.get("outputWidth").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
        out_h = res.get("outputHeight").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
        elapsed_ms = res.get("elapsedMs").and_then(|v| v.as_f64()).unwrap_or(0.0);
    }

    let b_bytes = std::fs::read(&before_png).map_err(|e| format!("Önce karesi okunamadı: {e}"))?;
    let a_bytes = std::fs::read(&after_png).map_err(|e| format!("Sonra karesi okunamadı: {e}"))?;
    let _ = std::fs::remove_dir_all(&tmp_dir);

    let b64 = base64::engine::general_purpose::STANDARD;
    Ok(PreviewPair {
        before_data_uri: format!("data:image/png;base64,{}", b64.encode(b_bytes)),
        after_data_uri: format!("data:image/png;base64,{}", b64.encode(a_bytes)),
        gpu_name,
        input_width: in_w,
        input_height: in_h,
        output_width: out_w,
        output_height: out_h,
        elapsed_ms,
    })
}

pub async fn run_ai_job(
    app: Option<&AppHandle>,
    state: &AppState,
    job_id: String,
    req: AiJobRequest,
) -> Result<AiJobResult, String> {
    let start_ts = std::time::Instant::now();
    if !Path::new(&req.input_path).is_file() {
        return Err(format!("Girdi dosyası bulunamadı: {}", req.input_path));
    }
    if req.input_path == req.output_path {
        return Err("Çıktı yolu girdiyle aynı olamaz.".to_string());
    }
    if let Some(parent) = Path::new(&req.output_path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }

    state
        .push_log(
            app,
            "info",
            "ai_studio",
            format!("AI Stüdyo görevi başlatılıyor ({}) → {}", req.task_type, req.output_path),
        )
        .await;
    emit_progress(app, &job_id, "ai_studio", "running", 2.0, "AI motoru hazırlanıyor...", None);

    // Image direct CoreML or Metal GPU path
    if req.task_type == "super_resolution" && is_image_path(&req.input_path) {
        if let Some(model_path) = req
            .coreml_model_path
            .as_deref()
            .filter(|p| !p.trim().is_empty() && Path::new(p).exists())
        {
            let compute = match req.engine.as_str() {
                "cpu" => "cpuOnly",
                "metal_gpu" => "cpuAndGPU",
                _ => "all",
            };
            let res: serde_json::Value = run_native_json(&[
                "coreml-run",
                "--model",
                model_path,
                "--input",
                &req.input_path,
                "--output",
                &req.output_path,
                "--compute",
                compute,
            ])
            .await?;
            let elapsed_ms = start_ts.elapsed().as_millis();
            emit_progress(app, &job_id, "ai_studio", "completed", 100.0, "CoreML ANE süper çözünürlük tamamlandı.", Some(req.output_path.clone()));
            return Ok(AiJobResult {
                job_id,
                output_path: req.output_path,
                engine_used: format!("CoreML ({})", res.get("computeUnits").and_then(|v| v.as_str()).unwrap_or(compute)),
                elapsed_ms,
            });
        }

        let s_str = req.scale.clamp(1, 4).to_string();
        let sh_str = format!("{:.2}", req.sharpness.clamp(0.0, 2.0));
        let dn_str = format!("{:.2}", req.denoise_strength.clamp(0.0, 2.0));
        let _: serde_json::Value = run_native_json(&[
            "metal-enhance",
            "--input",
            &req.input_path,
            "--output",
            &req.output_path,
            "--scale",
            &s_str,
            "--sharpness",
            &sh_str,
            "--denoise",
            &dn_str,
        ])
        .await?;
        let elapsed_ms = start_ts.elapsed().as_millis();
        emit_progress(app, &job_id, "ai_studio", "completed", 100.0, "Metal GPU süper çözünürlük tamamlandı.", Some(req.output_path.clone()));
        return Ok(AiJobResult {
            job_id,
            output_path: req.output_path,
            engine_used: "Metal GPU (CIContext)".into(),
            elapsed_ms,
        });
    }

    let probe = probe_media(&req.input_path).await?;
    let total_dur = match (req.start_seconds, req.end_seconds) {
        (Some(s), Some(e)) if e > s => e - s,
        (Some(s), None) if probe.duration_seconds > s => probe.duration_seconds - s,
        _ => probe.duration_seconds.max(0.1),
    };
    let engine_used: String;

    match req.task_type.as_str() {
        "super_resolution" => {
            if let Some(model_path) = req
                .coreml_model_path
                .as_deref()
                .map(str::trim)
                .filter(|p| !p.is_empty() && Path::new(p).exists())
            {
                let compute = match req.engine.as_str() {
                    "cpu" => "cpuOnly",
                    "metal_gpu" => "cpuAndGPU",
                    _ => "all",
                };
                let temp_vid = std::env::temp_dir().join(format!("videospro_cml_{job_id}.mov"));
                let mut swift_args = vec![
                    "coreml-video-sr".to_string(),
                    "--model".to_string(),
                    model_path.to_string(),
                    "--input".to_string(),
                    req.input_path.clone(),
                    "--output".to_string(),
                    temp_vid.to_string_lossy().to_string(),
                    "--compute".to_string(),
                    compute.to_string(),
                ];
                if let Some(s) = req.start_seconds.filter(|v| *v > 0.0) {
                    swift_args.push("--start".into());
                    swift_args.push(format!("{s:.3}"));
                }
                if let Some(e) = req.end_seconds.filter(|v| *v > 0.0) {
                    swift_args.push("--end".into());
                    swift_args.push(format!("{e:.3}"));
                }

                match stream_native_jsonl::<serde_json::Value>(app, state, &job_id, "ai_studio", &swift_args).await {
                    Ok(v) => {
                        let mut mux_args = vec![
                            "-y".into(),
                            "-hide_banner".into(),
                            "-i".into(),
                            temp_vid.to_string_lossy().to_string(),
                        ];
                        push_trim_input_args(&mut mux_args, &req.input_path, req.start_seconds, req.end_seconds);
                        mux_args.extend([
                            "-map".into(),
                            "0:v:0".into(),
                            "-map".into(),
                            "1:a?".into(),
                            "-c".into(),
                            "copy".into(),
                            "-shortest".into(),
                            "-movflags".into(),
                            "+faststart".into(),
                            "-progress".into(),
                            "pipe:1".into(),
                            "-nostats".into(),
                            req.output_path.clone(),
                        ]);
                        let mux_res = run_ffmpeg_with_progress(app, state, &job_id, "ai_studio", &mux_args, total_dur).await;
                        let _ = std::fs::remove_file(&temp_vid);
                        mux_res?;
                        let ow = v.get("outputWidth").and_then(|x| x.as_u64()).unwrap_or(0);
                        let oh = v.get("outputHeight").and_then(|x| x.as_u64()).unwrap_or(0);
                        let frames = v.get("framesProcessed").and_then(|x| x.as_u64()).unwrap_or(0);
                        let elapsed_ms = start_ts.elapsed().as_millis();
                        let engine_label = format!("CoreML Video SR ({compute}, {frames} kare, {ow}×{oh})");
                        emit_progress(
                            app,
                            &job_id,
                            "ai_studio",
                            "completed",
                            100.0,
                            format!("AI işlemi tamamlandı: {engine_label}"),
                            Some(req.output_path.clone()),
                        );
                        state
                            .push_log(app, "success", "ai_studio", format!("Tamamlandı ({elapsed_ms} ms, {engine_label}): {}", req.output_path))
                            .await;
                        return Ok(AiJobResult {
                            job_id,
                            output_path: req.output_path,
                            engine_used: engine_label,
                            elapsed_ms,
                        });
                    }
                    Err(cml_err) => {
                        let _ = std::fs::remove_file(&temp_vid);
                        state
                            .push_log(
                                app,
                                "warn",
                                "ai_studio",
                                format!("CoreML video SR çalıştırılamadı ({cml_err}); otomatik Lanczos/VideoToolbox hattına geçiliyor..."),
                            )
                            .await;
                    }
                }
            }

            let scale = req.scale.clamp(1, 4);
            let w = probe.width.unwrap_or(1280) * scale;
            let h = probe.height.unwrap_or(720) * scale;
            let alignment = match scale {
                4 => 8,
                2 => 16,
                _ => 32,
            };
            let aligned_w = ((w + alignment - 1) / alignment) * alignment;
            let aligned_h = ((h + alignment - 1) / alignment) * alignment;
            let luma_sh = (req.sharpness * 1.2).clamp(0.0, 2.5);
            let dn = (req.denoise_strength * 4.0).clamp(0.0, 12.0);
            let vf = if dn > 0.1 {
                format!("hqdn3d={dn:.1}:{dn:.1}:3:3,scale={aligned_w}:{aligned_h}:flags=lanczos,unsharp=5:5:{luma_sh:.2}:5:5:0.0")
            } else {
                format!("scale={aligned_w}:{aligned_h}:flags=lanczos,unsharp=5:5:{luma_sh:.2}:5:5:0.0")
            };
            let enc_label = run_ai_video_encode_with_fallback(
                app,
                state,
                &job_id,
                &req.input_path,
                &req.output_path,
                &vf,
                16000,
                true,
                req.start_seconds,
                req.end_seconds,
                total_dur,
            )
            .await?;
            engine_used = format!("{enc_label} + Lanczos {scale}x ({aligned_w}x{aligned_h})");
        }
        "frame_interpolation" => {
            let mult = req.fps_multiplier.clamp(2, 4);
            let src_fps = probe.fps.unwrap_or(30.0);
            let target_fps = (src_fps * mult as f64).min(240.0);
            let scd_thresh = ((1.0 - req.min_ssim.clamp(0.3, 0.95)) * 30.0).clamp(3.0, 20.0);
            let vf = format!(
                "minterpolate=fps={target_fps:.2}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1:scd=fdiff:scd_threshold={scd_thresh:.1}"
            );
            let enc_label = run_ai_video_encode_with_fallback(
                app,
                state,
                &job_id,
                &req.input_path,
                &req.output_path,
                &vf,
                14000,
                false,
                req.start_seconds,
                req.end_seconds,
                total_dur,
            )
            .await?;
            engine_used = format!("Optik Akış MEMC {mult}x ({target_fps:.0} FPS, SSIM>{:.2}, {enc_label})", req.min_ssim);
        }
        "audio_denoise" => {
            let nr = (req.denoise_strength * 20.0).clamp(6.0, 40.0);
            let af = format!("highpass=f=75,lowpass=f=15500,afftdn=nr={nr:.1}:nf=-28:tn=1");
            let mut args = vec!["-y".into(), "-hide_banner".into()];
            push_trim_input_args(&mut args, &req.input_path, req.start_seconds, req.end_seconds);
            args.extend([
                "-af".into(),
                af,
                "-c:v".into(),
                "copy".into(),
                "-c:a".into(),
                "aac".into(),
                "-b:a".into(),
                "192k".into(),
                "-progress".into(),
                "pipe:1".into(),
                "-nostats".into(),
                req.output_path.clone(),
            ]);
            run_ffmpeg_with_progress(app, state, &job_id, "ai_studio", &args, total_dur).await?;
            engine_used = format!("Spektral FFT Ses Temizleme (NR={nr:.0} dB, Video Copy)");
        }
        "video_stabilization" => {
            let has_vidstab =
                ffmpeg_has_filter("vidstabdetect").await && ffmpeg_has_filter("vidstabtransform").await;
            if has_vidstab {
                let trf_path = std::env::temp_dir().join(format!("videospro_stab_{job_id}.trf"));
                let trf_escaped = trf_path
                    .to_string_lossy()
                    .replace('\\', "\\\\")
                    .replace(':', "\\:");
                // Pass 1: vidstabdetect
                emit_progress(
                    app,
                    &job_id,
                    "ai_studio",
                    "running",
                    10.0,
                    "Geçiş 1/2: Hareket vektörleri analiz ediliyor...",
                    None,
                );
                let mut pass1 = vec!["-y".into(), "-hide_banner".into()];
                push_trim_input_args(&mut pass1, &req.input_path, req.start_seconds, req.end_seconds);
                pass1.extend([
                    "-vf".into(),
                    format!("vidstabdetect=shakiness=7:accuracy=15:result='{trf_escaped}'"),
                    "-f".into(),
                    "null".into(),
                    "-".into(),
                ]);
                run_ffmpeg_with_progress(app, state, &job_id, "ai_studio", &pass1, total_dur).await?;

                // Pass 2: vidstabtransform
                emit_progress(
                    app,
                    &job_id,
                    "ai_studio",
                    "running",
                    55.0,
                    "Geçiş 2/2: Video stabilize ediliyor...",
                    None,
                );
                let vf = format!("vidstabtransform=smoothing=18:input='{trf_escaped}',unsharp=5:5:0.65:3:3:0.35");
                let res = run_ai_video_encode_with_fallback(
                    app,
                    state,
                    &job_id,
                    &req.input_path,
                    &req.output_path,
                    &vf,
                    12000,
                    false,
                    req.start_seconds,
                    req.end_seconds,
                    total_dur,
                )
                .await;
                let _ = std::fs::remove_file(&trf_path);
                let enc_label = res?;
                engine_used = format!("2-Geçişli VidStab + {enc_label}");
            } else {
                state
                    .push_log(
                        app,
                        "info",
                        "ai_studio",
                        "vidstab filtresi FFmpeg derlemesinde yok; yerleşik FFmpeg deshake stabilizasyon motoru kullanılıyor...",
                    )
                    .await;
                emit_progress(
                    app,
                    &job_id,
                    "ai_studio",
                    "running",
                    25.0,
                    "Yerleşik deshake motoru ile video stabilize ediliyor...",
                    None,
                );
                let max_shift = (probe.width.unwrap_or(640).min(probe.height.unwrap_or(360)) / 4).clamp(8, 32);
                let blocksize = if max_shift >= 16 { 16 } else { 8 };
                let vf = format!(
                    "deshake=rx={max_shift}:ry={max_shift}:edge=mirror:blocksize={blocksize}:contrast=100:search=exhaustive,unsharp=5:5:0.55:3:3:0.25"
                );
                let enc_label = run_ai_video_encode_with_fallback(
                    app,
                    state,
                    &job_id,
                    &req.input_path,
                    &req.output_path,
                    &vf,
                    12000,
                    false,
                    req.start_seconds,
                    req.end_seconds,
                    total_dur,
                )
                .await?;
                engine_used = format!("Yerleşik Deshake Stabilizasyon + {enc_label}");
            }
        }
        other => return Err(format!("Bilinmeyen AI işlem türü: {other}")),
    }

    let elapsed_ms = start_ts.elapsed().as_millis();
    emit_progress(
        app,
        &job_id,
        "ai_studio",
        "completed",
        100.0,
        format!("AI işlemi tamamlandı: {engine_used}"),
        Some(req.output_path.clone()),
    );
    state
        .push_log(
            app,
            "success",
            "ai_studio",
            format!("AI tamamlandı ({elapsed_ms} ms, {engine_used}): {}", req.output_path),
        )
        .await;

    Ok(AiJobResult {
        job_id,
        output_path: req.output_path,
        engine_used,
        elapsed_ms,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn model_url_rejects_insecure_http_and_accepts_https() {
        assert!(validate_https_model_url("http://convertermodels-download.aiarty.com/model.onnx").is_err());
        assert!(validate_https_model_url("ftp://example.com/model.onnx").is_err());
        assert!(validate_https_model_url("https://huggingface.co/model.mlpackage").is_ok());
    }

    #[test]
    fn sha256_verification_accepts_exact_and_rejects_tampered_file() {
        let dir = std::env::temp_dir().join("videospro_test_sha256");
        let _ = std::fs::create_dir_all(&dir);
        let file_path = dir.join("model.bin");
        std::fs::write(&file_path, b"VideoSPRO-Model-Weights-v1").unwrap();

        let exact = compute_file_sha256(&file_path).unwrap();
        assert_eq!(exact.len(), 64);
        assert!(verify_sha256_file(&file_path, &exact).is_ok());

        // Tamper 1 byte and verify negative oracle fails!
        std::fs::write(&file_path, b"VideoSPRO-Model-Weights-v2").unwrap();
        let err = verify_sha256_file(&file_path, &exact).unwrap_err();
        assert!(err.contains("SHA-256"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn real_ai_super_resolution_8bit_input_succeeds() {
        let Some(ffmpeg) = find_binary("ffmpeg") else {
            panic!("ffmpeg must be installed for integration verification");
        };
        let dir = std::env::temp_dir().join("videospro_test_ai_sr");
        let _ = std::fs::create_dir_all(&dir);
        let in_mp4 = dir.join("sample_8bit_in.mp4");
        let out_mp4 = dir.join("sample_sr_2x_out.mp4");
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
        let req = AiJobRequest {
            task_type: "super_resolution".into(),
            input_path: in_mp4.to_string_lossy().to_string(),
            output_path: out_mp4.to_string_lossy().to_string(),
            engine: "metal_gpu".into(),
            scale: 2,
            fps_multiplier: 2,
            min_ssim: 0.72,
            denoise_strength: 0.25,
            sharpness: 0.6,
            coreml_model_path: None,
            start_seconds: None,
            end_seconds: None,
        };
        let res = run_ai_job(None, &state, "test-ai-sr".into(), req).await.unwrap();
        assert!(Path::new(&res.output_path).is_file());
        let out_probe = probe_media(&res.output_path).await.unwrap();
        assert_eq!(out_probe.width, Some(640));
        assert_eq!(out_probe.height, Some(368));
        assert_eq!(out_probe.video_codec.as_deref(), Some("hevc"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn real_ai_video_stabilization_works_without_vidstab() {
        let Some(ffmpeg) = find_binary("ffmpeg") else {
            panic!("ffmpeg must be installed for integration verification");
        };
        let dir = std::env::temp_dir().join("videospro_test_ai_stab");
        let _ = std::fs::create_dir_all(&dir);
        let in_mp4 = dir.join("sample_portrait_in.mp4");
        let out_mp4 = dir.join("sample_stab_out.mp4");
        let _ = std::fs::remove_file(&in_mp4);
        let _ = std::fs::remove_file(&out_mp4);

        let status = Command::new(&ffmpeg)
            .args([
                "-y",
                "-f",
                "lavfi",
                "-i",
                "testsrc=duration=1.0:size=288x512:rate=30",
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
        assert!(status.success(), "Failed generating synthetic 9:16 portrait MP4");

        let state = AppState::default();
        let req = AiJobRequest {
            task_type: "video_stabilization".into(),
            input_path: in_mp4.to_string_lossy().to_string(),
            output_path: out_mp4.to_string_lossy().to_string(),
            engine: "metal_gpu".into(),
            scale: 1,
            fps_multiplier: 2,
            min_ssim: 0.72,
            denoise_strength: 0.25,
            sharpness: 0.6,
            coreml_model_path: None,
            start_seconds: None,
            end_seconds: None,
        };
        let res = run_ai_job(None, &state, "test-ai-stab".into(), req).await.unwrap();
        assert!(Path::new(&res.output_path).is_file());
        let out_probe = probe_media(&res.output_path).await.unwrap();
        assert_eq!(out_probe.width, Some(288));
        assert_eq!(out_probe.height, Some(512));
        assert_eq!(out_probe.video_codec.as_deref(), Some("hevc"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn extract_mlpackage_zip_unpacks_verified_bundle() {
        let dir = std::env::temp_dir().join("videospro_test_extract_mlpkg");
        let _ = std::fs::remove_dir_all(&dir);
        let src_pkg = dir.join("SourceModel.mlpackage");
        std::fs::create_dir_all(src_pkg.join("Data")).unwrap();
        std::fs::write(src_pkg.join("Manifest.json"), b"{}").unwrap();
        std::fs::write(src_pkg.join("Data/weights.bin"), b"weights").unwrap();

        let zip_path = dir.join("test_model.mlpackage.zip");
        let zip_status = Command::new("/usr/bin/ditto")
            .args([
                "-c",
                "-k",
                "--keepParent",
                &src_pkg.to_string_lossy(),
                &zip_path.to_string_lossy(),
            ])
            .status()
            .await
            .unwrap();
        assert!(zip_status.success(), "ditto zip creation failed");
        let _ = std::fs::remove_dir_all(&src_pkg);

        let target_pkg = dir.join("coreml_esrgan_x4v3.mlpackage");
        let unpacked = extract_mlpackage_zip(&zip_path, &target_pkg).await.unwrap();
        assert_eq!(unpacked, target_pkg);
        assert!(target_pkg.is_dir());
        assert!(target_pkg.join("Manifest.json").is_file());
        assert!(target_pkg.join("Data/weights.bin").is_file());
        assert!(!zip_path.exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn real_batch_image_ai_enhances_multiple_images() {
        let Some(ffmpeg) = find_binary("ffmpeg") else { return; };
        let dir = std::env::temp_dir().join("videospro_test_batch_img_ai");
        let _ = std::fs::remove_dir_all(&dir);
        let out_dir = dir.join("out");
        std::fs::create_dir_all(&dir).unwrap();
        let img1 = dir.join("a.png");
        let img2 = dir.join("b.png");
        for p in [&img1, &img2] {
            let st = Command::new(&ffmpeg)
                .args(["-y", "-f", "lavfi", "-i", "testsrc=size=128x72:rate=1", "-frames:v", "1", p.to_str().unwrap()])
                .status().await.unwrap();
            assert!(st.success());
        }
        let state = AppState::default();
        let res = run_batch_image_ai(
            None,
            &state,
            BatchImageAiRequest {
                inputs: vec![img1.to_string_lossy().to_string(), img2.to_string_lossy().to_string()],
                output_dir: out_dir.to_string_lossy().to_string(),
                engine: "metal_gpu".into(),
                scale: 2,
                sharpness: 0.4,
                denoise_strength: 0.2,
                coreml_model_path: None,
            },
        ).await.unwrap();
        assert_eq!(res.len(), 2);
        assert!(res.iter().all(|r| r.success && r.output_path.as_deref().map(|p| Path::new(p).is_file()).unwrap_or(false)));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn real_ai_frame_interpolation_audio_denoise_and_trim_succeed() {
        let Some(ffmpeg) = find_binary("ffmpeg") else { return; };
        let dir = std::env::temp_dir().join("videospro_test_ai_extra");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let in_mp4 = dir.join("in.mp4");
        let st = Command::new(&ffmpeg)
            .args([
                "-y", "-f", "lavfi", "-i", "testsrc=duration=1.0:size=160x90:rate=15",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=1.0",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
                in_mp4.to_str().unwrap(),
            ])
            .status().await.unwrap();
        assert!(st.success(), "Failed generating synthetic 15fps MP4");

        let state = AppState::default();
        let in_str = in_mp4.to_string_lossy().to_string();

        // 1. Frame interpolation (MEMC 2x: 15 -> 30 fps)
        let memc_out = dir.join("memc.mp4");
        let memc_res = run_ai_job(None, &state, "ai-memc".into(), AiJobRequest {
            task_type: "frame_interpolation".into(),
            input_path: in_str.clone(),
            output_path: memc_out.to_string_lossy().to_string(),
            engine: "metal_gpu".into(),
            scale: 1,
            fps_multiplier: 2,
            min_ssim: 0.72,
            denoise_strength: 0.2,
            sharpness: 0.3,
            coreml_model_path: None,
            start_seconds: None,
            end_seconds: None,
        }).await.unwrap();
        assert!(Path::new(&memc_res.output_path).is_file());
        let p = probe_media(&memc_res.output_path).await.unwrap();
        assert_eq!(p.video_codec.as_deref(), Some("hevc"));
        assert!(p.fps.unwrap_or(0.0) >= 25.0, "Expected interpolated fps >= 25, got {:?}", p.fps);

        // 2. Audio denoise (afftdn + video copy)
        let dn_out = dir.join("denoise.mp4");
        let dn_res = run_ai_job(None, &state, "ai-dn".into(), AiJobRequest {
            task_type: "audio_denoise".into(),
            input_path: in_str.clone(),
            output_path: dn_out.to_string_lossy().to_string(),
            engine: "metal_gpu".into(),
            scale: 1,
            fps_multiplier: 2,
            min_ssim: 0.72,
            denoise_strength: 0.5,
            sharpness: 0.0,
            coreml_model_path: None,
            start_seconds: None,
            end_seconds: None,
        }).await.unwrap();
        assert!(Path::new(&dn_res.output_path).is_file());
        let p = probe_media(&dn_res.output_path).await.unwrap();
        assert_eq!(p.video_codec.as_deref(), Some("h264"));
        assert_eq!(p.audio_codec.as_deref(), Some("aac"));

        // 3. Super resolution with trim (0.2s -> 0.7s)
        let trim_out = dir.join("sr_trim.mp4");
        let trim_res = run_ai_job(None, &state, "ai-sr-trim".into(), AiJobRequest {
            task_type: "super_resolution".into(),
            input_path: in_str,
            output_path: trim_out.to_string_lossy().to_string(),
            engine: "metal_gpu".into(),
            scale: 2,
            fps_multiplier: 2,
            min_ssim: 0.72,
            denoise_strength: 0.1,
            sharpness: 0.4,
            coreml_model_path: None,
            start_seconds: Some(0.2),
            end_seconds: Some(0.7),
        }).await.unwrap();
        assert!(Path::new(&trim_res.output_path).is_file());
        let p = probe_media(&trim_res.output_path).await.unwrap();
        assert!(p.duration_seconds < 0.85, "Expected trimmed duration < 0.85s, got {}", p.duration_seconds);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
