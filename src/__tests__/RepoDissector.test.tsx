import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { OficinaView } from "../components/OficinaView";
import { Sidebar } from "../components/Sidebar";
import type { RepoDissection } from "../types/crivo";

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

function makeDissection(overrides: Partial<RepoDissection> = {}): RepoDissection {
  return {
    name: "demo-engine",
    sourceKind: "local",
    sourceLabel: "D:\\Projetos\\demo-engine",
    description: "Motor de busca determinístico em Rust",
    stack: ["Rust", "Tokio"],
    totalSourceFiles: 12,
    analyzedFiles: 12,
    testFilesCount: 3,
    totalLoc: 1450,
    isPartialAnalysis: false,
    modules: [
      { path: "src", fileCount: 9, loc: 1200, primaryLanguage: "Rust" },
      { path: "crates/extra", fileCount: 3, loc: null, primaryLanguage: "Rust" },
    ],
    readingOrder: [
      {
        order: 1,
        phase: "entry",
        phaseLabel: "Entrada",
        path: "src/main.rs",
        language: "Rust",
        loc: 85,
        inDegree: 0,
        outDegree: 2,
        importanceScore: 91,
        keySymbols: ["fn main", "fn boot"],
        imports: ["src/engine.rs"],
        importedBy: [],
        whyRead: "Ponto de entrada Rust · conecta 2 módulos internos",
        previewLines: "fn main() {\n    engine::run();\n}",
        sourceUrl: null,
      },
      {
        order: 2,
        phase: "core",
        phaseLabel: "Núcleo",
        path: "src/engine.rs",
        language: "Rust",
        loc: 210,
        inDegree: 4,
        outDegree: 1,
        importanceScore: 94,
        keySymbols: ["fn run", "struct Pipeline"],
        imports: [],
        importedBy: ["src/main.rs"],
        whyRead: "Núcleo compartilhado (Rust) · importado por 4 arquivos",
        previewLines: "pub struct Pipeline;\npub fn run() {}",
        sourceUrl: null,
      },
    ],
    warnings: [],
    elapsedMs: 42,
    ...overrides,
  };
}

describe("Sidebar Oficina nav item", () => {
  it("renders 5th Oficina tab with keycap 5, rail at 160px, and selects oficina on click", async () => {
    const user = userEvent.setup();
    const onSelectView = vi.fn();

    const { container } = render(
      <Sidebar
        activeView="oficina"
        onSelectView={onSelectView}
        shelfCount={0}
        scanning={false}
      />
    );

    const btn = screen.getByRole("button", { name: /oficina/i });
    expect(btn).toBeInTheDocument();
    expect(btn).toHaveTextContent("5");
    const rail = container.querySelector(".selection-rail-indicator");
    expect(rail).toHaveStyle({ transform: "translateY(160px)" });

    await user.click(btn);
    expect(onSelectView).toHaveBeenCalledWith("oficina");
  });
});

