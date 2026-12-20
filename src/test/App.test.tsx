import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { api, deriveOutputPath, formatBytes, formatDuration } from "../api/tauri";
import { HardwareHud } from "../components/HardwareHud";
import { SplitPreview } from "../components/SplitPreview";
import { TimelineScrubber } from "../components/TimelineScrubber";
import { LOCALES_MAP, STORAGE_KEY, SUPPORTED_LOCALES } from "../i18n";
import { AiStudioPage } from "../pages/AiStudioPage";

describe("VideoSPRO Studio UI & Yardımcılar", () => {
  it("dosya boyutu, süre ve çıktı yolunu doğru biçimlendirir", () => {
    expect(formatBytes(1024 * 1024 * 5)).toBe("5.0 MB");
    expect(formatDuration(125)).toBe("02:05");
    expect(deriveOutputPath("/Users/test/demo.mov", "hevc_10bit_vt", "mp4")).toBe(
      "/Users/test/demo_hevc_10bit_vt.mp4"
    );
  });

  it("SplitPreview kaydırıcısı yüzde değerini günceller", () => {
    render(<SplitPreview beforeSrc="data:image/png;base64,AA==" afterSrc="data:image/png;base64,BB==" />);
    const slider = screen.getByLabelText("Karşılaştırma kaydırıcısı") as HTMLInputElement;
    expect(slider.value).toBe("50");
    fireEvent.change(slider, { target: { value: "75" } });
    expect(screen.getByText(/Karşılaştırma: %75/)).toBeInTheDocument();
  });

  it("App tüm 5 RCRAFT sekmesini Türkçe olarak render eder ve sekmeler arası geçiş yapar", () => {
    vi.stubGlobal("__TAURI_INTERNALS__", undefined);
    render(<App />);
    expect(screen.getByText("Video & Ses Dönüştürücü")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Toolbox & Sıkıştırıcı"));
    expect(screen.getByText(/12 yerleşik video düzenleme aracı/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /Toplu Kuyruk/ }));
    expect(screen.getByText(/Hedef MB Sıkıştırıcı/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("AI Stüdyo"));
    expect(screen.getByText(/Güvenli Model Kataloğu/)).toBeInTheDocument();
    expect(screen.getByText(/Toplu Görsel AI/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("Ekran Kaydı"));
    expect(screen.getByText(/ScreenCaptureKit Ekran & Ses Kaydı/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sadece Ses/ })).toBeInTheDocument();

    fireEvent.click(screen.getByText("Medya İndirici"));
    expect(screen.getByText(/URL Analizi ve Çıktı Konumu/)).toBeInTheDocument();

    fireEvent.click(screen.getByText("Metadata & Güvenlik"));
    expect(screen.getByText(/RCRAFT Güvenlik & Mimari Denetim Tablosu/)).toBeInTheDocument();
  });

  it("AI Stüdyo katalog kartlarına tıklayınca sekme, motor ve seçili durumunu senkronize eder", async () => {
    vi.spyOn(api, "computeTilePlan").mockResolvedValue({
      inputWidth: 1920,
      inputHeight: 1080,
      scale: 2,
      alignmentMultiple: 16,
      alignedWidth: 1920,
      alignedHeight: 1088,
      overlap: 32,
      mode: "dynamic",
      tileWidth: 960,
      tileHeight: 544,
      tiles: [],
    });
    vi.spyOn(api, "getAiCatalog").mockResolvedValue([
      {
        id: "coreml_esrgan_x2",
        name: "Real-ESRGAN x2 (CoreML ANE + GPU)",
        category: "super_resolution",
        backend: "coreml_ane",
        scale: 2,
        alignment_multiple: 16,
        url: "https://huggingface.co/qualcomm/Real-ESRGAN-x4plus/resolve/main/Real-ESRGAN-x4plus.mlpackage.zip",
        sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        size_mb: 64.2,
        local_path: null,
        downloaded: false,
        description: "CoreML modeli",
      },
      {
        id: "ffmpeg_minterpolate_ssim",
        name: "Optik Akış Kare Enterpolasyonu (SSIM 0.70 Korumalı)",
        category: "frame_interpolation",
        backend: "ffmpeg_filter",
        scale: 2,
        alignment_multiple: 16,
        url: "https://videospro.local/builtin/minterpolate",
        sha256: "builtin",
        size_mb: 0,
        local_path: "Yerleşik",
        downloaded: true,
        description: "MEMC",
      },
    ]);

    render(<AiStudioPage />);

    const memcTitle = await screen.findByText("Optik Akış Kare Enterpolasyonu (SSIM 0.70 Korumalı)");
    const memcCard = memcTitle.closest('[role="button"]') as HTMLElement;
    fireEvent.click(memcCard);

    expect(memcCard).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("tab", { name: "Kare Enterpolasyonu (MEMC)" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    const engineSelect = screen.getByLabelText("Çıkarım Motoru") as HTMLSelectElement;
    expect(engineSelect.value).toBe("metal_gpu");

    const esrganCard = screen
      .getByText("Real-ESRGAN x2 (CoreML ANE + GPU)")
      .closest('[role="button"]') as HTMLElement;
    fireEvent.click(esrganCard);

    expect(esrganCard).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("tab", { name: "Süper Çözünürlük (SR)" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(engineSelect.value).toBe("coreml_ane");

    vi.restoreAllMocks();
  });

  it("SplitPreview Yan Yana / Bölünmüş modu, yakınlaştırma ve Yenile kontrollerini çalıştırır", () => {
    const onRefresh = vi.fn();
    render(
      <SplitPreview
        beforeSrc="data:image/png;base64,AA=="
        afterSrc="data:image/png;base64,BB=="
        sourceResolution="576 × 1024"
        targetResolution="1152 × 2048"
        onRefresh={onRefresh}
      />
    );

    const sideBySideBtn = screen.getByRole("button", { name: /Yan Yana/ });
    const splitBtn = screen.getByRole("button", { name: /Bölünmüş/ });
    expect(splitBtn).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(sideBySideBtn);
    expect(sideBySideBtn).toHaveAttribute("aria-pressed", "true");
    expect(splitBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByLabelText("Karşılaştırma kaydırıcısı")).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Yakınlaştır"));
    expect(screen.getByLabelText("Yakınlaştırma oranı")).toHaveTextContent("%125");

    fireEvent.click(screen.getByLabelText("Görünümü sığdır"));
    expect(screen.getByLabelText("Yakınlaştırma oranı")).toHaveTextContent("%100");

    fireEvent.click(screen.getByLabelText("Önizlemeyi yenile"));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("TimelineScrubber zaman kodlarını gösterir ve arama/kesim geri çağrılarını tetikler", () => {
    const onSeek = vi.fn();
    const onTrimChange = vi.fn();
    render(
      <TimelineScrubber
        duration={5}
        currentTime={1}
        trimStart={0}
        trimEnd={5}
        onSeek={onSeek}
        onTrimChange={onTrimChange}
      />
    );

    expect(screen.getByText("00:00:00")).toBeInTheDocument();
    expect(screen.getByText("Kare: 00:00:01")).toBeInTheDocument();
    expect(screen.getByText("00:00:05")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Oynatma konumu"), { target: { value: "3.2" } });
    expect(onSeek).toHaveBeenCalledWith(3.2);

    fireEvent.change(screen.getByLabelText("Başlangıç kesim"), { target: { value: "1.5" } });
    expect(onTrimChange).toHaveBeenCalledWith(1.5, 5);

    fireEvent.change(screen.getByLabelText("Bitiş kesim"), { target: { value: "4" } });
    expect(onTrimChange).toHaveBeenCalledWith(0, 4);
  });

  it("HardwareHud aktif iş hız ve FPS telemetrisini gösterir", () => {
    render(
      <HardwareHud
        hud={null}
        activeJob={{
          job_id: "j1",
          module: "converter",
          status: "running",
          progress: 42,
          message: "İşleniyor",
          fps: 420.5,
          speed: "14.2x",
        }}
        onRefresh={vi.fn()}
      />
    );
    expect(screen.getByText("14.2x • 421 FPS")).toBeInTheDocument();
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it("6 dil sözlüğünde (TR, EN, DE, FR, ES, IT) tam anahtar eşitliği ve boş olmayan metinler bulunur", () => {
    const baseKeys = Object.keys(LOCALES_MAP.tr).sort();
    expect(SUPPORTED_LOCALES.map((l) => l.code)).toEqual(["tr", "en", "de", "fr", "es", "it"]);
    for (const loc of SUPPORTED_LOCALES) {
      const dict = LOCALES_MAP[loc.code];
      expect(Object.keys(dict).sort()).toEqual(baseKeys);
      for (const k of baseKeys) {
        expect(dict[k as keyof typeof dict].trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("yan menüdeki dil seçici tüm 6 dili canlı değiştirir ve localStorage içinde saklar", () => {
    vi.stubGlobal("__TAURI_INTERNALS__", undefined);
    render(<App />);
    const langSelect = screen.getByLabelText("Arayüz dili") as HTMLSelectElement;

    const checks: Array<{ code: string; heading: string; label: string }> = [
      { code: "en", heading: "Video & Audio Converter", label: "Interface language" },
      { code: "de", heading: "Video- & Audiokonverter", label: "Oberflächensprache" },
      { code: "fr", heading: "Convertisseur Vidéo & Audio", label: "Langue de l'interface" },
      { code: "es", heading: "Convertidor de Vídeo y Audio", label: "Idioma de la interfaz" },
      { code: "it", heading: "Convertitore Video & Audio", label: "Lingua interfaccia" },
      { code: "tr", heading: "Video & Ses Dönüştürücü", label: "Arayüz dili" },
    ];

    for (const c of checks) {
      fireEvent.change(langSelect, { target: { value: c.code } });
      expect(screen.getByText(c.heading)).toBeInTheDocument();
      expect(langSelect).toHaveAttribute("aria-label", c.label);
      expect(window.localStorage.getItem(STORAGE_KEY)).toBe(c.code);
    }
  });
});
