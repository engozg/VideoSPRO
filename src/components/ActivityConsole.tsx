import { ChevronDown, ChevronUp, Terminal, XCircle } from "lucide-react";
import { useState } from "react";
import { useI18n } from "../i18n";
import type { JobProgressEvent, LogEntry } from "../types/studio";

interface ActivityConsoleProps {
  logs: LogEntry[];
  jobs: Record<string, JobProgressEvent>;
  onCancelJob: (jobId: string) => void;
}

export function ActivityConsole({ logs, jobs, onCancelJob }: ActivityConsoleProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const jobList = Object.values(jobs);
  const activeJobs = jobList.filter((j) => j.status === "running");

  return (
    <section className="console-drawer" aria-label={t("console.ariaLabel")}>
      <div
        className="console-header"
        role="button"
        tabIndex={0}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") setOpen((v) => !v);
        }}
      >
        <div className="row">
          <Terminal size={14} color="var(--accent-primary)" />
          <strong>{t("console.title")}</strong>
          <span className="pill" style={{ padding: "2px 8px", fontSize: "11px" }}>
            {t("console.counts", { active: activeJobs.length, logs: logs.length })}
          </span>
        </div>
        <div className="row">
          {activeJobs[0] && (
            <span className="tabular mono" style={{ color: "var(--accent-primary)" }}>
              {activeJobs[0].module}: %{activeJobs[0].progress.toFixed(1)}
              {activeJobs[0].speed ? ` • ${activeJobs[0].speed}` : ""}
              {activeJobs[0].fps ? ` • ${activeJobs[0].fps.toFixed(0)} FPS` : ""}
            </span>
          )}
          {open ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </div>
      </div>

      {open && (
        <div className="console-body">
          {jobList.length > 0 && (
            <div style={{ marginBottom: 10 }}>
              {jobList.map((job) => (
                <div
                  key={job.job_id}
                  className="row"
                  style={{ justifyContent: "space-between", padding: "4px 0", borderBottom: "1px solid rgba(255,255,255,0.05)" }}
                >
                  <span>
                    [{job.module}] {job.message} ({job.status})
                  </span>
                  <div className="row">
                    <span className="tabular">%{job.progress.toFixed(1)}</span>
                    {job.status === "running" && (
                      <button
                        type="button"
                        className="btn btn-danger"
                        style={{ padding: "2px 8px", fontSize: "11px" }}
                        onClick={() => onCancelJob(job.job_id)}
                      >
                        <XCircle size={12} /> {t("console.stop")}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {logs.length === 0 ? (
            <div style={{ color: "var(--text-muted)" }}>{t("console.empty")}</div>
          ) : (
            logs
              .slice()
              .reverse()
              .map((log) => (
                <div key={log.id} style={{ padding: "2px 0", color: log.level === "error" ? "var(--accent-rose)" : log.level === "success" ? "var(--accent-emerald)" : "var(--text-secondary)" }}>
                  [{log.module}] {log.message}
                </div>
              ))
          )}
        </div>
      )}
    </section>
  );
}
