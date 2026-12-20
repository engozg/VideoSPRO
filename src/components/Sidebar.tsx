import {
  Activity,
  Cpu,
  Download,
  Film,
  Globe,
  ShieldCheck,
  Sparkles,
  Video,
  Wrench,
} from "lucide-react";
import logoImg from "../assets/videospro-logo.png";
import { SUPPORTED_LOCALES, useI18n, type Locale, type TranslationKey } from "../i18n";
import type { StudioTab } from "../types/studio";

interface SidebarProps {
  activeTab: StudioTab;
  onSelectTab: (tab: StudioTab) => void;
  activeJobCount: number;
}

const NAV_ITEMS: Array<{
  id: StudioTab;
  labelKey: TranslationKey;
  subKey: TranslationKey;
  icon: typeof Film;
}> = [
  { id: "converter", labelKey: "sidebar.nav.converter", subKey: "sidebar.nav.converterSub", icon: Film },
  { id: "toolbox", labelKey: "sidebar.nav.toolbox", subKey: "sidebar.nav.toolboxSub", icon: Wrench },
  { id: "ai_studio", labelKey: "sidebar.nav.ai_studio", subKey: "sidebar.nav.ai_studioSub", icon: Sparkles },
  { id: "recorder", labelKey: "sidebar.nav.recorder", subKey: "sidebar.nav.recorderSub", icon: Video },
  { id: "downloader", labelKey: "sidebar.nav.downloader", subKey: "sidebar.nav.downloaderSub", icon: Download },
  { id: "metadata", labelKey: "sidebar.nav.metadata", subKey: "sidebar.nav.metadataSub", icon: ShieldCheck },
];

export function Sidebar({ activeTab, onSelectTab, activeJobCount }: SidebarProps) {
  const { locale, setLocale, t } = useI18n();

  return (
    <aside className="studio-sidebar" aria-label={t("sidebar.menuLabel")}>
      <div className="brand-lockup">
        <img src={logoImg} alt="VideoSPRO" className="brand-logo" />
        <div>
          <div className="brand-title">VideoSPRO</div>
          <div className="brand-sub">{t("sidebar.brandSub")}</div>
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
                <div>{t(item.labelKey)}</div>
                <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>{t(item.subKey)}</div>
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
            <Activity size={13} /> {t("sidebar.activeJobs")}
          </span>
          <strong style={{ color: activeJobCount > 0 ? "var(--accent-primary)" : "var(--text-primary)" }}>
            {activeJobCount}
          </strong>
        </div>
        <div className="row" style={{ marginTop: 10, paddingTop: 9, borderTop: "1px solid var(--glass-border)", justifyContent: "space-between", gap: 8 }}>
          <span className="row" style={{ gap: 6, color: "var(--text-muted)", fontSize: "11.5px" }}>
            <Globe size={13} />
            <span>{SUPPORTED_LOCALES.find((l) => l.code === locale)?.label ?? "TR"}</span>
          </span>
          <select
            className="lang-select"
            aria-label={t("sidebar.languageLabel")}
            value={locale}
            onChange={(e) => setLocale(e.target.value as Locale)}
          >
            {SUPPORTED_LOCALES.map((item) => (
              <option key={item.code} value={item.code}>
                {item.nativeName}
              </option>
            ))}
          </select>
        </div>
      </div>
    </aside>
  );
}
