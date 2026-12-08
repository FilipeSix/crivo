import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { RadarView } from "../components/RadarView";
import { Sidebar } from "../components/Sidebar";
import { VigiasView } from "../components/VigiasView";
import { canonicalizeUrl } from "../lib/batchUrls";
import * as tauriApi from "../lib/tauri";
import type {
  MaterialCard,
  RadarWatch,
  SearchRequest,
  SearchResponse,
  WatchFinding,
} from "../types/crivo";

vi.mock("../lib/tauri", () => ({
  searchMaterials: vi.fn(),
  inspectUrl: vi.fn(),
  inspectBatch: vi.fn(),
  listShelf: vi.fn().mockResolvedValue([]),
  listCollections: vi.fn().mockResolvedValue([]),
  saveToShelf: vi.fn().mockResolvedValue({}),
  saveBatchToShelf: vi.fn().mockResolvedValue([]),
  updateShelfItem: vi.fn(),
  deleteShelfItem: vi.fn(),
  buildAiPrompt: vi.fn(),
  saveAiVerdict: vi.fn(),
  onTelemetry: vi.fn().mockResolvedValue(() => {}),
  copyToClipboard: vi.fn(),
  openExternalUrl: vi.fn(),
  listWatches: vi.fn().mockResolvedValue([]),
  createWatch: vi.fn(),
  updateWatch: vi.fn(),
  deleteWatch: vi.fn().mockResolvedValue(undefined),
  listWatchFindings: vi.fn().mockResolvedValue([]),
  updateFindingStatus: vi.fn(),
  markAllFindingsSeen: vi.fn().mockResolvedValue(0),
  runWatch: vi.fn(),
  runDueWatches: vi.fn().mockResolvedValue([]),
}));

function makeCard(id: string, url: string, title: string, score: number): MaterialCard {
  return {
    id,
    url,
    title,
    format: "guide",
    language: "EN",
    sourceLabel: "Docs",
    authorOrChannel: "Official",
    publishedYear: 2026,
    estimatedLabel: "15 min",
    isFree: true,
    score,
    breakdown: {
      coverage: 88,
      density: 84,
      trust: 88,
      studyFit: 80,
      querylessMode: false,
    },
    delivers: ["Fundamentos completos"],
    warnings: [],
    whyPassed: ["Documentação oficial"],
    excerpts: [],
    extractedTextPreview: "Conteúdo técnico completo.",
  };
}

function makeWatch(overrides: Partial<RadarWatch> = {}): RadarWatch {
  return {
    id: "w-1",
    label: "rust async",
    query: "rust async",
    mustHave: null,
    formats: [],
    language: "both",
    level: "any",
    minScore: 75,
    intervalHours: 24,
    autoSaveCollection: null,
    enabled: true,
    lastCheckedAt: "2026-12-08T10:00:00Z",
    lastError: null,
    createdAt: "2026-12-07T10:00:00Z",
    updatedAt: "2026-12-08T10:00:00Z",
    newFindingsCount: 2,
    totalSeenCount: 5,
    ...overrides,
  };
}

