import { useRef, useState } from "react";
import { useI18n } from "../i18n";

interface TimelineScrubberProps {
  duration: number;
  currentTime: number;
  trimStart: number;
  trimEnd: number;
  disabled?: boolean;
  onSeek: (sec: number) => void;
  onSeekCommit?: (sec: number) => void;
  onTrimChange: (start: number, end: number) => void;
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00:00";
  const whole = Math.floor(seconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

export function TimelineScrubber({
  duration,
  currentTime,
  trimStart,
  trimEnd,
  disabled = false,
  onSeek,
  onSeekCommit,
  onTrimChange,
}: TimelineScrubberProps) {
  const { t } = useI18n();
  const safeDuration = Math.max(duration, 0.1);
  const safeStart = Math.max(0, Math.min(trimStart, safeDuration));
  const safeEnd = Math.max(safeStart, Math.min(trimEnd > 0 ? trimEnd : safeDuration, safeDuration));
  const safeCurrent = Math.max(0, Math.min(currentTime, safeDuration));
  const minGap = Math.min(0.25, safeDuration * 0.05);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragTarget, setDragTarget] = useState<"playhead" | "start" | "end" | null>(null);
  const latestSeekRef = useRef(safeCurrent);

  const timeFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return safeCurrent;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return safeCurrent;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Number((ratio * safeDuration).toFixed(2));
  };

  const applyDrag = (target: "playhead" | "start" | "end", clientX: number) => {
    const sec = timeFromClientX(clientX);
    if (target === "playhead") {
      latestSeekRef.current = sec;
      onSeek(sec);
    } else if (target === "start") {
      const nextStart = Math.min(sec, Math.max(0, safeEnd - minGap));
      onTrimChange(nextStart, safeEnd);
    } else {
      const nextEnd = Math.max(sec, Math.min(safeDuration, safeStart + minGap));
      onTrimChange(safeStart, nextEnd);
    }
  };

  const handlePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    target: "playhead" | "start" | "end" = "playhead"
  ) => {
    if (disabled) return;
    e.stopPropagation();
    setDragTarget(target);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    applyDrag(target, e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragTarget || disabled) return;
    applyDrag(dragTarget, e.clientX);
  };

  const handlePointerUp = () => {
    if (!dragTarget) return;
    if (dragTarget === "playhead") {
      onSeekCommit?.(latestSeekRef.current);
    }
    setDragTarget(null);
  };

  const startPct = (safeStart / safeDuration) * 100;
  const endPct = (safeEnd / safeDuration) * 100;
  const playPct = (safeCurrent / safeDuration) * 100;

  return (
    <div className="timeline-bar" style={{ opacity: disabled ? 0.55 : 1 }}>
      <div
        ref={trackRef}
        className="timeline-track"
        onPointerDown={(e) => handlePointerDown(e, "playhead")}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div className="timeline-rail">
          <div
            className="timeline-range"
            style={{ left: `${startPct}%`, width: `${Math.max(0, endPct - startPct)}%` }}
          />
          <div
            className="timeline-flag"
            role="slider"
            aria-label={t("timeline.startHandleAria")}
            aria-valuemin={0}
            aria-valuemax={safeDuration}
            aria-valuenow={safeStart}
            tabIndex={disabled ? -1 : 0}
            style={{ left: `${startPct}%` }}
            onPointerDown={(e) => handlePointerDown(e, "start")}
          />
          <div
            className="timeline-flag"
            role="slider"
            aria-label={t("timeline.endHandleAria")}
            aria-valuemin={0}
            aria-valuemax={safeDuration}
            aria-valuenow={safeEnd}
            tabIndex={disabled ? -1 : 0}
            style={{ left: `${endPct}%` }}
            onPointerDown={(e) => handlePointerDown(e, "end")}
          />
          <div className="timeline-playhead" style={{ left: `${playPct}%` }} />
        </div>
      </div>

      <div className="row" style={{ justifyContent: "space-between", marginTop: 6, fontSize: "11px" }}>
        <span className="mono tabular" style={{ color: "var(--accent-emerald)" }}>
          {formatTimecode(safeStart)}
        </span>
        <span className="mono tabular" style={{ color: "var(--text-primary)", fontWeight: 600 }}>
          {t("timeline.frame", { time: formatTimecode(safeCurrent) })}
        </span>
        <span className="mono tabular" style={{ color: "var(--accent-emerald)" }}>
          {formatTimecode(safeEnd)}
        </span>
      </div>

      <div className="row" style={{ gap: 10, marginTop: 6 }}>
        <label className="row" style={{ flex: 1, gap: 6, fontSize: "11px", color: "var(--text-muted)" }}>
          <span>{t("timeline.play")}</span>
          <input
            aria-label={t("timeline.playAria")}
            type="range"
            min={0}
            max={safeDuration}
            step={0.1}
            disabled={disabled}
            value={safeCurrent}
            onChange={(e) => {
              const sec = Number(e.target.value);
              latestSeekRef.current = sec;
              onSeek(sec);
            }}
            onMouseUp={() => onSeekCommit?.(latestSeekRef.current)}
            onTouchEnd={() => onSeekCommit?.(latestSeekRef.current)}
            style={{ flex: 1 }}
          />
        </label>
        <label className="row" style={{ gap: 6, fontSize: "11px", color: "var(--text-muted)" }}>
          <span>{t("timeline.in")}</span>
          <input
            aria-label={t("timeline.inAria")}
            type="range"
            min={0}
            max={safeDuration}
            step={0.1}
            disabled={disabled}
            value={safeStart}
            onChange={(e) => {
              const nextStart = Math.min(Number(e.target.value), Math.max(0, safeEnd - minGap));
              onTrimChange(nextStart, safeEnd);
            }}
            style={{ width: 72 }}
          />
        </label>
        <label className="row" style={{ gap: 6, fontSize: "11px", color: "var(--text-muted)" }}>
          <span>{t("timeline.out")}</span>
          <input
            aria-label={t("timeline.outAria")}
            type="range"
            min={0}
            max={safeDuration}
            step={0.1}
            disabled={disabled}
            value={safeEnd}
            onChange={(e) => {
              const nextEnd = Math.max(Number(e.target.value), Math.min(safeDuration, safeStart + minGap));
              onTrimChange(safeStart, nextEnd);
            }}
            style={{ width: 72 }}
          />
        </label>
      </div>
    </div>
  );
}
