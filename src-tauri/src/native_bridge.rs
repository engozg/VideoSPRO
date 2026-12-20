use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LogEntry {
    pub id: String,
    pub timestamp_ms: u128,
    pub level: String,
    pub module: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobProgressEvent {
    pub job_id: String,
    pub module: String,
    pub status: String, // "running" | "completed" | "failed" | "cancelled"
    pub progress: f64,
    pub message: String,
    pub output_path: Option<String>,
    #[serde(default)]
    pub fps: Option<f64>,
    #[serde(default)]
    pub speed: Option<String>,
    #[serde(default)]
    pub bitrate: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolchainStatus {
    pub native_swift_path: Option<String>,
    pub ffmpeg_path: Option<String>,
    pub ffprobe_path: Option<String>,
    pub yt_dlp_path: Option<String>,
}

pub struct ActiveChild {
    pub pid: u32,
    #[allow(dead_code)]
    pub module: String,
    pub graceful_sigint: bool,
}

#[derive(Default)]
pub struct AppState {
    pub active_jobs: Arc<Mutex<HashMap<String, ActiveChild>>>,
    pub logs: Arc<Mutex<Vec<LogEntry>>>,
}

impl AppState {
    pub async fn push_log(
        &self,
        app: Option<&AppHandle>,
        level: &str,
        module: &str,
        message: impl Into<String>,
    ) {
        let msg = message.into();
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let entry = LogEntry {
            id: uuid::Uuid::new_v4().to_string(),
            timestamp_ms: ts,
            level: level.to_string(),
            module: module.to_string(),
            message: msg,
        };
        {
            let mut logs = self.logs.lock().await;
            logs.push(entry.clone());
            if logs.len() > 300 {
                let drain_count = logs.len() - 300;
                logs.drain(0..drain_count);
            }
        }
        if let Some(handle) = app {
            let _ = handle.emit("studio-log", &entry);
        }
    }

    pub async fn register_child(&self, job_id: &str, pid: u32, module: &str, graceful_sigint: bool) {
        let mut map = self.active_jobs.lock().await;
        map.insert(
            job_id.to_string(),
            ActiveChild {
                pid,
                module: module.to_string(),
                graceful_sigint,
            },
        );
    }

    pub async fn unregister_child(&self, job_id: &str) {
        let mut map = self.active_jobs.lock().await;
        map.remove(job_id);
    }

    pub async fn cancel_job(&self, job_id: &str) -> Result<bool, String> {
        let entry = {
            let map = self.active_jobs.lock().await;
            map.get(job_id).map(|c| (c.pid, c.graceful_sigint))
        };
        if let Some((pid, graceful)) = entry {
            let sig = if graceful { "-INT" } else { "-TERM" };
            let status = Command::new("/bin/kill")
                .args([sig, &pid.to_string()])
                .status()
                .await
                .map_err(|e| format!("İşlem durdurulamadı: {e}"))?;
            Ok(status.success())
        } else {
            Ok(false)
        }
    }
}

pub fn emit_progress(
    app: Option<&AppHandle>,
    job_id: &str,
    module: &str,
    status: &str,
    progress: f64,
    message: impl Into<String>,
    output_path: Option<String>,
) {
    emit_progress_with_telemetry(app, job_id, module, status, progress, message, output_path, None, None, None);
}

#[allow(clippy::too_many_arguments)]
pub fn emit_progress_with_telemetry(
    app: Option<&AppHandle>,
    job_id: &str,
    module: &str,
    status: &str,
    progress: f64,
    message: impl Into<String>,
    output_path: Option<String>,
    fps: Option<f64>,
    speed: Option<String>,
    bitrate: Option<String>,
) {
    if let Some(handle) = app {
        let payload = JobProgressEvent {
            job_id: job_id.to_string(),
            module: module.to_string(),
            status: status.to_string(),
            progress,
            message: message.into(),
            output_path,
            fps,
            speed,
            bitrate,
        };
        let _ = handle.emit("job-progress", &payload);
    }
}

pub fn find_binary(name: &str) -> Option<PathBuf> {
    if name == "videospro-native" {
        if let Ok(override_path) = std::env::var("VIDEOSPRO_NATIVE_BIN") {
            let candidate = PathBuf::from(override_path);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                candidates.push(dir.join("videospro-native"));
                candidates.push(dir.join("../Resources/videospro-native"));
                candidates.push(dir.join("../Resources/resources/videospro-native"));
            }
        }
        if let Ok(cwd) = std::env::current_dir() {
            candidates.push(cwd.join("native-swift/.build/release/videospro-native"));
            candidates.push(cwd.join("../native-swift/.build/release/videospro-native"));
            candidates.push(cwd.join("native-swift/.build/debug/videospro-native"));
            candidates.push(cwd.join("../native-swift/.build/debug/videospro-native"));
        }
        for c in candidates {
            if c.is_file() {
                return Some(c);
            }
        }
    }

    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let full = dir.join(name);
            if full.is_file() {
                return Some(full);
            }
        }
    }

    for prefix in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"] {
        let full = Path::new(prefix).join(name);
        if full.is_file() {
            return Some(full);
        }
    }
    None
}

