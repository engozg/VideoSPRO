import {
  Check,
  Cpu,
  Download,
  Eye,
  Film,
  FolderOpen,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api, deriveOutputPath, pickDirectory, pickOpenFile, pickOpenFiles } from "../api/tauri";
import { SplitPreview } from "../components/SplitPreview";
import { TimelineScrubber, formatTimecode } from "../components/TimelineScrubber";
import { localizeCatalogItem, useI18n } from "../i18n";
import type {
  AiModelCatalogItem,
  BatchImageAiItemResult,
  MediaProbeResult,
  PreviewPair,
  TilePlanResult,
} from "../types/studio";

type AiTaskType = "super_resolution" | "frame_interpolation" | "audio_denoise" | "video_stabilization";

function basename(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

export function AiStudioPage() {
  const { t } = useI18n();
  const [taskType, setTaskType] = useState<AiTaskType>("super_resolution");
  const [inputPath, setInputPath] = useState("");
  const [outputPath, setOutputPath] = useState("");
  const [mediaProbe, setMediaProbe] = useState<MediaProbeResult | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [engine, setEngine] = useState<"coreml_ane" | "metal_gpu" | "cpu">("coreml_ane");
  const [scale, setScale] = useState(2);
  const [fpsMult, setFpsMult] = useState(2);
  const [minSsim, setMinSsim] = useState(0.7);
  const [denoiseStrength, setDenoiseStrength] = useState(0.4);
  const [sharpness, setSharpness] = useState(0.5);
  const [coremlModelPath, setCoremlModelPath] = useState("");
  const [catalog, setCatalog] = useState<AiModelCatalogItem[]>([]);
  const [selectedCatalogId, setSelectedCatalogId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [batchImgs, setBatchImgs] = useState<string[]>([]);
  const [batchImgOutDir, setBatchImgOutDir] = useState("");
  const [batchImgBusy, setBatchImgBusy] = useState(false);
  const [batchImgResults, setBatchImgResults] = useState<BatchImageAiItemResult[]>([]);
  const [tilePlan, setTilePlan] = useState<TilePlanResult | null>(null);
  const [preview, setPreview] = useState<PreviewPair | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isStillImage = /\.(png|jpe?g|webp)$/i.test(inputPath.trim());
  const sourceWidth = mediaProbe?.width ?? preview?.input_width ?? 1920;
  const sourceHeight = mediaProbe?.height ?? preview?.input_height ?? 1080;

  useEffect(() => {
    api.getAiCatalog().then(setCatalog).catch(() => {});
  }, []);

  useEffect(() => {
    api.computeTilePlan(sourceWidth, sourceHeight, scale, "dynamic").then(setTilePlan).catch(() => {});
  }, [sourceWidth, sourceHeight, scale]);

  const runPreviewAt = async (timestampSec: number, explicitPath?: string) => {
    const targetPath = (explicitPath ?? inputPath).trim();
    if (!targetPath) {
      setErrorMsg(t("ai.errPreviewEmpty"));
      return;
    }
    setPreviewBusy(true);
    setErrorMsg(null);
    setStatusMsg(t("ai.statusPreviewing"));
    try {
      const pair = await api.extractPreviewPair({
        inputPath: targetPath,
        timestampSec,
        scale,
        sharpness,
        denoise: denoiseStrength,
        coremlModelPath: coremlModelPath.trim() || null,
      });
      setPreview(pair);
      setStatusMsg(
        t("ai.statusPreviewReady", {
          gpu: pair.gpu_name,
          w: pair.output_width,
          h: pair.output_height,
          ms: pair.elapsed_ms.toFixed(0),
        })
      );
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setPreviewBusy(false);
    }
  };

  const handlePickInput = async () => {
    const file = await pickOpenFile([
      { name: t("ai.mediaOrImage"), extensions: ["mp4", "mov", "mkv", "png", "jpg", "jpeg", "webp"] },
    ]);
    if (!file) return;
    setInputPath(file);
    setPreview(null);
    const isImg = /\.(png|jpe?g|webp)$/i.test(file);
    setOutputPath(deriveOutputPath(file, `ai_${taskType}`, isImg ? "png" : "mp4"));

    setCurrentTime(0);
    setTrimStart(0);
    if (isImg) {
      setMediaProbe(null);
      setTrimEnd(0);
    } else {
      try {
        const probe = await api.probeMedia(file);
        setMediaProbe(probe);
        setTrimEnd(probe.duration_seconds > 0 ? probe.duration_seconds : 0);
      } catch {
        setMediaProbe(null);
        setTrimEnd(0);
      }
    }
    await runPreviewAt(0, file);
  };

  const handleClearMedia = () => {
    setInputPath("");
    setOutputPath("");
    setMediaProbe(null);
    setPreview(null);
    setCurrentTime(0);
    setTrimStart(0);
    setTrimEnd(0);
    setStatusMsg(null);
    setErrorMsg(null);
  };

  const handlePickCoremlModel = async () => {
    const file = await pickOpenFile([
      { name: t("ai.coremlFileLabel"), extensions: ["mlpackage", "mlmodelc", "mlmodel"] },
    ]);
    if (file) {
      setCoremlModelPath(file);
    }
  };

  const handlePreview = async () => {
    await runPreviewAt(currentTime);
  };

  const handleRunAi = async () => {
    if (!inputPath.trim() || !outputPath.trim()) {
      setErrorMsg(t("ai.errPaths"));
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(t("ai.statusRunning"));

    const dur = mediaProbe?.duration_seconds ?? 0;
    const trimActive =
      !isStillImage &&
      dur > 0 &&
      (trimStart > 0.05 || (trimEnd > trimStart && trimEnd < dur - 0.05));

    try {
      const res = await api.runAiJob({
        task_type: taskType,
        input_path: inputPath.trim(),
        output_path: outputPath.trim(),
        engine,
        scale,
        fps_multiplier: fpsMult,
        min_ssim: minSsim,
        denoise_strength: denoiseStrength,
        sharpness,
        coreml_model_path: coremlModelPath.trim() || null,
        start_seconds: trimActive ? trimStart : null,
        end_seconds: trimActive ? trimEnd : null,
      });
      setStatusMsg(t("ai.statusDone", { engine: res.engine_used, ms: res.elapsed_ms, path: res.output_path }));
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadModel = async (item: AiModelCatalogItem) => {
    const loc = localizeCatalogItem(item, t);
    setDownloadingId(item.id);
    setErrorMsg(null);
    setStatusMsg(t("ai.statusDownloading", { name: loc.name }));
    try {
      const saved = await api.downloadAiModel(item.url, `${item.id}.mlpackage.zip`, item.sha256);
      const updated = await api.getAiCatalog();
      setCatalog(updated);
      if (saved.endsWith(".mlpackage") || saved.endsWith(".mlmodelc")) {
        setCoremlModelPath(saved);
      }
      setSelectedCatalogId(item.id);
      setEngine("coreml_ane");
      setStatusMsg(t("ai.statusDownloaded", { path: saved }));
    } catch (e) {
      setStatusMsg(null);
      setErrorMsg(String(e));
    } finally {
      setDownloadingId(null);
    }
  };

  const isCatalogItemActive = (item: AiModelCatalogItem): boolean => {
    if (selectedCatalogId) {
      return selectedCatalogId === item.id;
    }
    if (item.category !== taskType) {
      return false;
    }
    if (taskType === "super_resolution") {
      const targetBackend = engine === "cpu" ? "metal_gpu" : engine;
      const firstMatch = catalog.find(
        (c) => c.category === "super_resolution" && c.backend === targetBackend
      );
      return firstMatch?.id === item.id;
    }
    return true;
  };

  const handleSelectCatalogItem = (item: AiModelCatalogItem) => {
    const loc = localizeCatalogItem(item, t);
    setSelectedCatalogId(item.id);
    setErrorMsg(null);

    if (
      item.category === "super_resolution" ||
      item.category === "frame_interpolation" ||
      item.category === "audio_denoise" ||
      item.category === "video_stabilization"
    ) {
      const nextTask: AiTaskType = item.category;
      setTaskType(nextTask);
      if (inputPath.trim()) {
        const isImg = nextTask === "super_resolution" && /\.(png|jpe?g|webp)$/i.test(inputPath);
        setOutputPath(deriveOutputPath(inputPath, `ai_${nextTask}`, isImg ? "png" : "mp4"));
      }
    }

    if (item.backend === "coreml_ane") {
      setEngine("coreml_ane");
    } else if (item.backend === "metal_gpu" || item.backend === "ffmpeg_filter") {
      setEngine("metal_gpu");
    }

    if (item.category === "super_resolution" && [1, 2, 4].includes(item.scale)) {
      setScale(item.scale);
    } else if (item.category === "frame_interpolation" && [2, 4].includes(item.scale)) {
      setFpsMult(item.scale);
    }

    if (item.backend === "coreml_ane" && item.downloaded && item.local_path) {
      setCoremlModelPath(item.local_path);
    }

    setStatusMsg(t("ai.statusSelected", { name: loc.name }));
  };

  const sourceResText = preview
    ? `${preview.input_width} × ${preview.input_height}`
    : mediaProbe?.width && mediaProbe?.height
      ? `${mediaProbe.width} × ${mediaProbe.height}`
      : undefined;
  const targetResText = preview
    ? `${preview.output_width} × ${preview.output_height}`
    : taskType === "super_resolution" && tilePlan
      ? `${tilePlan.alignedWidth} × ${tilePlan.alignedHeight}`
      : sourceResText;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("ai.title")}</h1>
          <p className="page-desc">{t("ai.desc")}</p>
        </div>
        <div className="row">
          <button type="button" className="btn" onClick={handlePreview} disabled={previewBusy}>
            <Eye size={15} /> {previewBusy ? t("ai.previewBusy") : t("ai.previewBtn")}
          </button>
          <button type="button" className="btn btn-primary" onClick={handleRunAi} disabled={busy}>
            <Play size={15} /> {busy ? t("ai.startBusy") : t("ai.startBtn")}
          </button>
        </div>
      </div>

      {errorMsg && <div className="alert-box" style={{ marginBottom: 14 }}>{errorMsg}</div>}
      {statusMsg && <div className="alert-box ok" style={{ marginBottom: 14 }}>{statusMsg}</div>}

      <div className="studio-workbench" style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
          <section className="glass-panel preview-card">
            {preview ? (
              <SplitPreview
                beforeSrc={preview.before_data_uri}
                afterSrc={preview.after_data_uri}
                beforeLabel={t("preview.original")}
                afterLabel={t("preview.afterShort")}
                sourceResolution={sourceResText}
                targetResolution={targetResText}
                elapsedMs={preview.elapsed_ms}
                loading={previewBusy}
                onRefresh={() => runPreviewAt(currentTime)}
                defaultMode="side_by_side"
              />
            ) : (
              <div
                className="preview-stage"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 12,
                  padding: 28,
                  textAlign: "center",
                }}
              >
                <Eye size={28} color="var(--text-muted)" />
                <div style={{ maxWidth: 420, fontSize: "13px", color: "var(--text-secondary)" }}>
                  {t("ai.emptyStage")}
                </div>
                <div className="row">
                  <button type="button" className="btn btn-primary" onClick={handlePickInput}>
                    <Plus size={14} /> {t("ai.pickMedia")}
                  </button>
                  {inputPath.trim() && (
                    <button type="button" className="btn" onClick={handlePreview} disabled={previewBusy}>
                      <Eye size={14} /> {t("ai.createPreview")}
                    </button>
                  )}
                </div>
              </div>
            )}

            <TimelineScrubber
              duration={mediaProbe?.duration_seconds ?? 0}
              currentTime={currentTime}
              trimStart={trimStart}
              trimEnd={trimEnd}
              disabled={!inputPath.trim() || isStillImage || (mediaProbe?.duration_seconds ?? 0) <= 0}
              onSeek={(sec) => setCurrentTime(sec)}
              onSeekCommit={(sec) => {
                if (inputPath.trim() && !isStillImage) {
                  void runPreviewAt(sec);
                }
              }}
              onTrimChange={(s, e) => {
                setTrimStart(s);
                setTrimEnd(e);
              }}
            />
          </section>

          <div className="media-tray">
            <button type="button" className="btn" onClick={handlePickInput}>
              <Plus size={14} /> {t("ai.addMedia")}
            </button>

            {inputPath.trim() ? (
              <div
                className="glass-card row"
                style={{
                  padding: "7px 10px",
                  gap: 10,
                  flex: 1,
                  justifyContent: "space-between",
                  minWidth: 220,
                }}
              >
                <div className="row" style={{ gap: 8, minWidth: 0 }}>
                  <Film size={15} color="var(--accent-primary)" />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: "12.5px",
                        fontWeight: 600,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {basename(inputPath)}
                    </div>
                    <div className="mono tabular" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                      {sourceResText ?? "—"}
                      {mediaProbe?.fps ? ` • ${mediaProbe.fps.toFixed(0)} FPS` : ""}
                      {mediaProbe?.duration_seconds
                        ? ` • ${formatTimecode(mediaProbe.duration_seconds)}`
                        : isStillImage
                          ? ` • ${t("ai.stillImage")}`
                          : ""}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="preview-hud-btn"
                  aria-label={t("ai.removeMediaAria")}
                  onClick={handleClearMedia}
                >
                  <X size={12} />
                </button>
              </div>
            ) : (
              <span style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                {t("ai.noClipSelected")}
              </span>
            )}
          </div>
        </div>

        <aside className="glass-panel inspector-panel" aria-label={t("ai.inspectorAria")}>
          <div className="tab-bar" role="tablist" aria-label={t("ai.modulesAria")} style={{ marginBottom: 4 }}>
            {[
              { id: "super_resolution", label: t("ai.tab.sr") },
              { id: "frame_interpolation", label: t("ai.tab.memc") },
              { id: "audio_denoise", label: t("ai.tab.denoise") },
              { id: "video_stabilization", label: t("ai.tab.stab") },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={taskType === tab.id}
                className={`tab-btn ${taskType === tab.id ? "active" : ""}`}
                onClick={() => {
                  const next = tab.id as AiTaskType;
                  setSelectedCatalogId(null);
                  setTaskType(next);
                  if (inputPath.trim()) {
                    const isImg = next === "super_resolution" && /\.(png|jpe?g|webp)$/i.test(inputPath);
                    setOutputPath(deriveOutputPath(inputPath, `ai_${next}`, isImg ? "png" : "mp4"));
                  }
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <h2 className="section-title" style={{ marginBottom: 0 }}>
            <Sparkles size={15} color="var(--accent-primary)" /> {t("ai.settingsTitle")}
          </h2>

          <div className="field-group" style={{ marginBottom: 0 }}>
            <label className="field-label" htmlFor="ai-in">{t("ai.inputLabel")}</label>
            <div className="row">
              <input
                id="ai-in"
                className="input mono"
                value={inputPath}
                onChange={(e) => setInputPath(e.target.value)}
                placeholder="/Users/.../input.mp4"
              />
              <button type="button" className="btn" onClick={handlePickInput}>
                <FolderOpen size={14} /> {t("common.select")}
              </button>
            </div>
          </div>

          <div className="field-group" style={{ marginBottom: 0 }}>
            <label className="field-label" htmlFor="ai-engine">{t("ai.engineLabel")}</label>
            <select
              id="ai-engine"
              className="select"
              value={engine}
              onChange={(e) => {
                setSelectedCatalogId(null);
                setEngine(e.target.value as "coreml_ane" | "metal_gpu" | "cpu");
              }}
            >
              <option value="coreml_ane">{t("ai.engine.coreml")}</option>
              <option value="metal_gpu">{t("ai.engine.metal")}</option>
              <option value="cpu">{t("ai.engine.cpu")}</option>
            </select>
          </div>

          {taskType === "super_resolution" && (
            <div className="field-group" style={{ marginBottom: 0 }}>
              <span className="field-label">{t("ai.scaleLabel")}</span>
              <div className="seg-group" role="group" aria-label={t("ai.scaleLabel")}>
                {[1, 2, 4].map((val) => (
                  <button
                    key={val}
                    type="button"
                    className={`seg-btn ${scale === val ? "active" : ""}`}
                    aria-pressed={scale === val}
                    style={{ flex: 1, justifyContent: "center" }}
                    onClick={() => setScale(val)}
                  >
                    {val}X
                  </button>
                ))}
              </div>
            </div>
          )}

          {taskType === "frame_interpolation" && (
            <div className="field-group" style={{ marginBottom: 0 }}>
              <span className="field-label">{t("ai.fpsMultLabel")}</span>
              <div className="seg-group" role="group" aria-label={t("ai.fpsMultLabel")}>
                {[2, 4].map((val) => (
                  <button
                    key={val}
                    type="button"
                    className={`seg-btn ${fpsMult === val ? "active" : ""}`}
                    aria-pressed={fpsMult === val}
                    style={{ flex: 1, justifyContent: "center" }}
                    onClick={() => setFpsMult(val)}
                  >
                    {val}X FPS
                  </button>
                ))}
              </div>
            </div>
          )}

          {taskType === "frame_interpolation" ? (
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="ai-ssim">
                {t("ai.ssimLabel")} <span className="mono">{minSsim.toFixed(2)}</span>
              </label>
              <input
                id="ai-ssim"
                type="range"
                min={0.4}
                max={0.95}
                step={0.05}
                value={minSsim}
                onChange={(e) => setMinSsim(Number(e.target.value))}
              />
            </div>
          ) : (
            <div className="grid-2" style={{ gap: 10 }}>
              <div className="field-group" style={{ marginBottom: 0 }}>
                <label className="field-label" htmlFor="ai-sharp">
                  {t("ai.sharpnessLabel")} <span className="mono">{sharpness.toFixed(2)}</span>
                </label>
                <input
                  id="ai-sharp"
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={sharpness}
                  onChange={(e) => setSharpness(Number(e.target.value))}
                />
              </div>
              <div className="field-group" style={{ marginBottom: 0 }}>
                <label className="field-label" htmlFor="ai-denoise">
                  {t("ai.denoiseLabel")} <span className="mono">{denoiseStrength.toFixed(2)}</span>
                </label>
                <input
                  id="ai-denoise"
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={denoiseStrength}
                  onChange={(e) => setDenoiseStrength(Number(e.target.value))}
                />
              </div>
            </div>
          )}

          <div className="field-group" style={{ marginBottom: 0 }}>
            <label className="field-label" htmlFor="ai-mlmodel">
              {t("ai.customModel")}
            </label>
            <div className="row">
              <input
                id="ai-mlmodel"
                className="input mono"
                placeholder="/Users/.../Model.mlpackage"
                value={coremlModelPath}
                onChange={(e) => setCoremlModelPath(e.target.value)}
              />
              <button type="button" className="btn" onClick={handlePickCoremlModel}>
                <FolderOpen size={14} />
              </button>
            </div>
          </div>

          <div className="field-group" style={{ marginBottom: 0 }}>
            <label className="field-label" htmlFor="ai-out">{t("ai.exportLabel")}</label>
            <input
              id="ai-out"
              className="input mono"
              value={outputPath}
              onChange={(e) => setOutputPath(e.target.value)}
              placeholder="/Users/.../output_ai.mp4"
            />
          </div>

          {tilePlan && (
            <div className="glass-card" style={{ padding: 10, fontSize: "11.5px", color: "var(--text-secondary)" }}>
              <Cpu size={13} style={{ verticalAlign: "middle", marginRight: 6 }} />
              {t("ai.tileInfo", {
                sw: sourceWidth,
                sh: sourceHeight,
                scale: tilePlan.scale,
                align: tilePlan.alignmentMultiple,
                aw: tilePlan.alignedWidth,
                ah: tilePlan.alignedHeight,
                count: tilePlan.tiles.length,
                overlap: tilePlan.overlap,
              })}
            </div>
          )}

          <div className="row" style={{ marginTop: 4 }}>
            <button
              type="button"
              className="btn"
              style={{ flex: 1 }}
              onClick={handlePreview}
              disabled={previewBusy}
            >
              <Eye size={14} /> {t("ai.previewShort")}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ flex: 1 }}
              onClick={handleRunAi}
              disabled={busy}
            >
              <Play size={14} /> {busy ? t("ai.startBusy") : t("ai.startShort")}
            </button>
          </div>
        </aside>
      </div>

      <section className="glass-panel section-card">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
          <h2 className="section-title" style={{ margin: 0 }}>
            <ShieldCheck size={15} color="var(--accent-primary)" /> {t("ai.catalogTitle")}
          </h2>
          <span style={{ fontSize: "11.5px", color: "var(--text-muted)" }}>{t("ai.catalogHint")}</span>
        </div>
        <div className="grid-2">
          {catalog.map((raw) => {
            const item = localizeCatalogItem(raw, t);
            const active = isCatalogItemActive(raw);
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                aria-pressed={active}
                className={`glass-card catalog-card ${active ? "selected" : ""}`}
                style={{ padding: 14 }}
                onClick={() => handleSelectCatalogItem(raw)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleSelectCatalogItem(raw);
                  }
                }}
              >
                <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
                  <strong style={{ fontSize: "13.5px" }}>{item.name}</strong>
                  <div className="row" style={{ gap: 6 }}>
                    {active && (
                      <span className="pill cyan" style={{ fontSize: "11px" }}>
                        <Check size={11} /> {t("ai.selectedBadge")}
                      </span>
                    )}
                    <span className={`pill ${item.downloaded ? "ok" : "cyan"}`} style={{ fontSize: "11px" }}>
                      {item.downloaded ? t("ai.readyBadge") : `${item.size_mb} MB`}
                    </span>
                  </div>
                </div>
                <p style={{ margin: "0 0 8px", fontSize: "12px", color: "var(--text-secondary)" }}>
                  {item.description}
                </p>
                <div className="row" style={{ justifyContent: "space-between", fontSize: "11px", color: "var(--text-muted)" }}>
                  <span className="mono">{item.backend} • {t("ai.alignSuffix", { n: item.alignment_multiple })}</span>
                  {!item.downloaded && item.sha256 !== "builtin" && (
                    <button
                      type="button"
                      className="btn"
                      disabled={downloadingId !== null}
                      style={{ padding: "4px 10px", fontSize: "11.5px" }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDownloadModel(raw);
                      }}
                    >
                      <Download size={12} />{" "}
                      {downloadingId === item.id ? t("ai.downloadingBtn") : t("ai.downloadBtn")}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <section className="glass-panel section-card" style={{ marginTop: 16 }}>
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
          <h2 className="section-title" style={{ margin: 0 }}>
            <Sparkles size={15} color="var(--accent-primary)" /> {t("ai.batchImgTitle")}
          </h2>
          <div className="row">
            <button
              type="button"
              className="btn"
              onClick={async () => {
                const files = await pickOpenFiles([
                  { name: t("common.images"), extensions: ["png", "jpg", "jpeg", "webp"] },
                ]);
                if (files.length === 0) return;
                setBatchImgs((prev) => Array.from(new Set([...prev, ...files])));
                if (!batchImgOutDir) {
                  const idx = files[0].lastIndexOf("/");
                  if (idx > 0) setBatchImgOutDir(`${files[0].slice(0, idx)}/VideoSPRO_ImageAI`);
                }
              }}
            >
              <Plus size={14} /> {t("ai.batchImgAdd", { count: batchImgs.length })}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={batchImgBusy || batchImgs.length === 0 || !batchImgOutDir.trim()}
              onClick={async () => {
                setBatchImgBusy(true);
                setErrorMsg(null);
                try {
                  const res = await api.runBatchImageAi({
                    inputs: batchImgs,
                    output_dir: batchImgOutDir.trim(),
                    engine,
                    scale,
                    sharpness,
                    denoise_strength: denoiseStrength,
                    coreml_model_path: coremlModelPath.trim() || null,
                  });
                  setBatchImgResults(res);
                  const okCount = res.filter((r) => r.success).length;
                  setStatusMsg(t("ai.batchImgDone", { ok: okCount, total: res.length }));
                } catch (e) {
                  setErrorMsg(String(e));
                } finally {
                  setBatchImgBusy(false);
                }
              }}
            >
              <Play size={14} /> {batchImgBusy ? t("ai.startBusy") : t("ai.batchImgRun")}
            </button>
          </div>
        </div>
        <div className="row" style={{ marginBottom: batchImgResults.length ? 10 : 0 }}>
          <input
            className="input mono"
            placeholder={t("ai.batchImgOutPlaceholder")}
            value={batchImgOutDir}
            onChange={(e) => setBatchImgOutDir(e.target.value)}
          />
          <button
            type="button"
            className="btn"
            onClick={async () => {
              const d = await pickDirectory();
              if (d) setBatchImgOutDir(d);
            }}
          >
            <FolderOpen size={14} />
          </button>
        </div>
        {batchImgResults.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {batchImgResults.map((r) => (
              <div key={r.input_path} className="glass-card row" style={{ padding: "6px 10px", justifyContent: "space-between", fontSize: "12px" }}>
                <span className="mono">{basename(r.input_path)}</span>
                <span className={`pill ${r.success ? "ok" : "warn"}`} style={{ fontSize: "11px" }}>
                  {r.success ? r.engine_used ?? t("ai.readyBadge") : r.error ?? t("common.error")}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
