import {
  CheckCircle2,
  FolderOpen,
  Layers,
  Play,
  Plus,
  Trash2,
  Wrench,
  XCircle,
} from "lucide-react";
import { useState } from "react";
import {
  api,
  deriveOutputPath,
  pickDirectory,
  pickOpenFile,
  pickOpenFiles,
} from "../api/tauri";
import type {
  BatchItemResult,
  ConversionPreset,
  ToolboxRequest,
  ToolboxResult,
} from "../types/studio";

type ToolId = ToolboxRequest["tool"];

interface ToolboxPageProps {
  presets: ConversionPreset[];
}

const TOOLS: Array<{ id: ToolId; label: string; desc: string; ext: string }> = [
  { id: "crop", label: "Kırp (Crop)", desc: "Belirli boyut ve ofset ile çerçeve kırpma", ext: "mp4" },
  { id: "rotate_flip", label: "Döndür / Çevir", desc: "90°/180° döndürme, yatay/dikey ayna", ext: "mp4" },
  { id: "fisheye", label: "Balık Gözü Düzelt", desc: "GoPro/aksiyon kamerası lens distorsiyonu", ext: "mp4" },
  { id: "color_effects", label: "Renk & Deinterlace", desc: "Parlaklık, kontrast, doygunluk, gamma, yadif", ext: "mp4" },
  { id: "speed_sync", label: "Hız & Ses Senkronu", desc: "0.25x–4x hız ayarı ve ses gecikmesi düzeltme", ext: "mp4" },
  { id: "watermark", label: "Filigran (Metin/Görsel)", desc: "Türkçe CoreText metin veya PNG logo bindirme", ext: "mp4" },
  { id: "merge", label: "Birleştir (Merge)", desc: "Birden fazla klibi tek videoda birleştirme", ext: "mp4" },
  { id: "split", label: "Böl (Split)", desc: "Süre veya parça sayısına göre kayıpsız bölme", ext: "dir" },
  { id: "snapshot", label: "Kare Yakala", desc: "Seçilen saniyeden PNG görüntü dışa aktarma", ext: "png" },
  { id: "hls_m3u8", label: "HLS (.m3u8)", desc: "VOD yayın için segmentli .m3u8 paketi", ext: "m3u8" },
  { id: "lossless_mkv", label: "Kayıpsız MKV", desc: "Yeniden kodlamadan (-c copy) MKV remux", ext: "mkv" },
  { id: "stereo_3d_to_2d", label: "3D → 2D", desc: "Yan-yana veya alt-üste stereoskopik dönüşüm", ext: "mp4" },
];

