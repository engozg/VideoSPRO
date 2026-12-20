import { Columns2, Maximize2, Minus, Plus, RefreshCw, SplitSquareHorizontal } from "lucide-react";
import { useRef, useState } from "react";
import { useI18n } from "../i18n";

interface SplitPreviewProps {
  beforeSrc: string;
  afterSrc: string;
  beforeLabel?: string;
  afterLabel?: string;
  sourceResolution?: string;
  targetResolution?: string;
  elapsedMs?: number;
  loading?: boolean;
  onRefresh?: () => void;
  defaultMode?: "split" | "side_by_side";
}

export function SplitPreview({
  beforeSrc,
  afterSrc,
  beforeLabel,
  afterLabel,
  sourceResolution,
  targetResolution,
  elapsedMs,
  loading = false,
  onRefresh,
  defaultMode = "split",
}: SplitPreviewProps) {
  const { t } = useI18n();
  const resolvedBefore = beforeLabel ?? t("preview.original");
  const resolvedAfter = afterLabel ?? t("preview.defaultAfter");
  const [mode, setMode] = useState<"split" | "side_by_side">(defaultMode);
  const [splitPct, setSplitPct] = useState(50);
  const [zoom, setZoom] = useState(100);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragModeRef = useRef<"none" | "divider" | "pan">("none");
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });

  const clampZoom = (z: number) => Math.max(25, Math.min(400, z));

  const handleZoomStep = (delta: number) => {
    setZoom((prev) => {
      const next = clampZoom(prev + delta);
      if (next <= 100) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handleCycleZoom = () => {
    setZoom((prev) => {
      const next = prev < 150 ? 200 : prev < 250 ? 300 : 100;
      if (next <= 100) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handleResetView = () => {
    setZoom(100);
    setPan({ x: 0, y: 0 });
  };

  const updateDividerFromClientX = (clientX: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = Math.round(((clientX - rect.left) / rect.width) * 100);
    setSplitPct(Math.max(0, Math.min(100, pct)));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest(".preview-hud")) return;
    const isDivider = Boolean((e.target as HTMLElement).closest("[data-divider-handle='true']"));
    if (isDivider && mode === "split") {
      dragModeRef.current = "divider";
      e.currentTarget.setPointerCapture?.(e.pointerId);
      updateDividerFromClientX(e.clientX);
      return;
    }
    if (zoom > 100) {
      dragModeRef.current = "pan";
      dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragModeRef.current === "divider") {
      updateDividerFromClientX(e.clientX);
    } else if (dragModeRef.current === "pan") {
      setPan({
        x: dragStartRef.current.panX + (e.clientX - dragStartRef.current.x),
        y: dragStartRef.current.panY + (e.clientY - dragStartRef.current.y),
      });
    }
  };

  const handlePointerUp = () => {
    dragModeRef.current = "none";
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaY) < 1) return;
    e.preventDefault();
    handleZoomStep(e.deltaY < 0 ? 25 : -25);
  };

  const imgTransformStyle = {
    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom / 100})`,
  };

  const isModifiedView = zoom !== 100 || pan.x !== 0 || pan.y !== 0;

  return (
    <div>
      <div className="preview-topbar" style={{ marginBottom: 8 }}>
        <div className="row" style={{ gap: 8 }}>
          <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--text-primary)" }}>{resolvedBefore}</span>
          {sourceResolution && (
            <span className="mono tabular" style={{ fontSize: "11.5px", color: "var(--text-secondary)" }}>
              {sourceResolution}
            </span>
          )}
        </div>

        <div className="seg-group" role="group" aria-label={t("preview.modeGroup")}>
          <button
            type="button"
            className={`seg-btn ${mode === "split" ? "active" : ""}`}
            aria-pressed={mode === "split"}
            onClick={() => setMode("split")}
          >
            <SplitSquareHorizontal size={13} /> {t("preview.modeSplit")}
          </button>
          <button
            type="button"
            className={`seg-btn ${mode === "side_by_side" ? "active" : ""}`}
            aria-pressed={mode === "side_by_side"}
            onClick={() => setMode("side_by_side")}
          >
            <Columns2 size={13} /> {t("preview.modeSideBySide")}
          </button>
        </div>

        <div className="row" style={{ gap: 8 }}>
          {targetResolution && (
            <span className="mono tabular" style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--accent-primary)" }}>
              {targetResolution}
            </span>
          )}
          <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--text-secondary)" }}>
            {resolvedAfter}
            {typeof elapsedMs === "number" ? ` • ${elapsedMs.toFixed(0)} ms` : ""}
          </span>
        </div>
      </div>

      <div
        ref={stageRef}
        className="preview-stage"
        aria-label={t("preview.stageAria")}
        style={{ cursor: zoom > 100 ? "grab" : "default" }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
      >
        {mode === "split" ? (
          <div className="split-wrap">
            <img src={afterSrc} alt={resolvedAfter} className="split-img" style={imgTransformStyle} draggable={false} />
            <div
              style={{
                position: "absolute",
                inset: 0,
                clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
                pointerEvents: "none",
              }}
            >
              <img src={beforeSrc} alt={resolvedBefore} className="split-img" style={imgTransformStyle} draggable={false} />
            </div>
            <div
              data-divider-handle="true"
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: `${splitPct}%`,
                width: 14,
                marginLeft: -7,
                cursor: "ew-resize",
                display: "flex",
                justifyContent: "center",
                zIndex: 3,
              }}
            >
              <div
                style={{
                  width: 2,
                  height: "100%",
                  background: "var(--accent-primary)",
                  boxShadow: "0 0 8px rgba(10,132,255,0.65)",
                }}
              />
            </div>
            <span
              className="pill"
              style={{ position: "absolute", top: 10, left: 10, background: "rgba(9,9,11,0.78)" }}
            >
              {resolvedBefore}
            </span>
            <span
              className="pill cyan"
              style={{ position: "absolute", top: 10, right: 10, background: "rgba(9,9,11,0.78)" }}
            >
              {resolvedAfter}
            </span>
          </div>
        ) : (
          <div className="preview-pane-grid">
            <div className="preview-pane">
              <img src={beforeSrc} alt={resolvedBefore} className="split-img" style={imgTransformStyle} draggable={false} />
              <span
                className="pill"
                style={{ position: "absolute", top: 10, left: 10, background: "rgba(9,9,11,0.78)" }}
              >
                {resolvedBefore}
              </span>
            </div>
            <div className="preview-pane">
              <img src={afterSrc} alt={resolvedAfter} className="split-img" style={imgTransformStyle} draggable={false} />
              <span
                className="pill cyan"
                style={{ position: "absolute", top: 10, right: 10, background: "rgba(9,9,11,0.78)" }}
              >
                {resolvedAfter}
              </span>
            </div>
          </div>
        )}

        <div className="preview-hud">
          {onRefresh && (
            <button
              type="button"
              className="preview-hud-btn"
              onClick={onRefresh}
              disabled={loading}
              aria-label={t("preview.refreshAria")}
            >
              <RefreshCw size={12} /> {loading ? t("preview.refreshing") : t("preview.refresh")}
            </button>
          )}
          <button
            type="button"
            className="preview-hud-btn"
            onClick={() => handleZoomStep(-25)}
            disabled={zoom <= 25}
            aria-label={t("preview.zoomOutAria")}
          >
            <Minus size={12} />
          </button>
          <button
            type="button"
            className="preview-hud-btn mono tabular"
            onClick={handleCycleZoom}
            aria-label={t("preview.zoomRatioAria")}
          >
            %{zoom}
          </button>
          <button
            type="button"
            className="preview-hud-btn"
            onClick={() => handleZoomStep(25)}
            disabled={zoom >= 400}
            aria-label={t("preview.zoomInAria")}
          >
            <Plus size={12} />
          </button>
          {isModifiedView && (
            <button
              type="button"
              className="preview-hud-btn"
              onClick={handleResetView}
              aria-label={t("preview.fitAria")}
            >
              <Maximize2 size={11} /> {t("preview.fit")}
            </button>
          )}
        </div>
      </div>

      {mode === "split" && (
        <div className="row" style={{ marginTop: 10 }}>
          <span className="field-label tabular" style={{ minWidth: 120 }}>
            {t("preview.comparePct", { pct: splitPct })}
          </span>
          <input
            aria-label={t("preview.compareSliderAria")}
            type="range"
            min={0}
            max={100}
            value={splitPct}
            onChange={(e) => setSplitPct(Number(e.target.value))}
            style={{ flex: 1 }}
          />
        </div>
      )}
    </div>
  );
}
