import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { DetailDrawer } from "../components/DetailDrawer";
import { EstanteView } from "../components/EstanteView";
import { SettingsModal } from "../components/SettingsModal";
import { Sidebar } from "../components/Sidebar";
import type {
  AppSettingsView,
  ExportMarkdownResult,
  MaterialCard,
  ShelfItem,
  StudyTrail,
} from "../types/crivo";

const invokeMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn().mockResolvedValue(undefined),
}));

const BASE_SETTINGS: AppSettingsView = {
  aiProvider: "none",
  aiBaseUrl: "",
  aiModel: "",
  hasApiKey: false,
  apiKeyMask: null,
  exportDir: "C:\\Users\\Filipe\\Documents\\Crivo-Notas",
  exportStyle: "obsidian",
};

describe("Sidebar settings trigger", () => {
  it("renders Configurações button with active AI status and invokes onOpenSettings", async () => {
    const user = userEvent.setup();
    const onOpenSettings = vi.fn();

    const { rerender } = render(
      <Sidebar
        activeView="radar"
        onSelectView={vi.fn()}
        shelfCount={3}
        scanning={false}
        aiProvider="none"
        onOpenSettings={onOpenSettings}
      />
    );

    const btn = screen.getByRole("button", { name: /configurações/i });
    expect(btn).toBeInTheDocument();
    expect(screen.getByText(/ia:\s*copiar prompt/i)).toBeInTheDocument();

    await user.click(btn);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    rerender(
      <Sidebar
        activeView="radar"
        onSelectView={vi.fn()}
        shelfCount={3}
        scanning={false}
        aiProvider="ollama"
        onOpenSettings={onOpenSettings}
      />
    );

    expect(screen.getByText(/ia:\s*ollama/i)).toBeInTheDocument();
  });
});

describe("SettingsModal", () => {
  it("auto-fills defaults on provider switch, tests connection, toggles export style, and saves request", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue({
      ...BASE_SETTINGS,
      aiProvider: "ollama",
      aiBaseUrl: "http://localhost:11434",
      aiModel: "llama3.2",
      exportStyle: "markdown",
    });
    const onTestConnection = vi.fn().mockResolvedValue({
      ok: true,
      message: 'Conectado ao Ollama · modelo "llama3.2" pronto',
      latencyMs: 42,
    });
    const onClose = vi.fn();

    render(
      <SettingsModal
        open={true}
        settings={BASE_SETTINGS}
        onClose={onClose}
        onSave={onSave}
        onTestConnection={onTestConnection}
      />
    );

    // Switch provider to Ollama local
    await user.click(screen.getByRole("button", { name: /ollama local/i }));

    const urlInput = screen.getByLabelText(/url base/i) as HTMLInputElement;
    const modelInput = screen.getByLabelText(/modelo/i) as HTMLInputElement;
    expect(urlInput.value).toBe("http://localhost:11434");
    expect(modelInput.value).toBe("llama3.2");

    // Click Testar conexão
    await user.click(screen.getByRole("button", { name: /testar conexão/i }));
    await waitFor(() => {
      expect(onTestConnection).toHaveBeenCalledWith(
        expect.objectContaining({
          aiProvider: "ollama",
          aiBaseUrl: "http://localhost:11434",
          aiModel: "llama3.2",
        })
      );
    });
    expect(
      await screen.findByText(/conectado ao ollama.*42\s*ms/i)
    ).toBeInTheDocument();

    // Switch export style to Markdown padrão
    await user.click(screen.getByRole("button", { name: /markdown padrão/i }));

    // Save settings
    await user.click(screen.getByRole("button", { name: /salvar/i }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          aiProvider: "ollama",
          aiBaseUrl: "http://localhost:11434",
          aiModel: "llama3.2",
          exportStyle: "markdown",
          clearApiKey: false,
        })
      );
    });
  });

  it("shows masked API key badge and lets user clear saved key for Gemini", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue({
      ...BASE_SETTINGS,
      aiProvider: "gemini",
      aiBaseUrl: "https://generativelanguage.googleapis.com",
      aiModel: "gemini-2.5-flash",
      hasApiKey: false,
      apiKeyMask: null,
    });

    render(
      <SettingsModal
        open={true}
        settings={{
          ...BASE_SETTINGS,
          aiProvider: "gemini",
          aiBaseUrl: "https://generativelanguage.googleapis.com",
          aiModel: "gemini-2.5-flash",
          hasApiKey: true,
          apiKeyMask: "AIza...9999",
        }}
        onClose={vi.fn()}
        onSave={onSave}
        onTestConnection={vi.fn()}
      />
    );

    expect(screen.getByText(/AIza\.\.\.9999/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /limpar chave/i }));
    await user.click(screen.getByRole("button", { name: /salvar/i }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          aiProvider: "gemini",
          clearApiKey: true,
        })
      );
    });
  });

  it("restores inactive provider key metadata on switch and warns when URL origin changes", async () => {
    const user = userEvent.setup();

    render(
      <SettingsModal
        open={true}
        settings={{
          ...BASE_SETTINGS,
          aiProvider: "ollama",
          aiBaseUrl: "http://localhost:11434",
          aiModel: "llama3.2",
          providers: {
            ollama: {
              baseUrl: "http://localhost:11434",
              model: "llama3.2",
              hasApiKey: false,
              apiKeyMask: null,
              keyOrigin: null,
            },
            gemini: {
              baseUrl: "https://generativelanguage.googleapis.com",
              model: "gemini-2.5-pro",
              hasApiKey: true,
              apiKeyMask: "AIza...7777",
              keyOrigin: "https://generativelanguage.googleapis.com:443",
            },
          },
        }}
        onClose={vi.fn()}
        onSave={vi.fn()}
        onTestConnection={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: /gemini/i }));
    expect(screen.getByText(/AIza\.\.\.7777/)).toBeInTheDocument();
    expect(
      (screen.getByLabelText(/modelo/i) as HTMLInputElement).value
    ).toBe("gemini-2.5-pro");

    // Changing URL origin hides saved badge and warns user
    const urlInput = screen.getByLabelText(/url base/i);
    await user.clear(urlInput);
    await user.type(urlInput, "https://proxy.example.org");
    expect(screen.queryByText(/AIza\.\.\.7777/)).not.toBeInTheDocument();
    expect(screen.getByText(/origem alterada/i)).toBeInTheDocument();
  });
});

