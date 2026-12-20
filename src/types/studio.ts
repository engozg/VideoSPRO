export type StudioTab =
  | "converter"
  | "toolbox"
  | "ai_studio"
  | "recorder"
  | "downloader"
  | "metadata";

export interface HardwareHudResponse {
  native: {
    cpuBrand: string;
    architecture: string;
    physicalMemoryBytes?: number;
    processorCount?: number;
    macosVersion?: string;
    gpuName: string;
    metalSupported: boolean;
    coremlComputeUnits: string;
    screenCaptureKitAvailable: boolean;
    videoToolbox?: {
      h264Decode: boolean;
      hevcDecode: boolean;
      proresDecode: boolean;
      av1Decode: boolean;
    };
    error?: string;
  };
  toolchain: {
    native_swift_path: string | null;
    ffmpeg_path: string | null;
    ffprobe_path: string | null;
    yt_dlp_path: string | null;
  };
}

export interface ConversionPreset {
  id: string;
  name: string;
  category: string;
  extension: string;
  video_codec: string;
  audio_codec: string;
  default_bitrate_kbps: number | null;
  default_crf: number | null;
  supports_videotoolbox: boolean;
  description: string;
}

export interface MediaProbeResult {
  path: string;
  format_name: string;
  duration_seconds: number;
  size_bytes: number;
  bit_rate: number | null;
  video_codec: string | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  audio_codec: string | null;
  sample_rate: number | null;
  channels: number | null;
  tags: Record<string, string>;
}

export interface ConvertRequest {
  input_path: string;
  output_path: string;
  preset_id: string;
  use_videotoolbox: boolean;
  use_swift_native_vt: boolean;
  target_width: number | null;
  target_height: number | null;
  bitrate_kbps: number | null;
  crf: number | null;
  start_seconds: number | null;
  end_seconds: number | null;
  subtitle_path: string | null;
  auto_copy?: boolean;
  target_size_mb?: number | null;
  use_level3_gpu_scale?: boolean;
}

export interface ConvertResult {
  job_id: string;
  output_path: string;
  elapsed_ms: number;
}

export interface AiModelCatalogItem {
  id: string;
  name: string;
  category: string;
  backend: string;
  scale: number;
  alignment_multiple: number;
  url: string;
  sha256: string;
  size_mb: number;
  local_path: string | null;
  downloaded: boolean;
  description: string;
}

export interface AiJobRequest {
  task_type: "super_resolution" | "frame_interpolation" | "audio_denoise" | "video_stabilization";
  input_path: string;
  output_path: string;
  engine: "coreml_ane" | "metal_gpu" | "cpu";
  scale: number;
  fps_multiplier: number;
  min_ssim: number;
  denoise_strength: number;
  sharpness: number;
  coreml_model_path: string | null;
  start_seconds?: number | null;
  end_seconds?: number | null;
}

export interface AiJobResult {
  job_id: string;
  output_path: string;
  engine_used: string;
  elapsed_ms: number;
}

export interface PreviewPair {
  before_data_uri: string;
  after_data_uri: string;
  gpu_name: string;
  input_width: number;
  input_height: number;
  output_width: number;
  output_height: number;
  elapsed_ms: number;
}

export interface TilePlanResult {
  inputWidth: number;
  inputHeight: number;
  scale: number;
  mode: string;
  alignmentMultiple: number;
  alignedWidth: number;
  alignedHeight: number;
  tileWidth: number;
  tileHeight: number;
  overlap: number;
  tiles: Array<{ x: number; y: number; width: number; height: number }>;
}

export interface CaptureSourcesReport {
  permissionGranted: boolean;
  errorMessage?: string | null;
  displays: Array<{ displayID: number; width: number; height: number; frameRateHint: number }>;
  windows: Array<{ windowID: number; title: string; ownerName: string; width: number; height: number }>;
  cameras?: Array<{ uniqueID: string; localizedName: string }>;
}

export interface RecordingFileEntry {
  name: string;
  path: string;
  size_bytes: number;
}

export interface DownloadInspectResult {
  title: string;
  uploader: string | null;
  duration_seconds: number | null;
  thumbnail: string | null;
  webpage_url: string;
  is_playlist: boolean;
  playlist_count: number;
  formats: Array<{
    format_id: string;
    ext: string;
    resolution: string;
    vcodec: string;
    acodec: string;
    filesize_approx: number | null;
    format_note: string;
  }>;
}

export interface OnlineMetadataMatch {
  title: string;
  artist: string | null;
  album: string | null;
  genre: string | null;
  release_year: string | null;
  description: string | null;
  artwork_url: string | null;
}

export interface SecurityAuditSummary {
  entitlements_valid: boolean;
  https_only_models: boolean;
  sha256_verification: boolean;
  zero_shell_execution: boolean;
  coreml_compute_units: string;
  screencapturekit_native: boolean;
}

export interface JobProgressEvent {
  job_id: string;
  module: string;
  status: "running" | "completed" | "failed" | "cancelled";
  progress: number;
  message: string;
  output_path?: string | null;
  fps?: number | null;
  speed?: string | null;
  bitrate?: string | null;
}

export interface ToolboxRequest {
  tool:
    | "crop"
    | "rotate_flip"
    | "fisheye"
    | "color_effects"
    | "speed_sync"
    | "watermark"
    | "merge"
    | "split"
    | "snapshot"
    | "hls_m3u8"
    | "lossless_mkv"
    | "stereo_3d_to_2d";
  input_path: string;
  extra_inputs?: string[];
  output_path: string;
  crop_w?: number | null;
  crop_h?: number | null;
  crop_x?: number | null;
  crop_y?: number | null;
  rotate_mode?: string | null;
  fisheye_k1?: number | null;
  fisheye_k2?: number | null;
  brightness?: number | null;
  contrast?: number | null;
  saturation?: number | null;
  gamma?: number | null;
  deinterlace?: boolean | null;
  speed_factor?: number | null;
  audio_delay_sec?: number | null;
  watermark_text?: string | null;
  watermark_image_path?: string | null;
  watermark_position?: string | null;
  watermark_opacity?: number | null;
  watermark_font_size?: number | null;
  split_segments?: number | null;
  split_seconds?: number | null;
  snapshot_sec?: number | null;
  hls_segment_sec?: number | null;
  stereo_mode?: string | null;
}

export interface ToolboxResult {
  job_id: string;
  tool: string;
  outputs: string[];
  elapsed_ms: number;
  summary: string;
}

export interface BatchConvertRequest {
  inputs: string[];
  output_dir: string;
  preset_id: string;
  use_videotoolbox: boolean;
  auto_copy?: boolean;
  target_size_mb?: number | null;
  compression_pct?: number | null;
}

export interface BatchItemResult {
  input_path: string;
  output_path: string | null;
  success: boolean;
  error: string | null;
  elapsed_ms: number;
}

export interface BatchImageAiRequest {
  inputs: string[];
  output_dir: string;
  engine: "coreml_ane" | "metal_gpu" | "cpu";
  scale: number;
  sharpness: number;
  denoise_strength: number;
  coreml_model_path: string | null;
}

export interface BatchImageAiItemResult {
  input_path: string;
  output_path: string | null;
  engine_used: string | null;
  success: boolean;
  error: string | null;
}

export interface LogEntry {
  id: string;
  timestamp_ms: number;
  level: string;
  module: string;
  message: string;
}