describe("Sidebar Vigias tab & RadarView Vigiar tema", () => {
  it("renders Vigias as 3rd Sidebar tab with unread badge and selects it on click", async () => {
    const user = userEvent.setup();
    const onSelectView = vi.fn();

    render(
      <Sidebar
        activeView="radar"
        onSelectView={onSelectView}
        shelfCount={3}
        scanning={false}
        watchUnreadCount={4}
        watchScanning={false}
      />
    );

    const vigiasBtn = screen.getByRole("button", { name: /vigias/i });
    expect(vigiasBtn).toBeInTheDocument();
    expect(vigiasBtn).toHaveTextContent("4");
    expect(vigiasBtn).toHaveTextContent("3");

    await user.click(vigiasBtn);
    expect(onSelectView).toHaveBeenCalledWith("vigias");
  });

  it("shows Vigiar tema on normal Radar search, passes all approved+discarded URLs as seedUrls, and hides on direct URL or batch", async () => {
    const user = userEvent.setup();
    const onCreateWatchFromSearch = vi.fn();
    const c1 = makeCard("1", "https://tokio.rs/tutorial", "Tokio Tutorial", 90);
    const req: SearchRequest = {
      query: "rust async",
      mustHave: "channels",
      formats: ["guide"],
      language: "both",
      level: "intermediate",
    };
    const response: SearchResponse = {
      query: "rust async",
      expandedQueries: ["rust async"],
      approved: [c1],
      discarded: [
        {
          url: "https://spam.example.com/bad",
          title: "Bad Clickbait",
          format: "guide",
          sourceLabel: "web",
          score: 25,
          reason: "Clickbait",
        },
      ],
      warnings: [],
      elapsedMs: 1200,
    };

    const { rerender } = render(
      <RadarView
        loading={false}
        events={[]}
        response={response}
        error={null}
        savedUrls={new Set()}
        lastSearchRequest={req}
        existingWatches={[]}
        onSearch={vi.fn()}
        onInspectUrl={vi.fn()}
        onCreateWatchFromSearch={onCreateWatchFromSearch}
        onOpenCard={vi.fn()}
        onSaveCard={vi.fn()}
        onCompareWithAi={vi.fn()}
        onOpenExternal={vi.fn()}
      />
    );

    const watchBtn = screen.getByRole("button", { name: /vigiar tema/i });
    await user.click(watchBtn);
    expect(onCreateWatchFromSearch).toHaveBeenCalledWith(req, [
      "https://tokio.rs/tutorial",
      "https://spam.example.com/bad",
    ]);

    // When an existing watch has DIFFERENT formats -> Vigiar tema stays enabled
    rerender(
      <RadarView
        loading={false}
        events={[]}
        response={response}
        error={null}
        savedUrls={new Set()}
        lastSearchRequest={req}
        existingWatches={[
          makeWatch({
            query: "rust async",
            mustHave: "channels",
            formats: ["video"],
            language: "both",
            level: "intermediate",
          }),
        ]}
        onSearch={vi.fn()}
        onInspectUrl={vi.fn()}
        onCreateWatchFromSearch={onCreateWatchFromSearch}
        onOpenCard={vi.fn()}
        onSaveCard={vi.fn()}
        onCompareWithAi={vi.fn()}
        onOpenExternal={vi.fn()}
      />
    );
    expect(screen.getByRole("button", { name: /vigiar tema/i })).toBeEnabled();

    // When a matching watch already exists (including formats) -> shows disabled "Vigiado"
    rerender(
      <RadarView
        loading={false}
        events={[]}
        response={response}
        error={null}
        savedUrls={new Set()}
        lastSearchRequest={req}
        existingWatches={[
          makeWatch({
            query: "rust async",
            mustHave: "channels",
            formats: ["guide"],
            language: "both",
            level: "intermediate",
          }),
        ]}
        onSearch={vi.fn()}
        onInspectUrl={vi.fn()}
        onCreateWatchFromSearch={onCreateWatchFromSearch}
        onOpenCard={vi.fn()}
        onSaveCard={vi.fn()}
        onCompareWithAi={vi.fn()}
        onOpenExternal={vi.fn()}
      />
    );
    expect(screen.getByRole("button", { name: /vigiado/i })).toBeDisabled();

    // Hidden on direct URL inspection
    rerender(
      <RadarView
        loading={false}
        events={[]}
        response={{ ...response, query: "https://tokio.rs/tutorial" }}
        error={null}
        savedUrls={new Set()}
        lastSearchRequest={req}
        existingWatches={[]}
        onSearch={vi.fn()}
        onInspectUrl={vi.fn()}
        onCreateWatchFromSearch={onCreateWatchFromSearch}
        onOpenCard={vi.fn()}
        onSaveCard={vi.fn()}
        onCompareWithAi={vi.fn()}
        onOpenExternal={vi.fn()}
      />
    );
    expect(
      screen.queryByRole("button", { name: /vigiar tema/i })
    ).not.toBeInTheDocument();

    // Hidden on batch results
    rerender(
      <RadarView
        loading={false}
        events={[]}
        response={response}
        error={null}
        savedUrls={new Set()}
        lastSearchRequest={req}
        existingWatches={[]}
        batchMeta={{
          totalExtracted: 2,
          inspectedCount: 2,
          skippedDuplicates: 0,
          skippedAlreadySaved: 0,
          truncatedCount: 0,
          minScore: 60,
          autoSavedCount: 0,
          autoSaveCollection: null,
          suggestedCollection: "Gerais",
        }}
        onSearch={vi.fn()}
        onInspectUrl={vi.fn()}
        onCreateWatchFromSearch={onCreateWatchFromSearch}
        onOpenCard={vi.fn()}
        onSaveCard={vi.fn()}
        onCompareWithAi={vi.fn()}
        onOpenExternal={vi.fn()}
      />
    );
    expect(
      screen.queryByRole("button", { name: /vigiar tema/i })
    ).not.toBeInTheDocument();
  });
});