function makeCard(id: string, title: string, score = 88): MaterialCard {
  return {
    id,
    url: `https://example.com/${id}`,
    title,
    format: "guide",
    language: "EN",
    sourceLabel: "Docs",
    authorOrChannel: "Author",
    publishedYear: 2026,
    estimatedLabel: "15 min",
    isFree: true,
    score,
    breakdown: {
      coverage: 90,
      density: 86,
      trust: 88,
      studyFit: 85,
      querylessMode: false,
    },
    delivers: ["Fundamentos claros"],
    warnings: [],
    whyPassed: ["Fonte oficial"],
    excerpts: [],
    extractedTextPreview: "Preview text for AI.",
  };
}

function makeShelfItem(
  id: string,
  title: string,
  collection = "Rust"
): ShelfItem {
  const card = makeCard(id, title, 90);
  return {
    id,
    url: card.url,
    collection,
    status: "toStudy",
    notes: "",
    aiVerdict: null,
    card,
    createdAt: "2026-12-08T10:00:00Z",
    updatedAt: "2026-12-08T10:00:00Z",
  };
}

describe("DetailDrawer direct AI & analysis modes", () => {
  it("shows mode pills, Configurar IA direta when unconfigured, and Analisar agora when configured", async () => {
    const user = userEvent.setup();
    const card = makeCard("rust-1", "Rust Async Primer", 92);
    const onOpenSettings = vi.fn();
    const onAnalyzeWithAi = vi.fn().mockResolvedValue({
      content: "Resumo estruturado gerado pelo Ollama.",
      mode: "summary",
      provider: "ollama",
      model: "llama3.2",
      elapsedMs: 310,
      savedToShelf: true,
    });

    const { rerender } = render(
      <DetailDrawer
        card={card}
        shelfItem={null}
        collections={["Rust"]}
        goal="aprender rust async"
        aiProvider="none"
        onOpenSettings={onOpenSettings}
        onAnalyzeWithAi={onAnalyzeWithAi}
        onClose={vi.fn()}
        onOpenExternal={vi.fn()}
        onSaveToShelf={vi.fn()}
        onUpdateShelfItem={vi.fn()}
        onDeleteShelfItem={vi.fn()}
        onCopyAiPrompt={vi.fn()}
        onSaveVerdict={vi.fn()}
      />
    );

    expect(screen.getByRole("button", { name: /^veredito$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^resumo$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^roteiro$/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /configurar ia direta/i }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    // Rerender with Ollama configured
    rerender(
      <DetailDrawer
        card={card}
        shelfItem={makeShelfItem("rust-1", "Rust Async Primer", "Rust")}
        collections={["Rust"]}
        goal="aprender rust async"
        aiProvider="ollama"
        onOpenSettings={onOpenSettings}
        onAnalyzeWithAi={onAnalyzeWithAi}
        onClose={vi.fn()}
        onOpenExternal={vi.fn()}
        onSaveToShelf={vi.fn()}
        onUpdateShelfItem={vi.fn()}
        onDeleteShelfItem={vi.fn()}
        onCopyAiPrompt={vi.fn()}
        onSaveVerdict={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: /^resumo$/i }));
    await user.click(screen.getByRole("button", { name: /analisar agora/i }));

    await waitFor(() => {
      expect(onAnalyzeWithAi).toHaveBeenCalledWith(
        "aprender rust async",
        [card],
        "summary"
      );
    });

    const textarea = screen.getByPlaceholderText(
      /cole aqui o veredito/i
    ) as HTMLTextAreaElement;
    expect(textarea.value).toBe("Resumo estruturado gerado pelo Ollama.");
    expect(
      screen.getByText(/salvo automaticamente na estante/i)
    ).toBeInTheDocument();
  });

  it("shows unsaved hint when direct AI succeeds on a card not yet in Estante", async () => {
    const user = userEvent.setup();
    const card = makeCard("unsaved-1", "Unsaved Guide", 86);
    const onAnalyzeWithAi = vi.fn().mockResolvedValue({
      content: "Veredito direto para item não salvo.",
      mode: "verdict",
      provider: "ollama",
      model: "llama3.2",
      elapsedMs: 180,
      savedToShelf: false,
    });

    render(
      <DetailDrawer
        card={card}
        shelfItem={null}
        collections={["Gerais"]}
        goal="estudar"
        aiProvider="ollama"
        onAnalyzeWithAi={onAnalyzeWithAi}
        onClose={vi.fn()}
        onOpenExternal={vi.fn()}
        onSaveToShelf={vi.fn()}
        onUpdateShelfItem={vi.fn()}
        onDeleteShelfItem={vi.fn()}
        onCopyAiPrompt={vi.fn()}
        onSaveVerdict={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: /analisar agora/i }));
    expect(
      await screen.findByText(/ainda não está na estante/i)
    ).toBeInTheDocument();
  });

  it("cancels stale in-flight Analisar agora result if user switches cards", async () => {
    const user = userEvent.setup();
    const cardA = makeCard("card-a", "Card A", 90);
    const cardB = makeCard("card-b", "Card B", 88);
    let resolveAi!: (val: {
      content: string;
      mode: "verdict";
      provider: "ollama";
      model: "llama3.2";
      elapsedMs: number;
      savedToShelf: boolean;
    }) => void;
    const onAnalyzeWithAi = vi.fn(
      () =>
        new Promise<{
          content: string;
          mode: "verdict";
          provider: "ollama";
          model: "llama3.2";
          elapsedMs: number;
          savedToShelf: boolean;
        }>((res) => {
          resolveAi = res;
        })
    );

    const { rerender } = render(
      <DetailDrawer
        card={cardA}
        shelfItem={null}
        collections={["Gerais"]}
        goal="estudar A"
        aiProvider="ollama"
        onAnalyzeWithAi={onAnalyzeWithAi}
        onClose={vi.fn()}
        onOpenExternal={vi.fn()}
        onSaveToShelf={vi.fn()}
        onUpdateShelfItem={vi.fn()}
        onDeleteShelfItem={vi.fn()}
        onCopyAiPrompt={vi.fn()}
        onSaveVerdict={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: /analisar agora/i }));
    expect(screen.getByRole("button", { name: /analisando/i })).toBeDisabled();

    // Switch to Card B while Card A's AI call is still in-flight
    rerender(
      <DetailDrawer
        card={cardB}
        shelfItem={null}
        collections={["Gerais"]}
        goal="estudar B"
        aiProvider="ollama"
        onAnalyzeWithAi={onAnalyzeWithAi}
        onClose={vi.fn()}
        onOpenExternal={vi.fn()}
        onSaveToShelf={vi.fn()}
        onUpdateShelfItem={vi.fn()}
        onDeleteShelfItem={vi.fn()}
        onCopyAiPrompt={vi.fn()}
        onSaveVerdict={vi.fn()}
      />
    );

    // Button is immediately ready on Card B
    expect(screen.getByRole("button", { name: /analisar agora/i })).toBeEnabled();

    // Resolve Card A's request — must NOT overwrite Card B's textarea
    resolveAi({
      content: "Veredito antigo do Card A",
      mode: "verdict",
      provider: "ollama",
      model: "llama3.2",
      elapsedMs: 250,
      savedToShelf: false,
    });
    await waitFor(() => {
      const textarea = screen.getByPlaceholderText(
        /cole aqui o veredito/i
      ) as HTMLTextAreaElement;
      expect(textarea.value).toBe("");
    });
  });
});

