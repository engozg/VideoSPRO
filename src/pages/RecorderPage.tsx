import { Camera, Eraser, Mic, Monitor, PenTool, RefreshCw, Square, Video } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, formatBytes } from "../api/tauri";
import { useI18n } from "../i18n";
import type { CaptureSourcesReport, RecordingFileEntry } from "../types/studio";

type RecordMode = "screen" | "screen_pip" | "audio_only";

export function RecorderPage() {
  const { t } = useI18n();
  const [sources, setSources] = useState<CaptureSourcesReport | null>(null);
  const [recordings, setRecordings] = useState<RecordingFileEntry[]>([]);
  const [mode, setMode] = useState<RecordMode>("screen");
  const [selectedDisplay, setSelectedDisplay] = useState<number | null>(null);
  const [selectedCamera, setSelectedCamera] = useState<string>("default");
  const [outputPath, setOutputPath] = useState("");
  const [fps, setFps] = useState(60);
  const [codec, setCodec] = useState<"hevc" | "h264">("hevc");
  const [systemAudio, setSystemAudio] = useState(true);
  const [microphone, setMicrophone] = useState(false);
  const [countdownSetting, setCountdownSetting] = useState<0 | 3 | 5>(0);
  const [countdownRemaining, setCountdownRemaining] = useState<number | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [showBoard, setShowBoard] = useState(false);
  const [penColor, setPenColor] = useState("#0a84ff");
  const [penSize, setPenSize] = useState(4);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  const loadSourcesAndFiles = async () => {
    setErrorMsg(null);
    try {
      const [src, files, dirs] = await Promise.all([
        api.listCaptureSources(),
        api.listRecordings(),
        api.defaultDirs(),
      ]);
      setSources(src);
      setRecordings(files);
      if (src.displays.length > 0 && selectedDisplay === null) {
        setSelectedDisplay(src.displays[0].displayID);
      }
      if (src.cameras && src.cameras.length > 0 && selectedCamera === "default") {
        setSelectedCamera(src.cameras[0].uniqueID);
      }
      if (!outputPath && dirs.recordings) {
        const ext = mode === "audio_only" ? "m4a" : "mov";
        setOutputPath(`${dirs.recordings}/VideoSPRO_Rec_${Date.now()}.${ext}`);
      }
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  useEffect(() => {
    loadSourcesAndFiles();
  }, []);

  useEffect(() => {
    if (!activeJobId) return;
    const timer = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [activeJobId]);

  const executeStartRecording = async () => {
    setErrorMsg(null);
    setElapsedSec(0);
    const effectiveOut = outputPath.trim()
      ? mode === "audio_only" && !outputPath.endsWith(".m4a")
        ? outputPath.trim().replace(/\.[^.]+$/, ".m4a")
        : outputPath.trim()
      : "";
    try {
      const jid = await api.startRecording({
        output_path: effectiveOut,
        display_id: selectedDisplay,
        fps,
        codec,
        system_audio: systemAudio,
        microphone,
        duration_seconds: null,
        mode: mode === "audio_only" ? "audio_only" : "screen",
        camera_id: mode === "screen_pip" ? selectedCamera : null,
      });
      setActiveJobId(jid);
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleStart = async () => {
    if (countdownSetting <= 0) {
      await executeStartRecording();
      return;
    }
    setCountdownRemaining(countdownSetting);
    let left = countdownSetting;
    const timer = window.setInterval(() => {
      left -= 1;
      if (left <= 0) {
        window.clearInterval(timer);
        setCountdownRemaining(null);
        void executeStartRecording();
      } else {
        setCountdownRemaining(left);
      }
    }, 1000);
  };

  const handleStop = async () => {
    if (!activeJobId) return;
    try {
      await api.stopRecording(activeJobId);
      setActiveJobId(null);
      window.setTimeout(() => {
        api.listRecordings().then(setRecordings).catch(() => {});
      }, 900);
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current;
    if (!c) return { x: 0, y: 0 };
    const r = c.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / Math.max(1, r.width)) * c.width,
      y: ((e.clientY - r.top) / Math.max(1, r.height)) * c.height,
    };
  };

  const handleBoardDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    drawingRef.current = true;
    const p = getCanvasPoint(e);
    ctx.strokeStyle = penColor;
    ctx.lineWidth = penSize;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };

  const handleBoardMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const p = getCanvasPoint(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };

  const clearBoard = () => {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (c && ctx) ctx.clearRect(0, 0, c.width, c.height);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("rec.title")}</h1>
          <p className="page-desc">{t("rec.desc")}</p>
        </div>
        <div className="row">
          {countdownRemaining !== null && (
            <span className="pill warn mono tabular" style={{ fontSize: "13px" }}>
              {t("rec.starting", { s: countdownRemaining })}
            </span>
          )}
          <button type="button" className="btn" onClick={() => setShowBoard((v) => !v)}>
            <PenTool size={14} /> {showBoard ? t("rec.boardHide") : t("rec.boardShow")}
          </button>
          <button type="button" className="btn" onClick={loadSourcesAndFiles}>
            <RefreshCw size={14} /> {t("rec.refreshSources")}
          </button>
          {activeJobId ? (
            <button type="button" className="btn btn-danger" onClick={handleStop}>
              <Square size={14} /> {t("rec.stop", { s: elapsedSec })}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={handleStart} disabled={countdownRemaining !== null}>
              <Video size={14} /> {t("rec.start")}
            </button>
          )}
        </div>
      </div>

      {errorMsg && <div className="alert-box" style={{ marginBottom: 14 }}>{errorMsg}</div>}
      {sources && !sources.permissionGranted && (
        <div className="alert-box" style={{ marginBottom: 14 }}>
          <strong>{t("rec.permTitle")}</strong> {sources.errorMessage || t("rec.permFallback")}
        </div>
      )}

      <div className="grid-2" style={{ marginBottom: 16 }}>
        <section className="glass-panel section-card">
          <h2 className="section-title"><Monitor size={15} color="var(--accent-primary)" /> {t("rec.settingsTitle")}</h2>

          <div className="field-group">
            <span className="field-label">{t("rec.modeLabel")}</span>
            <div className="seg-group" role="group" aria-label={t("rec.modeLabel")} style={{ width: "100%" }}>
              <button type="button" className={`seg-btn ${mode === "screen" ? "active" : ""}`} aria-pressed={mode === "screen"} style={{ flex: 1, justifyContent: "center" }} onClick={() => setMode("screen")}>
                <Monitor size={12} /> {t("rec.modeScreen")}
              </button>
              <button type="button" className={`seg-btn ${mode === "screen_pip" ? "active" : ""}`} aria-pressed={mode === "screen_pip"} style={{ flex: 1, justifyContent: "center" }} onClick={() => setMode("screen_pip")}>
                <Camera size={12} /> {t("rec.modePip")}
              </button>
              <button type="button" className={`seg-btn ${mode === "audio_only" ? "active" : ""}`} aria-pressed={mode === "audio_only"} style={{ flex: 1, justifyContent: "center" }} onClick={() => setMode("audio_only")}>
                <Mic size={12} /> {t("rec.modeAudio")}
              </button>
            </div>
          </div>

          {mode !== "audio_only" && (
            <div className="field-group">
              <label className="field-label" htmlFor="rec-disp">{t("rec.displayLabel")}</label>
              <select
                id="rec-disp"
                className="select"
                value={selectedDisplay ?? ""}
                onChange={(e) => setSelectedDisplay(Number(e.target.value))}
              >
                {sources?.displays.length ? (
                  sources.displays.map((d) => (
                    <option key={d.displayID} value={d.displayID}>
                      {t("rec.displayItem", { id: d.displayID, w: d.width, h: d.height })}
                    </option>
                  ))
                ) : (
                  <option value="">{t("rec.displayDefault")}</option>
                )}
              </select>
            </div>
          )}

          {mode === "screen_pip" && (
            <div className="field-group">
              <label className="field-label" htmlFor="rec-cam">{t("rec.cameraLabel")}</label>
              <select id="rec-cam" className="select" value={selectedCamera} onChange={(e) => setSelectedCamera(e.target.value)}>
                {sources?.cameras?.length ? (
                  sources.cameras.map((c) => (
                    <option key={c.uniqueID} value={c.uniqueID}>{c.localizedName}</option>
                  ))
                ) : (
                  <option value="default">{t("rec.cameraDefault")}</option>
                )}
              </select>
            </div>
          )}

          <div className="grid-3">
            {mode !== "audio_only" && (
              <>
                <div className="field-group">
                  <label className="field-label" htmlFor="rec-fps">{t("rec.fpsLabel")}</label>
                  <select id="rec-fps" className="select" value={fps} onChange={(e) => setFps(Number(e.target.value))}>
                    <option value={30}>30 FPS</option>
                    <option value={60}>60 FPS</option>
                  </select>
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="rec-codec">{t("rec.codecLabel")}</label>
                  <select id="rec-codec" className="select" value={codec} onChange={(e) => setCodec(e.target.value as "hevc" | "h264")}>
                    <option value="hevc">HEVC</option>
                    <option value="h264">H.264</option>
                  </select>
                </div>
              </>
            )}
            <div className="field-group">
              <label className="field-label" htmlFor="rec-cd">{t("rec.countdownLabel")}</label>
              <select id="rec-cd" className="select" value={countdownSetting} onChange={(e) => setCountdownSetting(Number(e.target.value) as 0 | 3 | 5)}>
                <option value={0}>{t("rec.cdOff")}</option>
                <option value={3}>{t("rec.cdSec", { s: 3 })}</option>
                <option value={5}>{t("rec.cdSec", { s: 5 })}</option>
              </select>
            </div>
          </div>

          <div className="row" style={{ marginBottom: 12, flexWrap: "wrap" }}>
            <label className="row" style={{ fontSize: "13px", cursor: "pointer" }}>
              <input type="checkbox" checked={systemAudio} onChange={(e) => setSystemAudio(e.target.checked)} />
              {t("rec.systemAudio")}
            </label>
            <label className="row" style={{ fontSize: "13px", cursor: "pointer" }}>
              <input type="checkbox" checked={microphone} onChange={(e) => setMicrophone(e.target.checked)} />
              {t("rec.microphone")}
            </label>
          </div>

          <div className="field-group" style={{ marginBottom: 0 }}>
            <label className="field-label" htmlFor="rec-out">{t("rec.outputLabel")}</label>
            <input id="rec-out" className="input mono" value={outputPath} onChange={(e) => setOutputPath(e.target.value)} />
          </div>
        </section>

        <section className="glass-panel section-card">
          <h2 className="section-title">{t("rec.filesTitle", { count: recordings.length })}</h2>
          {recordings.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: "13px" }}>{t("rec.filesEmpty")}</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {recordings.map((rec) => (
                <div key={rec.path} className="glass-card row" style={{ padding: "10px 12px", justifyContent: "space-between" }}>
                  <div>
                    <div style={{ fontSize: "13px", fontWeight: 600 }}>{rec.name}</div>
                    <div className="tabular" style={{ fontSize: "11px", color: "var(--text-muted)" }}>{formatBytes(rec.size_bytes)}</div>
                  </div>
                  <button type="button" className="btn" style={{ padding: "4px 10px", fontSize: "12px" }} onClick={() => api.revealInFinder(rec.path)}>
                    {t("common.openFinder")}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {showBoard && (
        <section className="glass-panel section-card">
          <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
            <h2 className="section-title" style={{ margin: 0 }}>
              <PenTool size={15} color="var(--accent-primary)" /> {t("rec.boardTitle")}
            </h2>
            <div className="row">
              <input type="color" value={penColor} onChange={(e) => setPenColor(e.target.value)} aria-label={t("rec.penColorAria")} />
              <input type="range" min={2} max={14} value={penSize} onChange={(e) => setPenSize(Number(e.target.value))} aria-label={t("rec.penSizeAria")} />
              <button type="button" className="btn" style={{ padding: "4px 10px", fontSize: "12px" }} onClick={clearBoard}>
                <Eraser size={13} /> {t("rec.clearBoard")}
              </button>
            </div>
          </div>
          <canvas
            ref={canvasRef}
            width={1100}
            height={320}
            style={{ width: "100%", height: 260, background: "#09090b", borderRadius: 10, border: "1px solid var(--glass-border)", cursor: "crosshair" }}
            onPointerDown={handleBoardDown}
            onPointerMove={handleBoardMove}
            onPointerUp={() => { drawingRef.current = false; }}
            onPointerLeave={() => { drawingRef.current = false; }}
          />
        </section>
      )}
    </div>
  );
}