export function ToolboxPage({ presets }: ToolboxPageProps) {
  const [section, setSection] = useState<"toolbox" | "batch">("toolbox");
  const [selectedTool, setSelectedTool] = useState<ToolId>("crop");
  const [inputPath, setInputPath] = useState("");
  const [extraInputs, setExtraInputs] = useState<string[]>([]);
  const [outputPath, setOutputPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ToolboxResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Tool params
  const [cropW, setCropW] = useState("1280");
  const [cropH, setCropH] = useState("720");
  const [cropX, setCropX] = useState("0");
  const [cropY, setCropY] = useState("0");
  const [rotateMode, setRotateMode] = useState("cw90");
  const [k1, setK1] = useState("-0.22");
  const [k2, setK2] = useState("0.0");
  const [brightness, setBrightness] = useState("0.0");
  const [contrast, setContrast] = useState("1.0");
  const [saturation, setSaturation] = useState("1.0");
  const [gamma, setGamma] = useState("1.0");
  const [deinterlace, setDeinterlace] = useState(false);
  const [speedFactor, setSpeedFactor] = useState("1.5");
  const [audioDelay, setAudioDelay] = useState("0");
  const [wmText, setWmText] = useState("VideoSPRO");
  const [wmImage, setWmImage] = useState("");
  const [wmPos, setWmPos] = useState("bottom_right");
  const [wmOpacity, setWmOpacity] = useState("0.85");
  const [wmFontSize, setWmFontSize] = useState("36");
  const [splitSeconds, setSplitSeconds] = useState("10");
  const [splitSegments, setSplitSegments] = useState("2");
  const [snapshotSec, setSnapshotSec] = useState("1.0");
  const [hlsSec, setHlsSec] = useState("6");
  const [stereoMode, setStereoMode] = useState("sbsl");

  // Batch queue state
  const [batchFiles, setBatchFiles] = useState<string[]>([]);
  const [batchOutDir, setBatchOutDir] = useState("");
  const [batchPresetId, setBatchPresetId] = useState("hevc_10bit_vt");
  const [batchVt, setBatchVt] = useState(true);
  const [batchAutoCopy, setBatchAutoCopy] = useState(false);
  const [targetMb, setTargetMb] = useState("");
  const [compressionPct, setCompressionPct] = useState("");
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchResults, setBatchResults] = useState<BatchItemResult[]>([]);

  const activeTool = TOOLS.find((t) => t.id === selectedTool) ?? TOOLS[0];

  const syncOutputForTool = (inFile: string, tool: ToolId) => {
    const meta = TOOLS.find((t) => t.id === tool);
    if (!inFile.trim() || !meta) return;
    if (meta.ext === "dir") {
      const idx = inFile.lastIndexOf("/");
      const base = idx > 0 ? inFile.slice(0, idx) : ".";
      setOutputPath(`${base}/videospro_parcalar`);
    } else {
      setOutputPath(deriveOutputPath(inFile, tool, meta.ext));
    }
  };

  const handlePickToolInput = async () => {
    const file = await pickOpenFile([
      { name: "Video", extensions: ["mp4", "mov", "mkv", "webm", "avi", "m4v"] },
    ]);
    if (!file) return;
    setInputPath(file);
    syncOutputForTool(file, selectedTool);
  };

  const handleRunTool = async () => {
    if (!inputPath.trim() || !outputPath.trim()) {
      setErrorMsg("Girdi ve çıktı yollarını girin.");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setResult(null);
    try {
      const res = await api.runToolboxJob({
        tool: selectedTool,
        input_path: inputPath.trim(),
        extra_inputs: extraInputs,
        output_path: outputPath.trim(),
        crop_w: Number(cropW) || null,
        crop_h: Number(cropH) || null,
        crop_x: Number(cropX) || 0,
        crop_y: Number(cropY) || 0,
        rotate_mode: rotateMode,
        fisheye_k1: Number(k1),
        fisheye_k2: Number(k2),
        brightness: Number(brightness),
        contrast: Number(contrast),
        saturation: Number(saturation),
        gamma: Number(gamma),
        deinterlace,
        speed_factor: Number(speedFactor),
        audio_delay_sec: Number(audioDelay),
        watermark_text: wmText.trim() || null,
        watermark_image_path: wmImage.trim() || null,
        watermark_position: wmPos,
        watermark_opacity: Number(wmOpacity),
        watermark_font_size: Number(wmFontSize),
        split_seconds: splitSeconds ? Number(splitSeconds) : null,
        split_segments: splitSegments ? Number(splitSegments) : null,
        snapshot_sec: Number(snapshotSec),
        hls_segment_sec: Number(hlsSec),
        stereo_mode: stereoMode,
      });
      setResult(res);
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleAddBatchFiles = async () => {
    const picked = await pickOpenFiles([
      { name: "Medya", extensions: ["mp4", "mov", "mkv", "webm", "avi", "m4v"] },
    ]);
    if (picked.length === 0) return;
    setBatchFiles((prev) => Array.from(new Set([...prev, ...picked])));
    if (!batchOutDir) {
      const first = picked[0];
      const idx = first.lastIndexOf("/");
      if (idx > 0) setBatchOutDir(`${first.slice(0, idx)}/VideoSPRO_Toplu`);
    }
  };

  const handleRunBatch = async () => {
    if (batchFiles.length === 0 || !batchOutDir.trim()) {
      setErrorMsg("Toplu kuyruk için en az bir dosya ve çıktı klasörü seçin.");
      return;
    }
    setBatchBusy(true);
    setErrorMsg(null);
    setBatchResults([]);
    try {
      const res = await api.runBatchConvert({
        inputs: batchFiles,
        output_dir: batchOutDir.trim(),
        preset_id: batchPresetId,
        use_videotoolbox: batchVt,
        auto_copy: batchAutoCopy,
        target_size_mb: targetMb ? Number(targetMb) : null,
        compression_pct: compressionPct ? Number(compressionPct) : null,
      });
      setBatchResults(res);
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setBatchBusy(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Toolbox &amp; Toplu Sıkıştırıcı</h1>
          <p className="page-desc">
            12 yerleşik video düzenleme aracı ve hedef MB / yüzde oranlı toplu sıkıştırma kuyruğu.
          </p>
        </div>
        <div className="seg-group" role="tablist" aria-label="Toolbox bölümleri">
          <button
            type="button"
            role="tab"
            aria-selected={section === "toolbox"}
            className={`seg-btn ${section === "toolbox" ? "active" : ""}`}
            onClick={() => setSection("toolbox")}
          >
            <Wrench size={13} /> 12&apos;li Video Araçları
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === "batch"}
            className={`seg-btn ${section === "batch" ? "active" : ""}`}
            onClick={() => setSection("batch")}
          >
            <Layers size={13} /> Toplu Kuyruk &amp; Sıkıştırıcı
          </button>
        </div>
      </div>

      {errorMsg && <div className="alert-box" style={{ marginBottom: 14 }}>{errorMsg}</div>}

      {section === "toolbox" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="preset-grid">
            {TOOLS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`preset-card ${selectedTool === t.id ? "selected" : ""}`}
                onClick={() => {
                  setSelectedTool(t.id);
                  setResult(null);
                  syncOutputForTool(inputPath, t.id);
                }}
              >
                <div style={{ fontSize: "13px", fontWeight: 600, marginBottom: 4 }}>{t.label}</div>
                <div style={{ fontSize: "11.5px", color: "var(--text-secondary)" }}>{t.desc}</div>
              </button>
            ))}
          </div>

          <section className="glass-panel section-card">
            <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
              <h2 className="section-title" style={{ margin: 0 }}>
                <Wrench size={15} color="var(--accent-primary)" /> {activeTool.label}
              </h2>
              <button type="button" className="btn btn-primary" onClick={handleRunTool} disabled={busy}>
                <Play size={14} /> {busy ? "Çalıştırılıyor..." : "Aracı Çalıştır"}
              </button>
            </div>

            <div className="grid-2" style={{ marginBottom: 12 }}>
              <div className="field-group" style={{ marginBottom: 0 }}>
                <label className="field-label" htmlFor="tb-in">Girdi Dosyası</label>
                <div className="row">
                  <input id="tb-in" className="input mono" value={inputPath} onChange={(e) => setInputPath(e.target.value)} placeholder="/Users/.../video.mp4" />
                  <button type="button" className="btn" onClick={handlePickToolInput}>
                    <FolderOpen size={14} /> Seç
                  </button>
                </div>
              </div>
              <div className="field-group" style={{ marginBottom: 0 }}>
                <label className="field-label" htmlFor="tb-out">
                  {activeTool.ext === "dir" ? "Çıktı Klasörü" : "Çıktı Dosyası"}
                </label>
                <input id="tb-out" className="input mono" value={outputPath} onChange={(e) => setOutputPath(e.target.value)} />
              </div>
            </div>

            {selectedTool === "crop" && (
              <div className="grid-2">
                <div className="grid-2">
                  <div className="field-group"><label className="field-label">Genişlik (px)</label><input className="input tabular" value={cropW} onChange={(e) => setCropW(e.target.value)} /></div>
                  <div className="field-group"><label className="field-label">Yükseklik (px)</label><input className="input tabular" value={cropH} onChange={(e) => setCropH(e.target.value)} /></div>
                </div>
                <div className="grid-2">
                  <div className="field-group"><label className="field-label">X Ofset</label><input className="input tabular" value={cropX} onChange={(e) => setCropX(e.target.value)} /></div>
                  <div className="field-group"><label className="field-label">Y Ofset</label><input className="input tabular" value={cropY} onChange={(e) => setCropY(e.target.value)} /></div>
                </div>
              </div>
            )}

            {selectedTool === "rotate_flip" && (
              <div className="field-group" style={{ maxWidth: 280 }}>
                <label className="field-label">Döndürme / Çevirme Yönü</label>
                <select className="select" value={rotateMode} onChange={(e) => setRotateMode(e.target.value)}>
                  <option value="cw90">90° Saat Yönü</option>
                  <option value="ccw90">90° Saat Yönü Tersi</option>
                  <option value="r180">180° Döndür</option>
                  <option value="hflip">Yatay Çevir (Ayna)</option>
                  <option value="vflip">Dikey Çevir</option>
                </select>
              </div>
            )}

            {selectedTool === "fisheye" && (
              <div className="grid-2" style={{ maxWidth: 460 }}>
                <div className="field-group"><label className="field-label">k1 Katsayısı</label><input className="input tabular" value={k1} onChange={(e) => setK1(e.target.value)} /></div>
                <div className="field-group"><label className="field-label">k2 Katsayısı</label><input className="input tabular" value={k2} onChange={(e) => setK2(e.target.value)} /></div>
              </div>
            )}

            {selectedTool === "color_effects" && (
              <div className="grid-2">
                <div className="grid-2">
                  <div className="field-group"><label className="field-label">Parlaklık (-1..1)</label><input className="input tabular" value={brightness} onChange={(e) => setBrightness(e.target.value)} /></div>
                  <div className="field-group"><label className="field-label">Kontrast (0.1..3)</label><input className="input tabular" value={contrast} onChange={(e) => setContrast(e.target.value)} /></div>
                </div>
                <div className="grid-2">
                  <div className="field-group"><label className="field-label">Doygunluk (0..3)</label><input className="input tabular" value={saturation} onChange={(e) => setSaturation(e.target.value)} /></div>
                  <div className="field-group"><label className="field-label">Gamma (0.2..4)</label><input className="input tabular" value={gamma} onChange={(e) => setGamma(e.target.value)} /></div>
                </div>
                <label className="row" style={{ fontSize: "13px", cursor: "pointer" }}>
                  <input type="checkbox" checked={deinterlace} onChange={(e) => setDeinterlace(e.target.checked)} />
                  Deinterlace (yadif) uygula
                </label>
              </div>
            )}

            {selectedTool === "speed_sync" && (
              <div className="grid-2" style={{ maxWidth: 460 }}>
                <div className="field-group"><label className="field-label">Hız Çarpanı (0.25–4.0)</label><input className="input tabular" value={speedFactor} onChange={(e) => setSpeedFactor(e.target.value)} /></div>
                <div className="field-group"><label className="field-label">Ses Gecikmesi (sn)</label><input className="input tabular" value={audioDelay} onChange={(e) => setAudioDelay(e.target.value)} /></div>
              </div>
            )}

            {selectedTool === "watermark" && (
              <div className="grid-2">
                <div className="field-group"><label className="field-label">Filigran Metni (UTF-8 Türkçe)</label><input className="input" value={wmText} onChange={(e) => setWmText(e.target.value)} /></div>
                <div className="field-group">
                  <label className="field-label">veya PNG Görsel Yolu</label>
                  <div className="row">
                    <input className="input mono" value={wmImage} onChange={(e) => setWmImage(e.target.value)} placeholder="İsteğe bağlı" />
                    <button type="button" className="btn" onClick={async () => { const f = await pickOpenFile([{ name: "Görsel", extensions: ["png", "webp"] }]); if (f) setWmImage(f); }}>
                      <FolderOpen size={14} />
                    </button>
                  </div>
                </div>
                <div className="grid-3">
                  <div className="field-group">
                    <label className="field-label">Konum</label>
                    <select className="select" value={wmPos} onChange={(e) => setWmPos(e.target.value)}>
                      <option value="bottom_right">Sağ Alt</option>
                      <option value="bottom_left">Sol Alt</option>
                      <option value="top_right">Sağ Üst</option>
                      <option value="top_left">Sol Üst</option>
                      <option value="center">Orta</option>
                    </select>
                  </div>
                  <div className="field-group"><label className="field-label">Opaklık</label><input className="input tabular" value={wmOpacity} onChange={(e) => setWmOpacity(e.target.value)} /></div>
                  <div className="field-group"><label className="field-label">Punto</label><input className="input tabular" value={wmFontSize} onChange={(e) => setWmFontSize(e.target.value)} /></div>
                </div>
              </div>
            )}

            {selectedTool === "merge" && (
              <div>
                <div className="row" style={{ marginBottom: 8 }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={async () => {
                      const files = await pickOpenFiles([{ name: "Video", extensions: ["mp4", "mov", "mkv"] }]);
                      if (files.length) setExtraInputs((prev) => Array.from(new Set([...prev, ...files])));
                    }}
                  >
                    <Plus size={14} /> Ek Klip Ekle
                  </button>
                </div>
                {extraInputs.map((p) => (
                  <div key={p} className="glass-card row" style={{ padding: "6px 10px", marginBottom: 6, justifyContent: "space-between", fontSize: "12px" }}>
                    <span className="mono">{p}</span>
                    <button type="button" className="btn btn-danger" style={{ padding: "2px 8px" }} onClick={() => setExtraInputs((prev) => prev.filter((x) => x !== p))}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {selectedTool === "split" && (
              <div className="grid-2" style={{ maxWidth: 460 }}>
                <div className="field-group"><label className="field-label">Segment Süresi (sn)</label><input className="input tabular" value={splitSeconds} onChange={(e) => setSplitSeconds(e.target.value)} /></div>
                <div className="field-group"><label className="field-label">veya Parça Sayısı</label><input className="input tabular" value={splitSegments} onChange={(e) => setSplitSegments(e.target.value)} /></div>
              </div>
            )}

            {selectedTool === "snapshot" && (
              <div className="field-group" style={{ maxWidth: 220 }}>
                <label className="field-label">Yakalama Zamanı (sn)</label>
                <input className="input tabular" value={snapshotSec} onChange={(e) => setSnapshotSec(e.target.value)} />
              </div>
            )}

            {selectedTool === "hls_m3u8" && (
              <div className="field-group" style={{ maxWidth: 220 }}>
                <label className="field-label">HLS Segment Süresi (sn)</label>
                <input className="input tabular" value={hlsSec} onChange={(e) => setHlsSec(e.target.value)} />
              </div>
            )}

            {selectedTool === "stereo_3d_to_2d" && (
              <div className="field-group" style={{ maxWidth: 260 }}>
                <label className="field-label">3D Düzeni</label>
                <select className="select" value={stereoMode} onChange={(e) => setStereoMode(e.target.value)}>
                  <option value="sbsl">Yan Yana (Side-by-Side)</option>
                  <option value="abl">Alt Üste (Top-Bottom)</option>
                </select>
              </div>
            )}

            {result && (
              <div className="alert-box ok" style={{ marginTop: 12 }}>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <span>{result.summary} ({result.elapsed_ms} ms)</span>
                  {result.outputs[0] && (
                    <button type="button" className="btn" style={{ padding: "4px 10px", fontSize: "12px" }} onClick={() => api.revealInFinder(result.outputs[0])}>
                      Finder&apos;da Göster
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      ) : (
        <section className="glass-panel section-card">
          <div className="row" style={{ justifyContent: "space-between", marginBottom: 14 }}>
            <h2 className="section-title" style={{ margin: 0 }}>
              <Layers size={15} color="var(--accent-primary)" /> Toplu Kuyruk &amp; Hedef MB Sıkıştırıcı
            </h2>
            <div className="row">
              <button type="button" className="btn" onClick={handleAddBatchFiles}>
                <Plus size={14} /> Dosyaları Ekle
              </button>
              <button type="button" className="btn btn-primary" onClick={handleRunBatch} disabled={batchBusy}>
                <Play size={14} /> {batchBusy ? "Kuyruk İşleniyor..." : "Kuyruğu Başlat"}
              </button>
            </div>
          </div>

          <div className="grid-2" style={{ marginBottom: 12 }}>
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label">Çıktı Klasörü</label>
              <div className="row">
                <input className="input mono" value={batchOutDir} onChange={(e) => setBatchOutDir(e.target.value)} placeholder="/Users/.../VideoSPRO_Toplu" />
                <button type="button" className="btn" onClick={async () => { const d = await pickDirectory(); if (d) setBatchOutDir(d); }}>
                  <FolderOpen size={14} />
                </button>
              </div>
            </div>
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label">Profil</label>
              <select className="select" value={batchPresetId} onChange={(e) => setBatchPresetId(e.target.value)}>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="row" style={{ flexWrap: "wrap", marginBottom: 12 }}>
            <label className="row" style={{ fontSize: "13px", cursor: "pointer" }}>
              <input type="checkbox" checked={batchVt} onChange={(e) => setBatchVt(e.target.checked)} /> VideoToolbox
            </label>
            <label className="row" style={{ fontSize: "13px", cursor: "pointer" }}>
              <input type="checkbox" checked={batchAutoCopy} onChange={(e) => setBatchAutoCopy(e.target.checked)} /> Auto Copy (Kayıpsız)
            </label>
            <div className="row" style={{ gap: 6 }}>
              <span className="field-label">Hedef MB:</span>
              <input className="input tabular" style={{ width: 82 }} placeholder="25" value={targetMb} onChange={(e) => { setTargetMb(e.target.value); setCompressionPct(""); }} />
              <span className="field-label">veya %:</span>
              <input className="input tabular" style={{ width: 72 }} placeholder="50" value={compressionPct} onChange={(e) => { setCompressionPct(e.target.value); setTargetMb(""); }} />
            </div>
            <div className="seg-group">
              <button type="button" className="seg-btn" onClick={() => { setCompressionPct("50"); setTargetMb(""); }}>%50</button>
              <button type="button" className="seg-btn" onClick={() => { setTargetMb("25"); setCompressionPct(""); }}>25 MB</button>
              <button type="button" className="seg-btn" onClick={() => { setTargetMb("50"); setCompressionPct(""); }}>50 MB</button>
            </div>
          </div>

          {batchFiles.length === 0 ? (
            <div className="glass-card" style={{ padding: 20, textAlign: "center", fontSize: "12.5px", color: "var(--text-muted)" }}>
              Kuyruk boş. &quot;Dosyaları Ekle&quot; ile birden fazla video seçebilirsiniz.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {batchFiles.map((f) => {
                const res = batchResults.find((r) => r.input_path === f);
                return (
                  <div key={f} className="glass-card row" style={{ padding: "8px 12px", justifyContent: "space-between", fontSize: "12px" }}>
                    <span className="mono">{f}</span>
                    <div className="row">
                      {res && (
                        res.success ? (
                          <span className="pill ok"><CheckCircle2 size={12} /> Tamam ({res.elapsed_ms} ms)</span>
                        ) : (
                          <span className="pill warn"><XCircle size={12} /> {res.error}</span>
                        )
                      )}
                      <button type="button" className="btn btn-danger" style={{ padding: "2px 8px" }} onClick={() => setBatchFiles((prev) => prev.filter((x) => x !== f))}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