describe("EstanteView study trail & Markdown export", () => {
  it("renders Montar trilha & Exportar Markdown, shows 3-stage trail + aiWarning, clears on collection switch, and dismisses export banner", async () => {
    const user = userEvent.setup();
    const item1 = makeShelfItem("s1", "Rust Basics Guide", "Rust");
    const item2 = makeShelfItem("s2", "Async Tokio Deep Dive", "Rust");
    const onBuildStudyTrail = vi.fn();
    const onClearStudyTrail = vi.fn();
    const onExportMarkdown = vi.fn();
    const onClearExportResult = vi.fn();
    const onOpenExportFolder = vi.fn();
    const onOpenItem = vi.fn();

    const trail: StudyTrail = {
      collection: "Rust",
      totalItems: 2,
      completedItems: 0,
      totalEstimatedMinutes: 55,
      steps: [
        {
          order: 1,
          stage: "fundamentals",
          stageLabel: "Fundamentos",
          shelfItemId: item1.id,
          title: item1.card.title,
          format: "guide",
          estimatedLabel: "15 min",
          estimatedMinutes: 15,
          status: "toStudy",
          score: 90,
          rationale: "Introdução rápida para construir base",
        },
        {
          order: 2,
          stage: "deepening",
          stageLabel: "Aprofundamento",
          shelfItemId: item2.id,
          title: item2.card.title,
          format: "course",
          estimatedLabel: "40 min",
          estimatedMinutes: 40,
          status: "toStudy",
          score: 88,
          rationale: "Aprofundamento estruturado",
        },
      ],
      aiGuidance: null,
      aiWarning: "Provedor de IA não configurado — exibindo trilha determinística.",
    };

    const exportResult: ExportMarkdownResult = {
      exportPath: "C:\\Users\\Filipe\\Documents\\Crivo-Notas\\Rust",
      indexFile: "C:\\Users\\Filipe\\Documents\\Crivo-Notas\\Rust\\_Índice.md",
      filesWritten: 3,
      collectionsExported: 1,
      style: "obsidian",
    };

    render(
      <EstanteView
        items={[item1, item2]}
        collections={[{ name: "Rust", total: 2, done: 0, studying: 0 }]}
        aiConfigured={true}
        studyTrail={trail}
        exportResult={exportResult}
        onBuildStudyTrail={onBuildStudyTrail}
        onClearStudyTrail={onClearStudyTrail}
        onExportMarkdown={onExportMarkdown}
        onClearExportResult={onClearExportResult}
        onOpenExportFolder={onOpenExportFolder}
        onOpenItem={onOpenItem}
        onStatusChange={vi.fn()}
        onOpenExternal={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: /montar trilha/i }));
    expect(onBuildStudyTrail).toHaveBeenCalledWith(null, false);

    // 3-stage trail panel content + AI enrichment trigger + warning
    expect(screen.getByText(/trilha de estudo · rust/i)).toBeInTheDocument();
    expect(screen.getByText(/1 · fundamentos/i)).toBeInTheDocument();
    expect(screen.getByText(/2 · aprofundamento/i)).toBeInTheDocument();
    expect(
      screen.getByText(/exibindo trilha determinística/i)
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /enriquecer roteiro com ia/i })
    );
    expect(onBuildStudyTrail).toHaveBeenCalledWith(null, true);

    await user.click(
      screen.getByRole("button", { name: /1\.\s*rust basics guide/i })
    );
    expect(onOpenItem).toHaveBeenCalledWith(item1);

    // Export Markdown, Abrir pasta, and dismiss banner
    await user.click(
      screen.getByRole("button", { name: /exportar markdown/i })
    );
    expect(onExportMarkdown).toHaveBeenCalledWith(null);

    expect(screen.getByText(/3 arquivos exportados/i)).toBeInTheDocument();
    expect(screen.getByText(/\(Obsidian\)/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /abrir pasta/i }));
    expect(onOpenExportFolder).toHaveBeenCalledWith(exportResult.exportPath);

    await user.click(
      screen.getByRole("button", { name: /fechar aviso de exportação/i })
    );
    expect(onClearExportResult).toHaveBeenCalledTimes(1);

    // Switching collection clears stale trail & export result
    await user.click(screen.getByRole("button", { name: /#rust/i }));
    expect(onClearStudyTrail).toHaveBeenCalledTimes(1);
    expect(onClearExportResult).toHaveBeenCalledTimes(2);
  });
});