function makeFinding(
  id: string,
  watchId: string,
  watchLabel: string,
  card: MaterialCard,
  autoSavedCollection: string | null = null
): WatchFinding {
  return {
    id,
    watchId,
    watchLabel,
    url: card.url,
    status: "new",
    foundAt: "2026-12-08T10:30:00Z",
    card,
    autoSavedCollection,
  };
}

describe("VigiasView watch manager & Master-Detail inbox", () => {
  it("renders empty state and creates a new watch via + Novo vigia form", async () => {
    const user = userEvent.setup();
    const onCreateWatch = vi.fn().mockResolvedValue(undefined);

    render(
      <VigiasView
        watches={[]}
        findings={[]}
        collections={["Rust", "IA"]}
        savedUrls={new Set()}
        scanning={false}
        runningWatchId={null}
        onCreateWatch={onCreateWatch}
        onUpdateWatch={vi.fn()}
        onDeleteWatch={vi.fn()}
        onRunWatch={vi.fn()}
        onRunAllWatches={vi.fn()}
        onSaveFindingToShelf={vi.fn()}
        onDismissFinding={vi.fn()}
        onMarkAllSeen={vi.fn()}
        onOpenFindingDetail={vi.fn()}
        onOpenExternal={vi.fn()}
      />
    );

    expect(screen.getByText(/nenhum vigia ativo ainda/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /novo vigia/i }));
    await user.type(
      screen.getByPlaceholderText(/ex: rust async tokio/i),
      "llm agents"
    );
    await user.click(screen.getByRole("button", { name: "85" }));
    await user.click(screen.getByRole("button", { name: /semanal/i }));
    await user.click(screen.getByRole("button", { name: /criar vigia/i }));

    expect(onCreateWatch).toHaveBeenCalledWith({
      label: null,
      query: "llm agents",
      mustHave: null,
      formats: [],
      language: "both",
      level: "any",
      minScore: 85,
      intervalHours: 168,
      autoSaveCollection: null,
      seedUrls: [],
      markCheckedNow: false,
    });
  });

  it("filters findings by watch, edits watch settings, saves to shelf, dismisses, and marks all seen", async () => {
    const user = userEvent.setup();
    const onUpdateWatch = vi.fn().mockResolvedValue(undefined);
    const onSaveFindingToShelf = vi.fn().mockResolvedValue(undefined);
    const onDismissFinding = vi.fn().mockResolvedValue(undefined);
    const onMarkAllSeen = vi.fn().mockResolvedValue(undefined);

    const w1 = makeWatch({
      id: "w-1",
      label: "Rust Async",
      query: "rust async",
      newFindingsCount: 1,
    });
    const w2 = makeWatch({
      id: "w-2",
      label: "LLM Agents",
      query: "llm agents",
      newFindingsCount: 1,
    });
    const c1 = makeCard("c1", "https://tokio.rs/new", "Tokio Deep Dive", 91);
    const c2 = makeCard("c2", "https://agents.dev/guide", "Agent Patterns", 87);
    const f1 = makeFinding("f-1", "w-1", "Rust Async", c1, null);
    const f2 = makeFinding("f-2", "w-2", "LLM Agents", c2, "IA");

    render(
      <VigiasView
        watches={[w1, w2]}
        findings={[f1, f2]}
        collections={["Rust", "IA"]}
        savedUrls={new Set([canonicalizeUrl(c2.url)])}
        scanning={false}
        runningWatchId={null}
        onCreateWatch={vi.fn()}
        onUpdateWatch={onUpdateWatch}
        onDeleteWatch={vi.fn()}
        onRunWatch={vi.fn()}
        onRunAllWatches={vi.fn()}
        onSaveFindingToShelf={onSaveFindingToShelf}
        onDismissFinding={onDismissFinding}
        onMarkAllSeen={onMarkAllSeen}
        onOpenFindingDetail={vi.fn()}
        onOpenExternal={vi.fn()}
      />
    );

    const listbox = screen.getByRole("listbox", { name: /novidades dos vigias/i });
    expect(within(listbox).getByText("Tokio Deep Dive")).toBeInTheDocument();
    expect(within(listbox).getByText("Agent Patterns")).toBeInTheDocument();

    // Filter by w1 ("Rust Async")
    await user.click(screen.getByRole("button", { name: /rust async/i }));
    expect(within(listbox).getByText("Tokio Deep Dive")).toBeInTheDocument();
    expect(within(listbox).queryByText("Agent Patterns")).not.toBeInTheDocument();

    // Edit w1 settings (minScore -> 85)
    await user.click(screen.getByRole("button", { name: /^editar$/i }));
    const editForm = screen.getByRole("form", { name: /editar vigia/i });
    await user.click(within(editForm).getByRole("button", { name: "85" }));
    await user.click(within(editForm).getByRole("button", { name: /salvar alterações/i }));
    expect(onUpdateWatch).toHaveBeenCalledWith(
      "w-1",
      expect.objectContaining({ minScore: 85 })
    );

    // Save f1 to Estante from detail pane
    await user.click(
      screen.getByRole("button", { name: /salvar na estante/i })
    );
    expect(onSaveFindingToShelf).toHaveBeenCalledWith(f1, "Gerais");

    // Dismiss f1
    await user.click(screen.getByRole("button", { name: /^dispensar$/i }));
    expect(onDismissFinding).toHaveBeenCalledWith("f-1");

    // Mark all seen for active watch w-1
    await user.click(
      screen.getByRole("button", { name: /marcar todos como vistos/i })
    );
    expect(onMarkAllSeen).toHaveBeenCalledWith("w-1");
  });

  it("does not hijack Enter on focused buttons or modified Ctrl+S shortcuts in VigiasView", async () => {
    const user = userEvent.setup();
    const onOpenFindingDetail = vi.fn();
    const onSaveFindingToShelf = vi.fn();
    const onRunAllWatches = vi.fn();

    const w1 = makeWatch({ id: "w-1", label: "Rust Async", lastError: "Timeout de rede" });
    const c1 = makeCard("c1", "https://tokio.rs/new", "Tokio Deep Dive", 91);
    const f1 = makeFinding("f-1", "w-1", "Rust Async", c1, null);

    render(
      <VigiasView
        watches={[w1]}
        findings={[f1]}
        collections={["Rust"]}
        savedUrls={new Set()}
        scanning={false}
        runningWatchId={null}
        onCreateWatch={vi.fn()}
        onUpdateWatch={vi.fn()}
        onDeleteWatch={vi.fn()}
        onRunWatch={vi.fn()}
        onRunAllWatches={onRunAllWatches}
        onSaveFindingToShelf={onSaveFindingToShelf}
        onDismissFinding={vi.fn()}
        onMarkAllSeen={vi.fn()}
        onOpenFindingDetail={onOpenFindingDetail}
        onOpenExternal={vi.fn()}
      />
    );

    // Watch chip exposes lastError tooltip even in "Todos" view
    expect(
      screen.getByRole("button", { name: /rust async/i })
    ).toHaveAttribute("title", "Timeout de rede");

    // Pressing Enter while focused on a button must activate the button, NOT open DetailDrawer
    const runAllBtn = screen.getByRole("button", { name: /verificar todos/i });
    runAllBtn.focus();
    await user.keyboard("{Enter}");
    expect(onRunAllWatches).toHaveBeenCalledTimes(1);
    expect(onOpenFindingDetail).not.toHaveBeenCalled();

    // Pressing Ctrl+S must NOT trigger single-key `s` save shortcut
    runAllBtn.blur();
    await user.keyboard("{Control>}s{/Control}");
    expect(onSaveFindingToShelf).not.toHaveBeenCalled();
  });
});

