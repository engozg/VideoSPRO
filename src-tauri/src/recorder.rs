use crate::native_bridge::{emit_progress, find_binary, run_native_json, AppState};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Stdio;
use tauri::AppHandle;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureSourcesReport {
    pub permission_granted: bool,
    pub error_message: Option<String>,
    pub displays: Vec<serde_json::Value>,
    pub windows: Vec<serde_json::Value>,
    #[serde(default)]
    pub cameras: Vec<serde_json::Value>,
}

fn default_record_mode() -> String {
    "screen".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordStartRequest {
    pub output_path: String,
    pub display_id: Option<u32>,
    pub fps: u32,
    pub codec: String, // "hevc" | "h264"
    pub system_audio: bool,
    pub microphone: bool,
    pub duration_seconds: Option<f64>,
    #[serde(default = "default_record_mode")]
    pub mode: String, // "screen" | "audio_only"
    #[serde(default)]
    pub camera_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordingFileEntry {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
}

pub fn default_recordings_dir() -> PathBuf {
    let base = dirs::video_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("/tmp"));
    base.join("VideoSPRO")
}

pub async fn list_capture_sources() -> Result<CaptureSourcesReport, String> {
    run_native_json(&["list-capture-sources"]).await
}

pub async fn start_recording(
    app: AppHandle,
    state: &AppState,
    req: RecordStartRequest,
) -> Result<String, String> {
    let bin = find_binary("videospro-native")
        .ok_or_else(|| "Yerel Swift kayıt motoru (videospro-native) bulunamadı.".to_string())?;

    let is_audio_only = req.mode == "audio_only";
    let out_path = if req.output_path.trim().is_empty() {
        let dir = default_recordings_dir();
        let _ = std::fs::create_dir_all(&dir);
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let ext = if is_audio_only { "m4a" } else { "mov" };
        dir.join(format!("VideoSPRO_Kayit_{ts}.{ext}"))
            .display()
            .to_string()
    } else {
        req.output_path.clone()
    };

    if let Some(parent) = std::path::Path::new(&out_path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }

    let mut args = vec![
        "record-screen".to_string(),
        "--output".to_string(),
        out_path.clone(),
        "--mode".to_string(),
        if is_audio_only { "audio_only" } else { "screen" }.to_string(),
        "--fps".to_string(),
        req.fps.clamp(15, 120).to_string(),
        "--codec".to_string(),
        req.codec.clone(),
        "--system-audio".to_string(),
        req.system_audio.to_string(),
        "--mic".to_string(),
        req.microphone.to_string(),
    ];
    if let Some(cam) = req.camera_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--camera-id".into());
        args.push(cam.to_string());
    }
    if let Some(did) = req.display_id {
        args.push("--display-id".into());
        args.push(did.to_string());
    }
    if let Some(dur) = req.duration_seconds {
        if dur > 0.0 {
            args.push("--duration".into());
            args.push(format!("{dur:.1}"));
        }
    }

    let job_id = uuid::Uuid::new_v4().to_string();
    let mut child = Command::new(&bin)
        .args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Ekran kaydı başlatılamadı: {e}"))?;

    if let Some(pid) = child.id() {
        state.register_child(&job_id, pid, "recorder", true).await;
    }

    state
        .push_log(
            Some(&app),
            "info",
            "recorder",
            format!("ScreenCaptureKit kaydı başladı → {out_path}"),
        )
        .await;
    emit_progress(
        Some(&app),
        &job_id,
        "recorder",
        "running",
        0.0,
        "Ekran kaydı devam ediyor...",
        Some(out_path.clone()),
    );

    let jobs_arc = state.active_jobs.clone();
    let logs_arc = state.logs.clone();
    let jid = job_id.clone();
    let final_out = out_path.clone();

    tokio::spawn(async move {
        let stdout = child.stdout.take();
        if let Some(s) = stdout {
            let mut lines = BufReader::new(s).lines();
            while let Ok(Some(_)) = lines.next_line().await {}
        }
        let status = child.wait_with_output().await;
        {
            let mut map = jobs_arc.lock().await;
            map.remove(&jid);
        }
        let helper_state = AppState {
            active_jobs: jobs_arc,
            logs: logs_arc,
        };
        match status {
            Ok(out) if out.status.success() => {
                emit_progress(
                    Some(&app),
                    &jid,
                    "recorder",
                    "completed",
                    100.0,
                    "Ekran kaydı başarıyla kaydedildi.",
                    Some(final_out.clone()),
                );
                helper_state
                    .push_log(
                        Some(&app),
                        "success",
                        "recorder",
                        format!("Kayıt dosyası tamamlandı: {final_out}"),
                    )
                    .await;
            }
            Ok(out) => {
                let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                let msg = if err.is_empty() {
                    "Ekran kaydı beklenmeyen bir hata ile sonlandı.".to_string()
                } else {
                    err
                };
                emit_progress(Some(&app), &jid, "recorder", "failed", 0.0, msg.clone(), None);
                helper_state
                    .push_log(Some(&app), "error", "recorder", msg)
                    .await;
            }
            Err(e) => {
                let msg = format!("Kayıt süreci izlenemedi: {e}");
                emit_progress(Some(&app), &jid, "recorder", "failed", 0.0, msg.clone(), None);
            }
        }
    });

    Ok(job_id)
}

pub fn list_recordings() -> Vec<RecordingFileEntry> {
    let dir = default_recordings_dir();
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("kayit.mov")
                .to_string();
            out.push(RecordingFileEntry {
                name,
                path: path.display().to_string(),
                size_bytes,
            });
        }
    }
    out.sort_by(|a, b| b.name.cmp(&a.name));
    out
}
