import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import type {
  AiJobRequest,
  AiJobResult,
  AiModelCatalogItem,
  BatchConvertRequest,
  BatchImageAiItemResult,
  BatchImageAiRequest,
  BatchItemResult,
  CaptureSourcesReport,
  ConversionPreset,
  ConvertRequest,
  ConvertResult,
  DownloadInspectResult,
  HardwareHudResponse,
  LogEntry,
  MediaProbeResult,
  OnlineMetadataMatch,
  PreviewPair,
  RecordingFileEntry,
  SecurityAuditSummary,
  TilePlanResult,
  ToolboxRequest,
  ToolboxResult,
} from "../types/studio";

export const isTauriRuntime = (): boolean =>
  typeof window !== "undefined" &&
  Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__);

export async function pickOpenFile(filters?: Array<{ name: string; extensions: string[] }>): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const res = await open({
    multiple: false,
    filters,
  });
  return typeof res === "string" ? res : null;
}

export async function pickOpenFiles(filters?: Array<{ name: string; extensions: string[] }>): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  const res = await open({
    multiple: true,
    filters,
  });
  if (Array.isArray(res)) return res;
  return typeof res === "string" ? [res] : [];
}

export async function pickDirectory(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const res = await open({ directory: true, multiple: false });
  return typeof res === "string" ? res : null;
}

export async function pickSaveFile(defaultPath: string, filters?: Array<{ name: string; extensions: string[] }>): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return await save({ defaultPath, filters });
}

export const api = {
  getHardwareHud: () => invoke<HardwareHudResponse>("get_hardware_hud"),
  getPresets: () => invoke<ConversionPreset[]>("get_presets"),
  probeMedia: (path: string) => invoke<MediaProbeResult>("cmd_probe_media", { path }),
  startConvert: (request: ConvertRequest) => invoke<ConvertResult>("cmd_start_convert", { request }),
  cancelJob: (jobId: string) => invoke<boolean>("cmd_cancel_job", { jobId }),
  getAiCatalog: () => invoke<AiModelCatalogItem[]>("cmd_get_ai_catalog"),
  downloadAiModel: (url: string, filename: string, expectedSha256: string) =>
    invoke<string>("cmd_download_ai_model", { url, filename, expectedSha256 }),
  runAiJob: (request: AiJobRequest) => invoke<AiJobResult>("cmd_run_ai_job", { request }),
  extractPreviewPair: (params: {
    inputPath: string;
    timestampSec: number;
    scale: number;
    sharpness: number;
    denoise: number;
    coremlModelPath: string | null;
  }) => invoke<PreviewPair>("cmd_extract_preview_pair", params),
  computeTilePlan: (width: number, height: number, scale: number, mode: string) =>
    invoke<TilePlanResult>("cmd_compute_tile_plan", { width, height, scale, mode }),
  listCaptureSources: () => invoke<CaptureSourcesReport>("cmd_list_capture_sources"),
  startRecording: (request: {
    output_path: string;
    display_id: number | null;
    fps: number;
    codec: string;
    system_audio: boolean;
    microphone: boolean;
    duration_seconds: number | null;
    mode?: "screen" | "audio_only";
    camera_id?: string | null;
  }) => invoke<string>("cmd_start_recording", { request }),
  stopRecording: (jobId: string) => invoke<boolean>("cmd_stop_recording", { jobId }),
  listRecordings: () => invoke<RecordingFileEntry[]>("cmd_list_recordings"),
  defaultDirs: () => invoke<Record<string, string>>("cmd_default_dirs"),
  inspectDownloadUrl: (url: string, proxy: string | null) =>
    invoke<DownloadInspectResult>("cmd_inspect_download_url", { url, proxy }),
  startDownload: (request: {
    url: string;
    output_dir: string;
    format_id: string | null;
    audio_only: boolean;
    proxy: string | null;
  }) => invoke<string>("cmd_start_download", { request }),
  readMetadata: (path: string) => invoke<Record<string, string>>("cmd_read_metadata", { path }),
  writeMetadata: (
    inputPath: string,
    outputPath: string,
    tags: {
      title: string | null;
      artist: string | null;
      album: string | null;
      genre: string | null;
      date: string | null;
      comment: string | null;
      description: string | null;
    }
  ) => invoke<string>("cmd_write_metadata", { inputPath, outputPath, tags }),
  searchMetadataOnline: (query: string, entity: string) =>
    invoke<OnlineMetadataMatch[]>("cmd_search_metadata_online", { query, entity }),
  computeSha256: (path: string, expectedSha256: string | null) =>
    invoke<{ path: string; sha256: string; verified: boolean | null }>("cmd_compute_sha256", {
      path,
      expectedSha256,
    }),
  securityAudit: () => invoke<SecurityAuditSummary>("cmd_security_audit"),
  getLogs: () => invoke<LogEntry[]>("cmd_get_logs"),
  revealInFinder: (path: string) => invoke<void>("cmd_reveal_in_finder", { path }),
  runToolboxJob: (request: ToolboxRequest) => invoke<ToolboxResult>("cmd_run_toolbox_job", { request }),
  runBatchConvert: (request: BatchConvertRequest) => invoke<BatchItemResult[]>("cmd_run_batch_convert", { request }),
  runBatchImageAi: (request: BatchImageAiRequest) => invoke<BatchImageAiItemResult[]>("cmd_run_batch_image_ai", { request }),
};

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let val = bytes;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "00:00";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function deriveOutputPath(inputPath: string, suffix: string, ext: string): string {
  if (!inputPath.trim()) return "";
  const dot = inputPath.lastIndexOf(".");
  const stem = dot > 0 ? inputPath.slice(0, dot) : inputPath;
  return `${stem}_${suffix}.${ext}`;
}