pub fn discover_toolchain() -> ToolchainStatus {
    ToolchainStatus {
        native_swift_path: find_binary("videospro-native").map(|p| p.display().to_string()),
        ffmpeg_path: find_binary("ffmpeg").map(|p| p.display().to_string()),
        ffprobe_path: find_binary("ffprobe").map(|p| p.display().to_string()),
        yt_dlp_path: find_binary("yt-dlp").map(|p| p.display().to_string()),
    }
}

pub async fn run_native_json<T: serde::de::DeserializeOwned>(args: &[&str]) -> Result<T, String> {
    let bin = find_binary("videospro-native")
        .ok_or_else(|| "Yerel Swift motoru (videospro-native) bulunamadı.".to_string())?;
    let output = Command::new(&bin)
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .await
        .map_err(|e| format!("Yerel Swift motoru çalıştırılamadı: {e}"))?;

    if !output.status.success() {
        let err_txt = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if err_txt.is_empty() {
            format!("Yerel Swift komutu başarısız oldu (kod: {:?}).", output.status.code())
        } else {
            err_txt
        });
    }

    let stdout_str = String::from_utf8_lossy(&output.stdout);
    let last_line = stdout_str
        .lines()
        .rev()
        .find(|l| !l.trim().is_empty())
        .ok_or_else(|| "Yerel Swift motoru boş çıktı döndürdü.".to_string())?;

    serde_json::from_str::<T>(last_line)
        .map_err(|e| format!("Yerel Swift JSON çıktısı çözümlenemedi: {e} | Ham: {last_line}"))
}

pub async fn stream_native_jsonl<T: serde::de::DeserializeOwned>(
    app: Option<&AppHandle>,
    state: &AppState,
    job_id: &str,
    module: &str,
    args: &[String],
) -> Result<T, String> {
    let bin = find_binary("videospro-native")
        .ok_or_else(|| "Yerel Swift motoru (videospro-native) bulunamadı.".to_string())?;

    let mut child = Command::new(&bin)
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Yerel Swift işlemi başlatılamadı: {e}"))?;

    if let Some(pid) = child.id() {
        state.register_child(job_id, pid, module, true).await;
    }

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Swift stdout akışı alınamadı.".to_string())?;
    let mut reader = BufReader::new(stdout).lines();
    let mut final_line: Option<String> = None;

    while let Ok(Some(line)) = reader.next_line().await {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
            if val.get("event").and_then(|v| v.as_str()) == Some("progress") {
                if let Some(pct) = val.get("progress").and_then(|v| v.as_f64()) {
                    emit_progress(
                        app,
                        job_id,
                        module,
                        "running",
                        pct,
                        format!("İşleniyor: %{pct:.1}"),
                        None,
                    );
                    continue;
                }
            }
        }
        final_line = Some(trimmed.to_string());
    }

    let status = child
        .wait_with_output()
        .await
        .map_err(|e| format!("Swift işlemi beklenirken hata oluştu: {e}"))?;
    state.unregister_child(job_id).await;

    if !status.status.success() {
        let err = String::from_utf8_lossy(&status.stderr).trim().to_string();
        return Err(if err.is_empty() {
            "Yerel Swift işlemi başarısız oldu.".to_string()
        } else {
            err
        });
    }

    let raw = final_line.ok_or_else(|| "Swift işlemi sonuç JSON'ı üretmedi.".to_string())?;
    serde_json::from_str::<T>(&raw)
        .map_err(|e| format!("Swift sonuç JSON'ı çözümlenemedi: {e}"))
}
