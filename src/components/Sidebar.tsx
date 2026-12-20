import {
  Activity,
  Cpu,
  Download,
  Film,
  ShieldCheck,
  Sparkles,
  Video,
  Wrench,
} from "lucide-react";
import logoImg from "../assets/videospro-logo.png";
import type { StudioTab } from "../types/studio";

interface SidebarProps {
  activeTab: StudioTab;
  onSelectTab: (tab: StudioTab) => void;
  activeJobCount: number;
}

const NAV_ITEMS: Array<{
  id: StudioTab;
  label: string;
  sub: string;
  icon: typeof Film;
}> = [
  { id: "converter", label: "Dönüştürücü", sub: "Level-3 VT & Auto Copy", icon: Film },
  { id: "toolbox", label: "Toolbox & Sıkıştırıcı", sub: "12 Araç & Toplu Kuyruk", icon: Wrench },
  { id: "ai_studio", label: "AI Stüdyo", sub: "CoreML ANE & Metal", icon: Sparkles },
  { id: "recorder", label: "Ekran Kaydı", sub: "ScreenCaptureKit", icon: Video },
  { id: "downloader", label: "Medya İndirici", sub: "yt-dlp & Akış", icon: Download },
  { id: "metadata", label: "Metadata & Güvenlik", sub: "RCRAFT Denetimi", icon: ShieldCheck },
];

export function Sidebar({ activeTab, onSelectTab, activeJobCount }: SidebarProps) {
  return (
    <aside className="studio-sidebar" aria-label="Ana stüdyo menüsü">
      <div className="brand-lockup">
        <img src={logoImg} alt="VideoSPRO logosu" className="brand-logo" />
        <div>
          <div className="brand-title">VideoSPRO</div>
          <div className="brand-sub">RCRAFT Clean-Room v1.0</div>
        </div>
      </div>

      <nav className="nav-list">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`nav-btn ${isActive ? "active" : ""}`}
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? "page" : undefined}
            >
              <Icon size={18} />
              <div>
                <div>{item.label}</div>
                <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>{item.sub}</div>
              </div>
            </button>
          );
        })}
      </nav>

      <div className="glass-card" style={{ padding: "12px", fontSize: "12px" }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="row" style={{ gap: 6, color: "var(--text-secondary)" }}>
            <Cpu size={14} /> Apple Silicon
          </span>
          <span className="hud-item" style={{ padding: "2px 8px", fontSize: "10.5px" }}>
            <span className="status-dot ok" /> ANE + Metal
          </span>
        </div>
        <div
          className="row tabular"
          style={{ marginTop: 8, justifyContent: "space-between", color: "var(--text-muted)" }}
        >
          <span className="row" style={{ gap: 6 }}>
            <Activity size={13} /> Aktif İşler
          </span>
          <strong style={{ color: activeJobCount > 0 ? "var(--accent-primary)" : "var(--text-primary)" }}>
            {activeJobCount}
          </strong>
        </div>
      </div>
    </aside>
  );
}