describe("OficinaView — Dissecador de Repositórios", () => {
  it("submits target, renders modules (no misleading 0 LOC), navigates j/k, jumps on dependency chip, and triggers reveal/copy/AI actions", async () => {
    const user = userEvent.setup();
    const localResult = makeDissection({ isPartialAnalysis: true, totalSourceFiles: 64, analyzedFiles: 40 });
    const onDissect = vi.fn().mockResolvedValue(localResult);
    const onRevealFile = vi.fn().mockResolvedValue(undefined);
    const onOpenExternal = vi.fn();
    const onCopyText = vi.fn().mockResolvedValue(undefined);
    const onCopyRepoAiPrompt = vi.fn().mockResolvedValue({
      prompt: "Mapa pronto",
      charCount: 11,
      itemCount: 2,
      truncated: false,
    });
    const onExplainRepoWithAi = vi.fn().mockResolvedValue({
      content: "Arquitetura em camadas: main inicializa engine.",
      mode: "summary",
      provider: "ollama",
      model: "llama3.2",
      elapsedMs: 220,
      savedToShelf: false,
    });

    render(
      <OficinaView
        aiConfigured={true}
        onDissectRepository={onDissect}
        onRevealRepoFile={onRevealFile}
        onOpenExternal={onOpenExternal}
        onCopyText={onCopyText}
        onCopyRepoAiPrompt={onCopyRepoAiPrompt}
        onExplainRepoWithAi={onExplainRepoWithAi}
      />
    );

    const input = screen.getByPlaceholderText(/caminho de uma pasta local/i);
    await user.type(input, "D:\\Projetos\\demo-engine");
    await user.click(screen.getByRole("button", { name: /^dissecar$/i }));

    await waitFor(() => {
      expect(onDissect).toHaveBeenCalledWith("D:\\Projetos\\demo-engine");
    });

    expect(await screen.findByText("demo-engine")).toBeInTheDocument();
    expect(screen.getByText(/amostra de 40\/64/i)).toBeInTheDocument();
    // Module with loc: null must not show "0 linhas"
    expect(screen.queryByText(/\b0 linhas/i)).not.toBeInTheDocument();

    // Initially step #1 (src/main.rs) selected; click dependency chip src/engine.rs to jump
    await user.click(screen.getByRole("button", { name: /src\/engine\.rs/i }));
    expect(screen.getByText(/pub struct Pipeline/i)).toBeInTheDocument();

    // Navigate back up with k
    fireEvent.keyDown(window, { key: "k" });
    expect(screen.getByText(/engine::run\(\)/i)).toBeInTheDocument();

    // Local actions: Mostrar na pasta & Copiar caminho
    await user.click(screen.getByRole("button", { name: /mostrar na pasta/i }));
    expect(onRevealFile).toHaveBeenCalledWith("src/main.rs");

    await user.click(screen.getByRole("button", { name: /copiar caminho/i }));
    expect(onCopyText).toHaveBeenCalledWith("src/main.rs");

    // Optional AI actions
    await user.click(screen.getByRole("button", { name: /copiar mapa p\/ ia/i }));
    expect(onCopyRepoAiPrompt).toHaveBeenCalledWith(localResult);

    await user.click(
      screen.getByRole("button", { name: /explicar arquitetura com ia/i })
    );
    expect(
      await screen.findByText(/arquitetura em camadas/i)
    ).toBeInTheDocument();
  });

  it("shows Abrir no GitHub for remote repos and cancels stale in-flight dissection", async () => {
    const user = userEvent.setup();
    let resolveFirst!: (d: RepoDissection) => void;
    const onDissect = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<RepoDissection>((res) => {
            resolveFirst = res;
          })
      )
      .mockResolvedValueOnce(
        makeDissection({
          name: "ripgrep",
          sourceKind: "github",
          sourceLabel: "github.com/BurntSushi/ripgrep (master)",
          readingOrder: [
            {
              ...makeDissection().readingOrder[0],
              path: "crates/core/main.rs",
              sourceUrl: "https://github.com/BurntSushi/ripgrep/blob/master/crates/core/main.rs",
            },
          ],
        })
      );
    const onOpenExternal = vi.fn();

    render(
      <OficinaView
        aiConfigured={false}
        onDissectRepository={onDissect}
        onRevealRepoFile={vi.fn()}
        onOpenExternal={onOpenExternal}
        onCopyText={vi.fn()}
        onCopyRepoAiPrompt={vi.fn()}
        onExplainRepoWithAi={vi.fn()}
      />
    );

    const input = screen.getByPlaceholderText(/caminho de uma pasta local/i);
    await user.type(input, "D:\\slow-repo");
    await user.click(screen.getByRole("button", { name: /^dissecar$/i }));

    // Trigger second quick-example dissection while first is in-flight
    await user.click(
      screen.getByRole("button", { name: /BurntSushi\/ripgrep/i })
    );
    expect(await screen.findByText("ripgrep")).toBeInTheDocument();

    // Resolve first slow request — must NOT overwrite ripgrep
    resolveFirst(makeDissection({ name: "stale-repo" }));
    await waitFor(() => {
      expect(screen.getByText("ripgrep")).toBeInTheDocument();
      expect(screen.queryByText("stale-repo")).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /abrir no github/i }));
    expect(onOpenExternal).toHaveBeenCalledWith(
      "https://github.com/BurntSushi/ripgrep/blob/master/crates/core/main.rs"
    );
  });
});

describe("App Oficina Repo Dissector integration", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    const sample = makeDissection();
    invokeMock.mockImplementation((cmd: string) => {
      switch (cmd) {
        case "get_app_settings":
          return Promise.resolve({
            aiProvider: "none",
            aiBaseUrl: "",
            aiModel: "",
            hasApiKey: false,
            apiKeyMask: null,
            exportDir: "C:\\Crivo-Notas",
            exportStyle: "obsidian",
          });
        case "dissect_repository":
          return Promise.resolve(sample);
        case "reveal_repo_file":
          return Promise.resolve(undefined);
        case "build_repo_ai_prompt":
          return Promise.resolve({
            prompt: "Mapa estrutural",
            charCount: 15,
            itemCount: 2,
            truncated: false,
          });
        default:
          return Promise.resolve([]);
      }
    });
  });

  it("opens Oficina via shortcut 5 (ignored while typing), dissects local folder, reveals file, and copies AI map", async () => {
    const user = userEvent.setup();
    render(<App />);

    // Typing '5' inside Radar search bar must NOT switch to Oficina
    const searchInput = screen.getByPlaceholderText(/o que você quer aprender/i);
    await user.click(searchInput);
    await user.type(searchInput, "5");
    expect(screen.queryByText(/oficina local/i)).not.toBeInTheDocument();

    searchInput.blur();
    fireEvent.keyDown(window, { key: "5" });
    expect(await screen.findByText(/oficina local/i)).toBeInTheDocument();

    const targetInput = screen.getByPlaceholderText(/caminho de uma pasta local/i);
    await user.type(targetInput, "D:\\Projetos\\demo-engine");
    await user.click(screen.getByRole("button", { name: /^dissecar$/i }));

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("dissect_repository", {
        target: "D:\\Projetos\\demo-engine",
      });
    });

    expect(await screen.findByText("demo-engine")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /mostrar na pasta/i }));
    expect(invokeMock).toHaveBeenCalledWith("reveal_repo_file", {
      relativePath: "src/main.rs",
    });

    await user.click(screen.getByRole("button", { name: /copiar mapa p\/ ia/i }));
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith(
        "build_repo_ai_prompt",
        expect.anything()
      );
    });
  });
});
