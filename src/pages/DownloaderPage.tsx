import { Download, FolderOpen, Globe, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { api, formatBytes, formatDuration, pickDirectory } from "../api/tauri";
import type { DownloadInspectResult } from "../types/studio";

export function DownloaderPage() {
  const [url, setUrl] = useState("");
  const [proxy, setProxy] = useState("");
  const [outputDir, setOutputDir] = useState("");
  const [audioOnly, setAudioOnly] = useState(false);
  const [selectedFormat, setSelectedFormat] = useState("");
  const [inspect, setInspect] = useState<DownloadInspectResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    api.defaultDirs().then((d) => {
      if (d.downloads) setOutputDir(d.downloads);
    }).catch(() => {});
  }, []);

  const handleInspect = async () => {
    if (!url.trim()) {
      setErrorMsg("Lütfen geçerli bir http:// veya https:// medya URL'si girin.");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg("Bağlantı yt-dlp ile çözümleniyor...");
    try {
      const res = await api.inspectDownloadUrl(url.trim(), proxy.trim() || null);
      setInspect(res);
      setSelectedFormat(res.formats[0]?.format_id ?? "");
      setStatusMsg(`Bulundu: ${res.title}`);
    } catch (e) {
      setErrorMsg(String(e));
      setStatusMsg(null);
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async () => {
    if (!url.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg("İndirme ve FFmpeg birleştirme başlatıldı...");
    try {
      const path = await api.startDownload({
        url: url.trim(),
        output_dir: outputDir.trim(),
        format_id: selectedFormat || null,
        audio_only: audioOnly,
        proxy: proxy.trim() || null,
      });
      setStatusMsg(`İndirme tamamlandı: ${path}`);
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Medya İndirici</h1>
          <p className="page-desc">
            Kabuk enjeksiyonu olmadan doğrudan yt-dlp + FFmpeg birleştirme ile video, playlist ve ses indirme.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={handleDownload} disabled={busy || !url.trim()}>
          <Download size={15} /> {busy ? "İndiriliyor..." : "İndirmeyi Başlat"}
        </button>
      </div>

      {errorMsg && <div className="alert-box" style={{ marginBottom: 14 }}>{errorMsg}</div>}
      {statusMsg && <div className="alert-box ok" style={{ marginBottom: 14 }}>{statusMsg}</div>}

      <section className="glass-panel section-card" style={{ marginBottom: 16 }}>
        <h2 className="section-title"><Globe size={15} color="var(--accent-cyan)" /> URL Analizi ve Çıktı Konumu</h2>
        <div className="field-group">
          <label className="field-label" htmlFor="dl-url">Medya / Oynatma Listesi URL</label>
          <div className="row">
            <input id="dl-url" className="input mono" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." />
            <button type="button" className="btn" onClick={handleInspect} disabled={busy}>
              <Search size={14} /> Formatları Çözümle
            </button>
          </div>
        </div>

        <div className="grid-2">
          <div className="field-group">
            <label className="field-label" htmlFor="dl-dir">İndirme Klasörü</label>
            <div className="row">
              <input id="dl-dir" className="input mono" value={outputDir} onChange={(e) => setOutputDir(e.target.value)} />
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const dir = await pickDirectory();
                  if (dir) setOutputDir(dir);
                }}
              >
                <FolderOpen size={14} />
              </button>
            </div>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="dl-proxy">Proxy (İsteğe Bağlı)</label>
            <input id="dl-proxy" className="input mono" placeholder="http://127.0.0.1:8080" value={proxy} onChange={(e) => setProxy(e.target.value)} />
          </div>
        </div>

        <label className="row" style={{ fontSize: "13px", cursor: "pointer" }}>
          <input type="checkbox" checked={audioOnly} onChange={(e) => setAudioOnly(e.target.checked)} />
          Yalnızca Ses İndir (.m4a olarak çıkar)
        </label>
      </section>

      {inspect && (
        <section className="glass-panel section-card">
          <h2 className="section-title">{inspect.title}</h2>
          <div className="row" style={{ marginBottom: 12, flexWrap: "wrap" }}>
            {inspect.uploader && <span className="pill">Kanal: {inspect.uploader}</span>}
            {inspect.duration_seconds && <span className="pill">Süre: {formatDuration(inspect.duration_seconds)}</span>}
            {inspect.is_playlist && <span className="pill cyan">Oynatma Listesi ({inspect.playlist_count} öğe)</span>}
          </div>

          {!audioOnly && inspect.formats.length > 0 && (
            <div className="field-group">
              <label className="field-label" htmlFor="dl-fmt">Video Kalitesi / Formatı</label>
              <select id="dl-fmt" className="select" value={selectedFormat} onChange={(e) => setSelectedFormat(e.target.value)}>
                {inspect.formats.map((f) => (
                  <option key={f.format_id} value={f.format_id}>
                    [{f.format_id}] {f.resolution} • {f.ext} • {f.vcodec} {f.filesize_approx ? `(${formatBytes(f.filesize_approx)})` : ""} {f.format_note}
                  </option>
                ))}
              </select>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
