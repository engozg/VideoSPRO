import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { api, isTauriRuntime } from "./api/tauri";
import { ActivityConsole } from "./components/ActivityConsole";
import { HardwareHud } from "./components/HardwareHud";
import { Sidebar } from "./components/Sidebar";
import { I18nProvider } from "./i18n";
import { AiStudioPage } from "./pages/AiStudioPage";
import { ConverterPage } from "./pages/ConverterPage";
import { DownloaderPage } from "./pages/DownloaderPage";
import { MetadataAuditPage } from "./pages/MetadataAuditPage";
import { RecorderPage } from "./pages/RecorderPage";
import { ToolboxPage } from "./pages/ToolboxPage";
import type {
  ConversionPreset,
  HardwareHudResponse,
  JobProgressEvent,
  LogEntry,
  StudioTab,
} from "./types/studio";

export function App() {
  const [activeTab, setActiveTab] = useState<StudioTab>("converter");
  const [hud, setHud] = useState<HardwareHudResponse | null>(null);
  const [presets, setPresets] = useState<ConversionPreset[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [jobs, setJobs] = useState<Record<string, JobProgressEvent>>({});

  const refreshHud = () => {
    if (!isTauriRuntime()) return;
    api.getHardwareHud().then(setHud).catch(() => {});
  };

  useEffect(() => {
    if (!isTauriRuntime()) return;
    refreshHud();
    api.getPresets().then(setPresets).catch(() => {});
    api.getLogs().then(setLogs).catch(() => {});

    const unlistenLog = listen<LogEntry>("studio-log", (ev) => {
      setLogs((prev) => [...prev.slice(-249), ev.payload]);
    });
    const unlistenProg = listen<JobProgressEvent>("job-progress", (ev) => {
      setJobs((prev) => ({ ...prev, [ev.payload.job_id]: ev.payload }));
    });

    return () => {
      unlistenLog.then((fn) => fn());
      unlistenProg.then((fn) => fn());
    };
  }, []);

  const handleCancelJob = async (jobId: string) => {
    if (!isTauriRuntime()) return;
    await api.cancelJob(jobId);
  };

  const activeJobs = Object.values(jobs).filter((j) => j.status === "running");
  const activeJobCount = activeJobs.length;

  return (
    <I18nProvider>
      <div className="studio-shell">
        <Sidebar activeTab={activeTab} onSelectTab={setActiveTab} activeJobCount={activeJobCount} />
        <div className="studio-main">
          <HardwareHud hud={hud} activeJob={activeJobs[0] ?? null} onRefresh={refreshHud} />
          <main className="workspace-scroll">
            {activeTab === "converter" && <ConverterPage presets={presets} />}
            {activeTab === "toolbox" && <ToolboxPage presets={presets} />}
            {activeTab === "ai_studio" && <AiStudioPage />}
            {activeTab === "recorder" && <RecorderPage />}
            {activeTab === "downloader" && <DownloaderPage />}
            {activeTab === "metadata" && <MetadataAuditPage />}
          </main>
          <ActivityConsole logs={logs} jobs={jobs} onCancelJob={handleCancelJob} />
        </div>
      </div>
    </I18nProvider>
  );
}

export default App;
