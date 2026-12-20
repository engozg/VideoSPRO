import { Film, FolderOpen, Play, Scissors, Sliders } from "lucide-react";
import { useState } from "react";
import {
  api,
  deriveOutputPath,
  formatBytes,
  formatDuration,
  pickOpenFile,
  pickSaveFile,
} from "../api/tauri";
import { localizePreset, useI18n } from "../i18n";
import type { ConversionPreset, MediaProbeResult } from "../types/studio";

interface ConverterPageProps {
  presets: ConversionPreset[];
}

export function ConverterPage({ presets }: ConverterPageProps) {
  const { t } = useI18n();
  const [inputPath, setInputPath] = useState("");
  const [outputPath, setOutputPath] = useState("");
  const [selectedPreset, setSelectedPreset] = useState<string>("hevc_10bit_vt");
  const [probe, setProbe] = useState<MediaProbeResult | null>(null);
  const [useVideoToolbox, setUseVideoToolbox] = useState(true);
  const [useSwiftNativeVt, setUseSwiftNativeVt] = useState(false);
  const [autoCopy, setAutoCopy] = useState(false);
  const [useLevel3ScaleVt, setUseLevel3ScaleVt] = useState(true);
  const [targetSizeMb, setTargetSizeMb] = useState("");
  const [targetWidth, setTargetWidth] = useState("");
  const [targetHeight, setTargetHeight] = useState("");
  const [bitrateKbps, setBitrateKbps] = useState("");
  const [startSeconds, setStartSeconds] = useState("");
  const [endSeconds, setEndSeconds] = useState("");
  const [subtitlePath, setSubtitlePath] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activePreset = presets.find((p) => p.id === selectedPreset) ?? presets[0];

  const handleSelectInput = async () => {
    const file = await pickOpenFile([
      { name: t("common.media"), extensions: ["mp4", "mov", "mkv", "webm", "avi", "m4v", "mp3", "wav", "flac"] },
    ]);
    if (!file) return;
    setInputPath(file);
    const ext = activePreset?.extension ?? "mp4";
    setOutputPath(deriveOutputPath(file, activePreset?.id ?? "converted", ext));
    await handleProbe(file);
  };

  const handleProbe = async (pathOverride?: string) => {
    const target = (pathOverride ?? inputPath).trim();
    if (!target) return;
    setErrorMsg(null);
    try {
      const res = await api.probeMedia(target);
      setProbe(res);
      if (!outputPath.trim()) {
        setOutputPath(deriveOutputPath(target, selectedPreset, activePreset?.extension ?? "mp4"));
      }
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handlePresetChange = (preset: ConversionPreset) => {
    setSelectedPreset(preset.id);
    if (inputPath.trim()) {
      setOutputPath(deriveOutputPath(inputPath, preset.id, preset.extension));
    }
  };

  const handleConvert = async () => {
    if (!inputPath.trim() || !outputPath.trim()) {
      setErrorMsg(t("conv.errPaths"));
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(t("conv.started"));
    try {
      const res = await api.startConvert({
        input_path: inputPath.trim(),
        output_path: outputPath.trim(),
        preset_id: selectedPreset,
        use_videotoolbox: useVideoToolbox,
        use_swift_native_vt: useSwiftNativeVt,
        target_width: targetWidth ? Number(targetWidth) : null,
        target_height: targetHeight ? Number(targetHeight) : null,
        bitrate_kbps: bitrateKbps ? Number(bitrateKbps) : null,
        crf: null,
        start_seconds: startSeconds ? Number(startSeconds) : null,
        end_seconds: endSeconds ? Number(endSeconds) : null,
        subtitle_path: subtitlePath.trim() || null,
        auto_copy: autoCopy,
        target_size_mb: targetSizeMb ? Number(targetSizeMb) : null,
        use_level3_gpu_scale: useLevel3ScaleVt,
      });
      setStatusMsg(t("conv.completed", { ms: res.elapsed_ms, path: res.output_path }));
    } catch (e) {
      setErrorMsg(String(e));
      setStatusMsg(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("conv.title")}</h1>
          <p className="page-desc">{t("conv.desc")}</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={handleConvert} disabled={busy}>
          <Play size={15} /> {busy ? t("conv.busy") : t("conv.start")}
        </button>
      </div>

      {errorMsg && <div className="alert-box" style={{ marginBottom: 14 }}>{errorMsg}</div>}
      {statusMsg && (
        <div className="alert-box ok row" style={{ marginBottom: 14, justifyContent: "space-between" }}>
          <span>{statusMsg}</span>
          {outputPath && (
            <button type="button" className="btn" style={{ padding: "4px 10px", fontSize: "12px" }} onClick={() => api.revealInFinder(outputPath)}>
              {t("common.revealFinder")}
            </button>
          )}
        </div>
      )}

      <div className="grid-2" style={{ marginBottom: 16 }}>
        <section className="glass-panel section-card">
          <h2 className="section-title"><Film size={15} color="var(--accent-cyan)" /> {t("conv.sectionFiles")}</h2>
          <div className="field-group">
            <label className="field-label" htmlFor="conv-input">{t("conv.inputLabel")}</label>
            <div className="row">
              <input
                id="conv-input"
                className="input mono"
                value={inputPath}
                onChange={(e) => setInputPath(e.target.value)}
                placeholder="/Users/.../video.mp4"
              />
              <button type="button" className="btn" onClick={handleSelectInput}>
                <FolderOpen size={14} /> {t("common.select")}
              </button>
              <button type="button" className="btn" onClick={() => handleProbe()}>
                {t("common.analyze")}
              </button>
            </div>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="conv-output">{t("conv.outputLabel")}</label>
            <div className="row">
              <input
                id="conv-output"
                className="input mono"
                value={outputPath}
                onChange={(e) => setOutputPath(e.target.value)}
                placeholder="/Users/.../video_hevc.mp4"
              />
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const chosen = await pickSaveFile(outputPath || "output.mp4");
                  if (chosen) setOutputPath(chosen);
                }}
              >
                {t("common.saveAs")}
              </button>
            </div>
          </div>

          {probe && (
            <div className="glass-card" style={{ padding: 12, fontSize: "12.5px" }}>
              <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                <span className="pill cyan">{t("conv.probeVideo", { codec: probe.video_codec ?? t("conv.probeNone") })}</span>
                {probe.width && probe.height && (
                  <span className="pill">{probe.width}×{probe.height}</span>
                )}
                {probe.fps && <span className="pill">{probe.fps} FPS</span>}
                <span className="pill">{t("conv.probeDuration", { dur: formatDuration(probe.duration_seconds) })}</span>
                <span className="pill">{t("conv.probeSize", { size: formatBytes(probe.size_bytes) })}</span>
                {probe.audio_codec && <span className="pill ok">{t("conv.probeAudio", { codec: probe.audio_codec })}</span>}
              </div>
            </div>
          )}
        </section>

        <section className="glass-panel section-card">
          <h2 className="section-title"><Scissors size={15} color="var(--accent-indigo)" /> {t("conv.sectionHw")}</h2>
          <div className="row" style={{ marginBottom: 12, flexWrap: "wrap" }}>
            <label className="row" style={{ fontSize: "13px", cursor: "pointer" }}>
              <input type="checkbox" checked={useVideoToolbox} onChange={(e) => setUseVideoToolbox(e.target.checked)} />
              {t("conv.useVt")}
            </label>
            <label className="row" style={{ fontSize: "13px", cursor: "pointer" }}>
              <input type="checkbox" checked={useLevel3ScaleVt} onChange={(e) => setUseLevel3ScaleVt(e.target.checked)} />
              {t("conv.useScaleVt")}
            </label>
            <label className="row" style={{ fontSize: "13px", cursor: "pointer" }}>
              <input type="checkbox" checked={autoCopy} onChange={(e) => setAutoCopy(e.target.checked)} />
              {t("conv.autoCopy")}
            </label>
            <label className="row" style={{ fontSize: "13px", cursor: "pointer" }}>
              <input type="checkbox" checked={useSwiftNativeVt} onChange={(e) => setUseSwiftNativeVt(e.target.checked)} />
              {t("conv.swiftVt")}
            </label>
          </div>

          <div className="grid-2" style={{ marginBottom: 12 }}>
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="conv-target-mb">{t("conv.targetMb")}</label>
              <input
                id="conv-target-mb"
                className="input tabular"
                placeholder={t("conv.targetMbPlaceholder")}
                value={targetSizeMb}
                onChange={(e) => setTargetSizeMb(e.target.value)}
              />
            </div>
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="conv-br">{t("conv.manualBitrate")}</label>
              <input id="conv-br" className="input tabular" placeholder={String(activePreset?.default_bitrate_kbps ?? t("conv.auto"))} value={bitrateKbps} onChange={(e) => setBitrateKbps(e.target.value)} />
            </div>
          </div>

          <div className="grid-2">
            <div className="field-group">
              <label className="field-label" htmlFor="conv-w">{t("conv.width")}</label>
              <input id="conv-w" className="input tabular" placeholder={t("conv.originalSize")} value={targetWidth} onChange={(e) => setTargetWidth(e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="conv-h">{t("conv.height")}</label>
              <input id="conv-h" className="input tabular" placeholder={t("conv.originalSize")} value={targetHeight} onChange={(e) => setTargetHeight(e.target.value)} />
            </div>
          </div>

          <div className="grid-2">
            <div className="field-group">
              <label className="field-label" htmlFor="conv-ss">{t("conv.startSec")}</label>
              <input id="conv-ss" className="input tabular" placeholder="0" value={startSeconds} onChange={(e) => setStartSeconds(e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="conv-to">{t("conv.endSec")}</label>
              <input id="conv-to" className="input tabular" placeholder={t("conv.untilEnd")} value={endSeconds} onChange={(e) => setEndSeconds(e.target.value)} />
            </div>
          </div>

          <div className="field-group" style={{ marginBottom: 0 }}>
            <label className="field-label" htmlFor="conv-sub">{t("conv.subtitleLabel")}</label>
            <div className="row">
              <input id="conv-sub" className="input mono" placeholder="/Users/.../subtitle.srt" value={subtitlePath} onChange={(e) => setSubtitlePath(e.target.value)} />
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const sub = await pickOpenFile([{ name: t("common.subtitle"), extensions: ["srt", "ass", "vtt"] }]);
                  if (sub) setSubtitlePath(sub);
                }}
              >
                {t("common.select")}
              </button>
            </div>
          </div>
        </section>
      </div>

      <section className="glass-panel section-card">
        <h2 className="section-title"><Sliders size={15} color="var(--accent-emerald)" /> {t("conv.profilesTitle", { count: presets.length })}</h2>
        <div className="preset-grid">
          {presets.map((raw) => {
            const p = localizePreset(raw, t);
            return (
              <button
                key={p.id}
                type="button"
                className={`preset-card ${selectedPreset === p.id ? "selected" : ""}`}
                onClick={() => handlePresetChange(raw)}
              >
                <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
                  <span className="pill" style={{ fontSize: "10.5px", padding: "2px 7px" }}>{p.category}</span>
                  <span className="mono" style={{ fontSize: "11px", color: "var(--accent-cyan)" }}>.{p.extension}</span>
                </div>
                <div style={{ fontWeight: 600, fontSize: "13px", marginBottom: 4 }}>{p.name}</div>
                <div style={{ fontSize: "11.5px", color: "var(--text-secondary)", lineHeight: 1.35 }}>{p.description}</div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
