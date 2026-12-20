import { CheckCircle2, FileCheck2, FolderOpen, Search, ShieldCheck, Tags } from "lucide-react";
import { useEffect, useState } from "react";
import { api, deriveOutputPath, pickOpenFile } from "../api/tauri";
import type { OnlineMetadataMatch, SecurityAuditSummary } from "../types/studio";

export function MetadataAuditPage() {
  const [inputPath, setInputPath] = useState("");
  const [outputPath, setOutputPath] = useState("");
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [album, setAlbum] = useState("");
  const [genre, setGenre] = useState("");
  const [date, setDate] = useState("");
  const [description, setDescription] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchEntity, setSearchEntity] = useState("movie");
  const [matches, setMatches] = useState<OnlineMetadataMatch[]>([]);
  const [audit, setAudit] = useState<SecurityAuditSummary | null>(null);
  const [shaTarget, setShaTarget] = useState("");
  const [shaExpected, setShaExpected] = useState("");
  const [shaResult, setShaResult] = useState<{ sha256: string; verified: boolean | null } | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    api.securityAudit().then(setAudit).catch(() => {});
  }, []);

  const handleLoadTags = async (pathOverride?: string) => {
    const p = (pathOverride ?? inputPath).trim();
    if (!p) return;
    setErrorMsg(null);
    try {
      const tags = await api.readMetadata(p);
      setTitle(tags.title ?? "");
      setArtist(tags.artist ?? "");
      setAlbum(tags.album ?? "");
      setGenre(tags.genre ?? "");
      setDate(tags.date ?? "");
      setDescription(tags.description ?? tags.comment ?? "");
      setStatusMsg("Mevcut metadata etiketleri okundu.");
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleSaveTags = async () => {
    if (!inputPath.trim() || !outputPath.trim()) {
      setErrorMsg("Girdi ve yeni çıktı dosya yolunu belirtin.");
      return;
    }
    setErrorMsg(null);
    try {
      const saved = await api.writeMetadata(inputPath.trim(), outputPath.trim(), {
        title: title || null,
        artist: artist || null,
        album: album || null,
        genre: genre || null,
        date: date || null,
        comment: null,
        description: description || null,
      });
      setStatusMsg(`Metadata kayıpsız (-c copy) olarak yazıldı: ${saved}`);
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleOnlineSearch = async () => {
    if (!searchQuery.trim()) return;
    setErrorMsg(null);
    try {
      const list = await api.searchMetadataOnline(searchQuery.trim(), searchEntity);
      setMatches(list);
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleCheckSha256 = async () => {
    if (!shaTarget.trim()) return;
    setErrorMsg(null);
    try {
      const res = await api.computeSha256(shaTarget.trim(), shaExpected.trim() || null);
      setShaResult({ sha256: res.sha256, verified: res.verified });
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Metadata Stüdyosu &amp; RCRAFT Güvenlik Denetimi</h1>
          <p className="page-desc">
            Kayıpsız MP4/MKV/MOV etiketleme, strict HTTPS iTunes araması ve geleneksel masaüstü medya araçları vs VideoSPRO güvenlik karşılaştırması.
          </p>
        </div>
      </div>

      {errorMsg && <div className="alert-box" style={{ marginBottom: 14 }}>{errorMsg}</div>}
      {statusMsg && <div className="alert-box ok" style={{ marginBottom: 14 }}>{statusMsg}</div>}

      <div className="grid-2" style={{ marginBottom: 16 }}>
        <section className="glass-panel section-card">
          <h2 className="section-title"><Tags size={15} color="var(--accent-cyan)" /> Kayıpsız Etiket Düzenleyici (-c copy)</h2>
          <div className="field-group">
            <label className="field-label" htmlFor="meta-in">Medya Dosyası</label>
            <div className="row">
              <input id="meta-in" className="input mono" value={inputPath} onChange={(e) => setInputPath(e.target.value)} placeholder="/Users/.../film.mp4" />
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const f = await pickOpenFile([{ name: "Medya", extensions: ["mp4", "mov", "m4v", "mkv", "m4a"] }]);
                  if (!f) return;
                  setInputPath(f);
                  setOutputPath(deriveOutputPath(f, "tagged", "mp4"));
                  await handleLoadTags(f);
                }}
              >
                <FolderOpen size={14} /> Seç
              </button>
              <button type="button" className="btn" onClick={() => handleLoadTags()}>Oku</button>
            </div>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="meta-out">Yeni Çıktı Yolu</label>
            <input id="meta-out" className="input mono" value={outputPath} onChange={(e) => setOutputPath(e.target.value)} />
          </div>

          <div className="grid-2">
            <div className="field-group">
              <label className="field-label" htmlFor="meta-title">Başlık</label>
              <input id="meta-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="meta-artist">Sanatçı / Yönetmen</label>
              <input id="meta-artist" className="input" value={artist} onChange={(e) => setArtist(e.target.value)} />
            </div>
          </div>

          <div className="grid-3">
            <div className="field-group">
              <label className="field-label" htmlFor="meta-album">Albüm / Seri</label>
              <input id="meta-album" className="input" value={album} onChange={(e) => setAlbum(e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="meta-genre">Tür</label>
              <input id="meta-genre" className="input" value={genre} onChange={(e) => setGenre(e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="meta-date">Yıl / Tarih</label>
              <input id="meta-date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>

          <button type="button" className="btn btn-primary" onClick={handleSaveTags}>
            Etiketleri Kayıpsız Kaydet
          </button>
        </section>

        <section className="glass-panel section-card">
          <h2 className="section-title"><Search size={15} color="var(--accent-indigo)" /> Strict HTTPS iTunes Store Arama</h2>
          <div className="row" style={{ marginBottom: 12 }}>
            <input className="input" placeholder="Film, dizi veya parça adı..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
            <select className="select" style={{ maxWidth: 130 }} value={searchEntity} onChange={(e) => setSearchEntity(e.target.value)}>
              <option value="movie">Film</option>
              <option value="tvEpisode">Dizi Bölümü</option>
              <option value="musicTrack">Müzik</option>
            </select>
            <button type="button" className="btn" onClick={handleOnlineSearch}>Ara</button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 230, overflowY: "auto" }}>
            {matches.map((m, idx) => (
              <div key={`${m.title}-${idx}`} className="glass-card row" style={{ padding: 10, justifyContent: "space-between" }}>
                <div>
                  <div style={{ fontSize: "13px", fontWeight: 600 }}>{m.title}</div>
                  <div style={{ fontSize: "11.5px", color: "var(--text-secondary)" }}>
                    {m.artist ?? ""} {m.release_year ? `• ${m.release_year}` : ""} {m.genre ? `• ${m.genre}` : ""}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: "4px 10px", fontSize: "11.5px" }}
                  onClick={() => {
                    setTitle(m.title);
                    setArtist(m.artist ?? "");
                    setAlbum(m.album ?? "");
                    setGenre(m.genre ?? "");
                    setDate(m.release_year ?? "");
                    setDescription(m.description ?? "");
                  }}
                >
                  Uygula
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid-2">
        <section className="glass-panel section-card">
          <h2 className="section-title"><ShieldCheck size={15} color="var(--accent-emerald)" /> RCRAFT Güvenlik &amp; Mimari Denetim Tablosu</h2>
          <table className="audit-table">
            <thead>
              <tr>
                <th>Denetim Alanı</th>
                <th>Geleneksel Araçlar</th>
                <th>VideoSPRO RCRAFT</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Ağ Güvenliği (ATS)</td>
                <td style={{ color: "var(--accent-rose)" }}>NSAllowsArbitraryLoads: true</td>
                <td style={{ color: "var(--accent-emerald)" }}>{audit?.https_only_models ? "Strict HTTPS (TLS 1.3)" : "..."}</td>
              </tr>
              <tr>
                <td>Model Bütünlüğü</td>
                <td style={{ color: "var(--accent-rose)" }}>MD5</td>
                <td style={{ color: "var(--accent-emerald)" }}>{audit?.sha256_verification ? "SHA-256" : "..."}</td>
              </tr>
              <tr>
                <td>Entitlements</td>
                <td style={{ color: "var(--accent-rose)" }}>Geçersiz blob (yok sayılıyor)</td>
                <td style={{ color: "var(--accent-emerald)" }}>{audit?.entitlements_valid ? "Geçerli plutil XML" : "..."}</td>
              </tr>
              <tr>
                <td>CoreML Birimleri</td>
                <td style={{ color: "var(--accent-amber)" }}>Sabit CPUAndGPU (ANE kapalı)</td>
                <td style={{ color: "var(--accent-emerald)" }}>{audit?.coreml_compute_units ?? "MLComputeUnits.all"}</td>
              </tr>
              <tr>
                <td>Ses/Ekran Yakalama</td>
                <td style={{ color: "var(--accent-amber)" }}>2016 BGM sanal sürücüsü</td>
                <td style={{ color: "var(--accent-emerald)" }}>Doğrudan ScreenCaptureKit</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="glass-panel section-card">
          <h2 className="section-title"><FileCheck2 size={15} color="var(--accent-cyan)" /> Yerel SHA-256 Bütünlük Doğrulayıcı</h2>
          <div className="field-group">
            <label className="field-label" htmlFor="sha-file">Dosya Yolu</label>
            <div className="row">
              <input id="sha-file" className="input mono" value={shaTarget} onChange={(e) => setShaTarget(e.target.value)} placeholder="/Users/.../dosya.mlpackage" />
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const f = await pickOpenFile();
                  if (f) setShaTarget(f);
                }}
              >
                Seç
              </button>
            </div>
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="sha-exp">Beklenen SHA-256 (İsteğe Bağlı)</label>
            <input id="sha-exp" className="input mono" value={shaExpected} onChange={(e) => setShaExpected(e.target.value)} placeholder="64 karakterlik hex özeti" />
          </div>
          <button type="button" className="btn btn-primary" onClick={handleCheckSha256}>
            <CheckCircle2 size={14} /> SHA-256 Hesapla &amp; Doğrula
          </button>

          {shaResult && (
            <div className={`alert-box ${shaResult.verified === false ? "" : "ok"}`} style={{ marginTop: 12 }}>
              <div className="mono" style={{ fontSize: "11.5px", wordBreak: "break-all" }}>{shaResult.sha256}</div>
              {shaResult.verified !== null && (
                <div style={{ marginTop: 4, fontWeight: 600 }}>
                  {shaResult.verified ? "Bütünlük doğrulandı (Eşleşti)." : "UYARI: SHA-256 eşleşmedi!"}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
