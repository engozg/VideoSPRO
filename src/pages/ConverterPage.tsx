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
import type { ConversionPreset, MediaProbeResult } from "../types/studio";

interface ConverterPageProps {
  presets: ConversionPreset[];
}

export function ConverterPage({ presets }: ConverterPageProps) {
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
      { name: "Medya", extensions: ["mp4", "mov", "mkv", "webm", "avi", "m4v", "mp3", "wav", "flac"] },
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
      setErrorMsg("Lütfen girdi ve çıktı dosya yollarını belirtin.");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg("Dönüştürme başlatıldı...");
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
      setStatusMsg(`Tamamlandı (${res.elapsed_ms} ms): ${res.output_path}`);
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
          <h1 className="page-title">Video &amp; Ses Dönüştürücü</h1>
          <p className="page-desc">
            VideoToolbox donanım hızlandırma ve 10 küratörlü modern profil ile kayıpsız/yüksek verimli dönüştürme.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={handleConvert} disabled={busy}>
          <Play size={15} /> {busy ? "Dönüştürülüyor..." : "Dönüştürmeyi Başlat"}
        </button>
      </div>

      {errorMsg && <div className="alert-box" style={{ marginBottom: 14 }}>{errorMsg}</div>}
      {statusMsg && (
        <div className="alert-box ok row" style={{ marginBottom: 14, justifyContent: "space-between" }}>
          <span>{statusMsg}</span>
          {outputPath && (
            <button type="button" className="btn" style={{ padding: "4px 10px", fontSize: "12px" }} onClick={() => api.revealInFinder(outputPath)}>
              Finder'da Göster
            </button>
          )}
        </div>
      )}

      <div className="grid-2" style={{ marginBottom: 16 }}>
        <section className="glass-panel section-card">
          <h2 className="section-title"><Film size={15} color="var(--accent-cyan)" /> Kaynak &amp; Hedef Dosya</h2>
          <div className="field-group">
            <label className="field-label" htmlFor="conv-input">Girdi Medya Yolu</label>
            <div className="row">
              <input
                id="conv-input"
                className="input mono"
                value={inputPath}
                onChange={(e) => setInputPath(e.target.value)}
                placeholder="/Users/.../video.mp4"
              />
              <button type="button" className="btn" onClick={handleSelectInput}>
                <FolderOpen size={14} /> Seç
              </button>
              <button type="button" className="btn" onClick={() => handleProbe()}>
                Analiz
              </button>
            </div>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="conv-output">Çıktı Dosya Yolu</label>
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
                  const chosen = await pickSaveFile(outputPath || "cikti.mp4");
                  if (chosen) setOutputPath(chosen);
                }}
              >
                Kaydet...
              </button>
            </div>
          </div>

          {probe && (
            <div className="glass-card" style={{ padding: 12, fontSize: "12.5px" }}>
              <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                <span className="pill cyan">Video: {probe.video_codec ?? "Yok"}</span>
                {probe.width && probe.height && (
                  <span className="pill">{probe.width}×{probe.height}</span>
                )}
                {probe.fps && <span className="pill">{probe.fps} FPS</span>}
                <span className="pill">Süre: {formatDuration(probe.duration_seconds)}</span>
                <span className="pill">Boyut: {formatBytes(probe.size_bytes)}</span>
                {probe.audio_codec && <span className="pill ok">Ses: {probe.audio_codec}</span>}
              </div>
            </div>
          )}
        </section>

        <section className="glass-panel section-card">
          <h2 className="section-title"><Scissors size={15} color="var(--accent-indigo)" /> Donanım, Kesim &amp; Altyazı</h2>
          <div className="row" style={{ marginBottom: 12, flexWrap: "wrap" }}>
            <label className="row" style={{ fontSize: "13px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={useVideoToolbox}
                onChange={(e) => setUseVideoToolbox(e.target.checked)}
              />
              VideoToolbox Donanım
            </label>
            <label className="row" style={{ fontSize: "13px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={useLevel3ScaleVt}
                onChange={(e) => setUseLevel3ScaleVt(e.target.checked)}
              />
              Level-3 GPU (scale_vt)
            </label>
            <label className="row" style={{ fontSize: "13px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={autoCopy}
                onChange={(e) => setAutoCopy(e.target.checked)}
              />
              Auto Copy (Kayıpsız)
            </label>
            <label className="row" style={{ fontSize: "13px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={useSwiftNativeVt}
                onChange={(e) => setUseSwiftNativeVt(e.target.checked)}
              />
              Swift AVFoundation
            </label>
          </div>

          <div className="grid-2" style={{ marginBottom: 12 }}>
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="conv-target-mb">Hedef Dosya Boyutu (MB — İsteğe Bağlı)</label>
              <input
                id="conv-target-mb"
                className="input tabular"
                placeholder="ör. 25"
                value={targetSizeMb}
                onChange={(e) => setTargetSizeMb(e.target.value)}
              />
            </div>
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="conv-br">Manuel Bitrate (kbps)</label>
              <input id="conv-br" className="input tabular" placeholder={String(activePreset?.default_bitrate_kbps ?? "Otomatik")} value={bitrateKbps} onChange={(e) => setBitrateKbps(e.target.value)} />
            </div>
          </div>

          <div className="grid-2">
            <div className="field-group">
              <label className="field-label" htmlFor="conv-w">Genişlik (px)</label>
              <input id="conv-w" className="input tabular" placeholder="Orijinal" value={targetWidth} onChange={(e) => setTargetWidth(e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="conv-h">Yükseklik (px)</label>
              <input id="conv-h" className="input tabular" placeholder="Orijinal" value={targetHeight} onChange={(e) => setTargetHeight(e.target.value)} />
            </div>
          </div>

          <div className="grid-2">
            <div className="field-group">
              <label className="field-label" htmlFor="conv-ss">Başlangıç (sn)</label>
              <input id="conv-ss" className="input tabular" placeholder="0" value={startSeconds} onChange={(e) => setStartSeconds(e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="conv-to">Bitiş (sn)</label>
              <input id="conv-to" className="input tabular" placeholder="Sonuna kadar" value={endSeconds} onChange={(e) => setEndSeconds(e.target.value)} />
            </div>
          </div>

          <div className="field-group" style={{ marginBottom: 0 }}>
            <label className="field-label" htmlFor="conv-sub">Altyazı Gömme (.srt / .ass — İsteğe Bağlı)</label>
            <div className="row">
              <input id="conv-sub" className="input mono" placeholder="/Users/.../altyazi.srt" value={subtitlePath} onChange={(e) => setSubtitlePath(e.target.value)} />
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const sub = await pickOpenFile([{ name: "Altyazı", extensions: ["srt", "ass", "vtt"] }]);
                  if (sub) setSubtitlePath(sub);
                }}
              >
                Seç
              </button>
            </div>
          </div>
        </section>
      </div>

      <section className="glass-panel section-card">
        <h2 className="section-title"><Sliders size={15} color="var(--accent-emerald)" /> Modern Çıktı Profilleri ({presets.length})</h2>
        <div className="preset-grid">
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`preset-card ${selectedPreset === p.id ? "selected" : ""}`}
              onClick={() => handlePresetChange(p)}
            >
              <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
                <span className="pill" style={{ fontSize: "10.5px", padding: "2px 7px" }}>{p.category}</span>
                <span className="mono" style={{ fontSize: "11px", color: "var(--accent-cyan)" }}>.{p.extension}</span>
              </div>
              <div style={{ fontWeight: 600, fontSize: "13px", marginBottom: 4 }}>{p.name}</div>
              <div style={{ fontSize: "11.5px", color: "var(--text-secondary)", lineHeight: 1.35 }}>{p.description}</div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
