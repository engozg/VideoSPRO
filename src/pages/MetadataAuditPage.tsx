import { CheckCircle2, FileCheck2, FolderOpen, Search, ShieldCheck, Tags } from "lucide-react";
import { useEffect, useState } from "react";
import { api, deriveOutputPath, pickOpenFile } from "../api/tauri";
import { useI18n } from "../i18n";
import type { OnlineMetadataMatch, SecurityAuditSummary } from "../types/studio";

export function MetadataAuditPage() {
  const { t } = useI18n();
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
      setStatusMsg(t("meta.tagsRead"));
    } catch (e) {
      setErrorMsg(String(e));
    }
  };

  const handleSaveTags = async () => {
    if (!inputPath.trim() || !outputPath.trim()) {
      setErrorMsg(t("meta.errPaths"));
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
      setStatusMsg(t("meta.tagsSaved", { path: saved }));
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
          <h1 className="page-title">{t("meta.title")}</h1>
          <p className="page-desc">{t("meta.desc")}</p>
        </div>
      </div>

      {errorMsg && <div className="alert-box" style={{ marginBottom: 14 }}>{errorMsg}</div>}
      {statusMsg && <div className="alert-box ok" style={{ marginBottom: 14 }}>{statusMsg}</div>}

      <div className="grid-2" style={{ marginBottom: 16 }}>
        <section className="glass-panel section-card">
          <h2 className="section-title"><Tags size={15} color="var(--accent-cyan)" /> {t("meta.editorTitle")}</h2>
          <div className="field-group">
            <label className="field-label" htmlFor="meta-in">{t("meta.fileLabel")}</label>
            <div className="row">
              <input id="meta-in" className="input mono" value={inputPath} onChange={(e) => setInputPath(e.target.value)} placeholder="/Users/.../film.mp4" />
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const f = await pickOpenFile([{ name: t("common.media"), extensions: ["mp4", "mov", "m4v", "mkv", "m4a"] }]);
                  if (!f) return;
                  setInputPath(f);
                  setOutputPath(deriveOutputPath(f, "tagged", "mp4"));
                  await handleLoadTags(f);
                }}
              >
                <FolderOpen size={14} /> {t("common.select")}
              </button>
              <button type="button" className="btn" onClick={() => handleLoadTags()}>{t("common.read")}</button>
            </div>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="meta-out">{t("meta.outputLabel")}</label>
            <input id="meta-out" className="input mono" value={outputPath} onChange={(e) => setOutputPath(e.target.value)} />
          </div>

          <div className="grid-2">
            <div className="field-group">
              <label className="field-label" htmlFor="meta-title">{t("meta.fieldTitle")}</label>
              <input id="meta-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="meta-artist">{t("meta.fieldArtist")}</label>
              <input id="meta-artist" className="input" value={artist} onChange={(e) => setArtist(e.target.value)} />
            </div>
          </div>

          <div className="grid-3">
            <div className="field-group">
              <label className="field-label" htmlFor="meta-album">{t("meta.fieldAlbum")}</label>
              <input id="meta-album" className="input" value={album} onChange={(e) => setAlbum(e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="meta-genre">{t("meta.fieldGenre")}</label>
              <input id="meta-genre" className="input" value={genre} onChange={(e) => setGenre(e.target.value)} />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="meta-date">{t("meta.fieldDate")}</label>
              <input id="meta-date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>

          <button type="button" className="btn btn-primary" onClick={handleSaveTags}>
            {t("meta.saveBtn")}
          </button>
        </section>

        <section className="glass-panel section-card">
          <h2 className="section-title"><Search size={15} color="var(--accent-indigo)" /> {t("meta.itunesTitle")}</h2>
          <div className="row" style={{ marginBottom: 12 }}>
            <input className="input" placeholder={t("meta.itunesPlaceholder")} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
            <select className="select" style={{ maxWidth: 130 }} value={searchEntity} onChange={(e) => setSearchEntity(e.target.value)}>
              <option value="movie">{t("meta.entityMovie")}</option>
              <option value="tvEpisode">{t("meta.entityTv")}</option>
              <option value="musicTrack">{t("meta.entityMusic")}</option>
            </select>
            <button type="button" className="btn" onClick={handleOnlineSearch}>{t("common.search")}</button>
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
                  {t("common.apply")}
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid-2">
        <section className="glass-panel section-card">
          <h2 className="section-title"><ShieldCheck size={15} color="var(--accent-emerald)" /> {t("meta.auditTitle")}</h2>
          <table className="audit-table">
            <thead>
              <tr>
                <th>{t("meta.colArea")}</th>
                <th>{t("meta.colLegacy")}</th>
                <th>VideoSPRO RCRAFT</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{t("meta.rowAts")}</td>
                <td style={{ color: "var(--accent-rose)" }}>NSAllowsArbitraryLoads: true</td>
                <td style={{ color: "var(--accent-emerald)" }}>{audit?.https_only_models ? "Strict HTTPS (TLS 1.3)" : "..."}</td>
              </tr>
              <tr>
                <td>{t("meta.rowIntegrity")}</td>
                <td style={{ color: "var(--accent-rose)" }}>MD5</td>
                <td style={{ color: "var(--accent-emerald)" }}>{audit?.sha256_verification ? "SHA-256" : "..."}</td>
              </tr>
              <tr>
                <td>{t("meta.rowEntitlements")}</td>
                <td style={{ color: "var(--accent-rose)" }}>{t("meta.legacyBlob")}</td>
                <td style={{ color: "var(--accent-emerald)" }}>{audit?.entitlements_valid ? t("meta.validXml") : "..."}</td>
              </tr>
              <tr>
                <td>{t("meta.rowCoreml")}</td>
                <td style={{ color: "var(--accent-amber)" }}>{t("meta.legacyCoreml")}</td>
                <td style={{ color: "var(--accent-emerald)" }}>{audit?.coreml_compute_units ?? "MLComputeUnits.all"}</td>
              </tr>
              <tr>
                <td>{t("meta.rowCapture")}</td>
                <td style={{ color: "var(--accent-amber)" }}>{t("meta.legacyCapture")}</td>
                <td style={{ color: "var(--accent-emerald)" }}>{t("meta.newCapture")}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="glass-panel section-card">
          <h2 className="section-title"><FileCheck2 size={15} color="var(--accent-cyan)" /> {t("meta.shaTitle")}</h2>
          <div className="field-group">
            <label className="field-label" htmlFor="sha-file">{t("meta.shaFileLabel")}</label>
            <div className="row">
              <input id="sha-file" className="input mono" value={shaTarget} onChange={(e) => setShaTarget(e.target.value)} placeholder="/Users/.../model.mlpackage" />
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const f = await pickOpenFile();
                  if (f) setShaTarget(f);
                }}
              >
                {t("common.select")}
              </button>
            </div>
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="sha-exp">{t("meta.shaExpLabel")}</label>
            <input id="sha-exp" className="input mono" value={shaExpected} onChange={(e) => setShaExpected(e.target.value)} placeholder={t("meta.shaExpPlaceholder")} />
          </div>
          <button type="button" className="btn btn-primary" onClick={handleCheckSha256}>
            <CheckCircle2 size={14} /> {t("meta.shaBtn")}
          </button>

          {shaResult && (
            <div className={`alert-box ${shaResult.verified === false ? "" : "ok"}`} style={{ marginTop: 12 }}>
              <div className="mono" style={{ fontSize: "11.5px", wordBreak: "break-all" }}>{shaResult.sha256}</div>
              {shaResult.verified !== null && (
                <div style={{ marginTop: 4, fontWeight: 600 }}>
                  {shaResult.verified ? t("meta.shaOk") : t("meta.shaFail")}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
