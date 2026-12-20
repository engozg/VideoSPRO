import { HardDrive, Shield } from "lucide-react";
import { useI18n } from "../i18n";
import type { HardwareHudResponse, JobProgressEvent } from "../types/studio";

interface HardwareHudProps {
  hud: HardwareHudResponse | null;
  activeJob?: JobProgressEvent | null;
  onRefresh: () => void;
}

export function HardwareHud({ hud, activeJob, onRefresh }: HardwareHudProps) {
  const { t } = useI18n();
  const gpu = hud?.native?.gpuName ?? t("hud.gpuChecking");
  const vt = hud?.native?.videoToolbox;
  const hasFfmpeg = Boolean(hud?.toolchain?.ffmpeg_path);
  const hasSwift = Boolean(hud?.toolchain?.native_swift_path);
  const hasYtdlp = Boolean(hud?.toolchain?.yt_dlp_path);

  return (
    <header className="hud-bar">
      <div className="hud-pills">
        <span className="hud-item">
          <span className={`status-dot ${hud?.native?.metalSupported ? "blue" : "warn"}`} />
          {gpu}
        </span>
        <span className="hud-item">
          <span className="status-dot ok" />
          CoreML: {hud?.native?.coremlComputeUnits ?? "all"} (ANE)
        </span>
        <span className="hud-item">
          <span className={`status-dot ${vt?.hevcDecode ? "ok" : "warn"}`} />
          VideoToolbox: {vt?.hevcDecode ? "HEVC/H.264" : t("hud.checking")}
          {vt?.av1Decode ? " + AV1" : ""}
        </span>
        <span className="hud-item">
          <span className={`status-dot ${hasSwift ? "ok" : "warn"}`} />
          Swift: {hasSwift ? t("hud.ready") : t("hud.missing")}
        </span>
        <span className="hud-item">
          <span className={`status-dot ${hasFfmpeg ? "ok" : "warn"}`} />
          FFmpeg: {hasFfmpeg ? t("hud.ready") : t("hud.missing")}
        </span>
        <span className="hud-item">
          <span className={`status-dot ${hasYtdlp ? "ok" : "warn"}`} />
          yt-dlp: {hasYtdlp ? t("hud.ready") : t("hud.missing")}
        </span>
      </div>

      <div className="row">
        {activeJob && (activeJob.speed || activeJob.fps) && (
          <span className="pill cyan mono tabular" style={{ fontSize: "11px" }}>
            {activeJob.speed ? activeJob.speed : ""}
            {activeJob.speed && activeJob.fps ? " • " : ""}
            {activeJob.fps ? `${activeJob.fps.toFixed(0)} FPS` : ""}
          </span>
        )}
        <span className="hud-item">
          <Shield size={12} color="var(--accent-emerald)" /> Strict HTTPS • SHA-256
        </span>
        <button type="button" className="btn" onClick={onRefresh} style={{ padding: "5px 10px", fontSize: "12px" }}>
          <HardDrive size={13} /> {t("hud.refresh")}
        </button>
      </div>
    </header>
  );
}