describe("App Phase 3 Study Bridge integration", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    window.sessionStorage.setItem("crivo:booted", "1");
  });

  it("opens Configurações, saves Ollama, runs Analisar agora in DetailDrawer, and exports Markdown in Estante", async () => {
    const user = userEvent.setup();
    const savedItem = makeShelfItem("s1", "Tokio Async Book", "Rust");
    let currentSettings: AppSettingsView = { ...BASE_SETTINGS };

    invokeMock.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
      switch (cmd) {
        case "list_shelf":
          return Promise.resolve([savedItem]);
        case "list_collections":
          return Promise.resolve([{ name: "Rust", total: 1, done: 0, studying: 0 }]);
        case "list_watches":
          return Promise.resolve([]);
        case "list_watch_findings":
          return Promise.resolve([]);
        case "get_app_settings":
          return Promise.resolve(currentSettings);
        case "save_app_settings": {
          const req = (args as { request: { aiProvider: AppSettingsView["aiProvider"]; aiBaseUrl: string; aiModel: string; exportDir: string; exportStyle: AppSettingsView["exportStyle"] } }).request;
          currentSettings = {
            ...currentSettings,
            aiProvider: req.aiProvider,
            aiBaseUrl: req.aiBaseUrl,
            aiModel: req.aiModel,
            exportDir: req.exportDir,
            exportStyle: req.exportStyle,
          };
          return Promise.resolve(currentSettings);
        }
        case "analyze_with_ai":
          return Promise.resolve({
            content: "Veredito automático do Ollama.",
            mode: "verdict",
            provider: "ollama",
            model: "llama3.2",
            elapsedMs: 120,
            savedToShelf: true,
          });
        case "export_shelf_markdown":
          return Promise.resolve({
            exportPath: "C:\\Users\\Filipe\\Documents\\Crivo-Notas",
            indexFile: "C:\\Users\\Filipe\\Documents\\Crivo-Notas\\_Índice Estante.md",
            filesWritten: 2,
            collectionsExported: 1,
            style: "obsidian",
          });
        case "open_export_folder":
          return Promise.resolve(undefined);
        default:
          return Promise.resolve([]);
      }
    });

    render(<App />);

    // 1. Open Configurações from Sidebar and save Ollama
    await user.click(screen.getByRole("button", { name: /configurações/i }));
    await user.click(screen.getByRole("button", { name: /ollama local/i }));
    await user.click(screen.getByRole("button", { name: /^salvar$/i }));

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith(
        "save_app_settings",
        expect.anything()
      );
    });
    expect(screen.getByText(/ia:\s*ollama/i)).toBeInTheDocument();

    // 2. Navigate to Estante, open Raio-X, click Analisar agora
    await user.click(screen.getByRole("button", { name: /estante/i }));
    await waitFor(() => {
      expect(screen.getAllByText("Tokio Async Book").length).toBeGreaterThan(0);
    });

    await user.click(screen.getByRole("button", { name: /raio-x/i }));
    await user.click(screen.getByRole("button", { name: /analisar agora/i }));

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith(
        "analyze_with_ai",
        expect.objectContaining({
          mode: "verdict",
          autoSaveVerdict: true,
        })
      );
    });

    // Close drawer and click Exportar Markdown + Abrir pasta
    await user.keyboard("{Escape}");
    await user.click(
      screen.getByRole("button", { name: /exportar markdown/i })
    );
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("export_shelf_markdown", {
        collection: null,
      });
    });

    await user.click(
      await screen.findByRole("button", { name: /abrir pasta/i })
    );
    expect(invokeMock).toHaveBeenCalledWith("open_export_folder", {
      path: "C:\\Users\\Filipe\\Documents\\Crivo-Notas",
    });
  });
});