describe("App Radares Vigias integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(tauriApi.listShelf).mockResolvedValue([]);
    vi.mocked(tauriApi.listCollections).mockResolvedValue([]);
    vi.mocked(tauriApi.listWatches).mockResolvedValue([]);
    vi.mocked(tauriApi.listWatchFindings).mockResolvedValue([]);
    vi.mocked(tauriApi.onTelemetry).mockResolvedValue(() => {});
  });

  it("switches to Vigias with shortcut 3 (ignored while typing), skips auto startup sweep in test mode, and creates+runs a new watch", async () => {
    const user = userEvent.setup();
    const createdWatch = makeWatch({
      id: "w-new",
      label: "rust async",
      query: "rust async",
      newFindingsCount: 1,
    });
    const findingCard = makeCard("c9", "https://tokio.rs/new-2026", "Tokio 2026", 90);
    const finding = makeFinding("f-9", "w-new", "rust async", findingCard);

    vi.mocked(tauriApi.createWatch).mockResolvedValueOnce(createdWatch);
    vi.mocked(tauriApi.runWatch).mockResolvedValueOnce({
      watchId: "w-new",
      watchLabel: "rust async",
      checkedAt: "2026-12-08T11:50:00Z",
      newFindingsCount: 1,
      autoSavedCount: 0,
      totalApprovedInSearch: 2,
      error: null,
    });
    vi.mocked(tauriApi.updateFindingStatus).mockResolvedValueOnce({
      ...finding,
      status: "saved",
    });

    render(<App />);

    // Typing "3" inside search input must NOT switch away from Radar
    const mainInput = screen.getByPlaceholderText(/o que você quer aprender/i);
    await user.type(mainInput, "3");
    expect(screen.queryByText(/radares vigias/i)).not.toBeInTheDocument();
    mainInput.blur();

    // Pressing "3" outside inputs switches to ~/vigias
    await user.keyboard("3");
    expect(await screen.findByText(/radares vigias/i)).toBeInTheDocument();
    expect(tauriApi.runDueWatches).not.toHaveBeenCalled();

    // Create a watch via + Novo vigia -> immediately runs runWatch(created.id)
    vi.mocked(tauriApi.listWatches).mockResolvedValue([createdWatch]);
    vi.mocked(tauriApi.listWatchFindings).mockResolvedValue([finding]);

    await user.click(screen.getByRole("button", { name: /novo vigia/i }));
    await user.type(
      screen.getByPlaceholderText(/ex: rust async tokio/i),
      "rust async"
    );
    await user.click(screen.getByRole("button", { name: /criar vigia/i }));

    await waitFor(() => {
      expect(tauriApi.createWatch).toHaveBeenCalledTimes(1);
      expect(tauriApi.runWatch).toHaveBeenCalledWith("w-new");
    });

    // Finding appears in Master-Detail; saving it calls saveToShelf + updateFindingStatus("saved")
    expect(
      await screen.findByRole("heading", { name: "Tokio 2026" })
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: /salvar na estante/i })
    );

    await waitFor(() => {
      expect(tauriApi.saveToShelf).toHaveBeenCalledWith(findingCard, "Gerais");
      expect(tauriApi.updateFindingStatus).toHaveBeenCalledWith("f-9", "saved");
    });
  });

  it("surfaces offline failures on Verificar todos and keeps lastSearchRequest synced when a follow-up search fails", async () => {
    const user = userEvent.setup();
    const w1 = makeWatch({ id: "w-1", label: "Go Concurrency", query: "go concurrency" });
    const c1 = makeCard("c1", "https://tokio.rs/tutorial", "Tokio Guide", 90);

    vi.mocked(tauriApi.listWatches).mockResolvedValue([w1]);
    vi.mocked(tauriApi.runDueWatches).mockResolvedValueOnce([
      {
        watchId: "w-1",
        watchLabel: "Rust Async",
        checkedAt: null,
        newFindingsCount: 0,
        autoSavedCount: 0,
        totalApprovedInSearch: 0,
        error: "Fontes indisponíveis",
      },
    ]);
    vi.mocked(tauriApi.searchMaterials)
      .mockResolvedValueOnce({
        query: "rust async",
        expandedQueries: ["rust async"],
        approved: [c1],
        discarded: [],
        warnings: [],
        elapsedMs: 400,
      })
      .mockRejectedValueOnce(new Error("Sem conexão"));
    vi.mocked(tauriApi.createWatch).mockResolvedValueOnce(
      makeWatch({ id: "w-2", label: "rust async", query: "rust async" })
    );

    render(<App />);

    // 1. Search A succeeds ("rust async"), Search B fails ("python") -> Vigiar tema must still watch "rust async"
    const mainInput = screen.getByPlaceholderText(/o que você quer aprender/i);
    await user.type(mainInput, "rust async{enter}");
    expect(
      await screen.findByRole("button", { name: /vigiar tema/i })
    ).toBeInTheDocument();

    await user.clear(mainInput);
    await user.type(mainInput, "python{enter}");
    expect(await screen.findByText(/sem conexão/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /vigiar tema/i }));
    await waitFor(() => {
      expect(tauriApi.createWatch).toHaveBeenCalledWith(
        expect.objectContaining({ query: "rust async" })
      );
    });

    // 2. Switch to Vigias and click Verificar todos while offline -> must NOT show false success toast
    await user.click(screen.getByRole("button", { name: /vigias/i }));
    await user.click(
      await screen.findByRole("button", { name: /verificar todos/i })
    );

    expect(
      await screen.findByText(/falhou|falharam/i)
    ).toBeInTheDocument();
  });
});
