import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../App";
import { RadarView } from "../components/RadarView";
import { SearchBar } from "../components/SearchBar";
import {
  canonicalizeUrl,
  extractBatchUrls,
  MAX_BATCH_FILE_BYTES,
  summarizeBatchInput,
} from "../lib/batchUrls";
import * as tauriApi from "../lib/tauri";
import type {
  BatchSummaryMeta,
  MaterialCard,
  SearchResponse,
} from "../types/crivo";

vi.mock("../lib/tauri", () => ({
  searchMaterials: vi.fn(),
  inspectUrl: vi.fn(),
  inspectBatch: vi.fn(),
  listShelf: vi.fn().mockResolvedValue([]),
  listCollections: vi.fn().mockResolvedValue([]),
  saveToShelf: vi.fn(),
  saveBatchToShelf: vi.fn().mockResolvedValue([]),
  updateShelfItem: vi.fn(),
  deleteShelfItem: vi.fn(),
  buildAiPrompt: vi.fn(),
  saveAiVerdict: vi.fn(),
  onTelemetry: vi.fn().mockResolvedValue(() => {}),
  copyToClipboard: vi.fn(),
  openExternalUrl: vi.fn(),
}));

describe("Batch URL extraction & SearchBar Lote panel", () => {
  it("extracts Markdown, HTML bookmarks, and bare URLs while preserving balanced parens and ignoring non-HTTP schemes", () => {
    const raw = `
      Leia [Rust](https://en.wikipedia.org/wiki/Rust_(programming_language)).
      <DT><A HREF="https://doc.rust-lang.org/book/">The Book</A>
      <A HREF="javascript:void(0)">Ignore JS</A>
      <A HREF="chrome://bookmarks">Ignore Chrome</A>
      <A HREF="https://doc.rust-lang.org/book/#ch1">Dup Book</A>
      Veja https://youtu.be/dQw4w9WgXcQ, e (https://arxiv.org/abs/2301.00001)!
      <A HREF="https://www.youtube.com/watch?v=abc&amp;t=45">HTML amp</A>
    `;
    const out = extractBatchUrls(raw);
    expect(out.uniqueUrls).toEqual([
      "https://en.wikipedia.org/wiki/Rust_(programming_language)",
      "https://doc.rust-lang.org/book/",
      "https://youtu.be/dQw4w9WgXcQ",
      "https://arxiv.org/abs/2301.00001",
      "https://www.youtube.com/watch?v=abc&t=45",
    ]);
    expect(out.duplicateCount).toBe(1);
  });

  it("handles CSV columns, Markdown [url](url) links, and javascript: bookmarklets cleanly", () => {
    const raw = `
      Title,https://doc.rust-lang.org/book/,rust
      https://a.example.com/guide,https://b.example.com/notes
      [https://tokio.rs/tokio/tutorial](https://tokio.rs/tokio/tutorial)
      <DT><A HREF="javascript:window.open('https://web.archive.org/save/')">Archive</A>
      <DT><A HREF="place:sort=8&maxResults=10">Most Visited</A>
      https://example.org/search?tags=rust,async
    `;
    const out = extractBatchUrls(raw);
    expect(out.uniqueUrls).toEqual([
      "https://doc.rust-lang.org/book/",
      "https://a.example.com/guide",
      "https://b.example.com/notes",
      "https://tokio.rs/tokio/tutorial",
      "https://example.org/search?tags=rust,async",
    ]);
    expect(out.duplicateCount).toBe(0);
  });

  it("applies skipAlreadySaved before the 30-URL cap for wave triage", () => {
    const raw = Array.from(
      { length: 40 },
      (_, idx) => `https://example.com/article-${idx + 1}`
    ).join("\n");
    const saved = new Set(
      Array.from({ length: 15 }, (_, idx) =>
        canonicalizeUrl(`https://example.com/article-${idx + 1}/`)
      )
    );

    const skipped = summarizeBatchInput(raw, saved, true);
    expect(skipped.totalExtracted).toBe(40);
    expect(skipped.alreadySavedCount).toBe(15);
    expect(skipped.willInspectCount).toBe(25);
    expect(skipped.truncatedCount).toBe(0);

    const all = summarizeBatchInput(raw, saved, false);
    expect(all.alreadySavedCount).toBe(15);
    expect(all.willInspectCount).toBe(30);
    expect(all.truncatedCount).toBe(10);
  });

  it("auto-opens Lote panel when 2+ URLs are pasted into the main command bar", async () => {
    const onInspectBatch = vi.fn();
    render(
      <SearchBar
        loading={false}
        savedUrls={new Set([canonicalizeUrl("https://docs.rs/tokio")])}
        collections={["Rust"]}
        onSearch={vi.fn()}
        onInspectUrl={vi.fn()}
        onInspectBatch={onInspectBatch}
      />
    );

    const mainInput = screen.getByPlaceholderText(/o que você quer aprender/i);
    const pasted =
      "Links bons:\nhttps://docs.rs/tokio\nhttps://doc.rust-lang.org/book/\nhttps://youtu.be/xyz123";

    fireEvent.paste(mainInput, {
      clipboardData: { getData: () => pasted },
    });

    const textarea = await screen.findByPlaceholderText(
      /cole vários links/i
    );
    expect(textarea).toHaveValue(pasted);
    expect(screen.getByText(/3 únicos/i)).toBeInTheDocument();
    expect(screen.getByText(/1 já na Estante/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /passar no crivo \(2\)/i })
    ).toBeEnabled();
  });

  it("imports HTML bookmarks file and rejects files larger than 2 MB", async () => {
    const user = userEvent.setup();
    render(
      <SearchBar
        loading={false}
        savedUrls={new Set()}
        onSearch={vi.fn()}
        onInspectUrl={vi.fn()}
        onInspectBatch={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: /lote/i }));
    const fileInput = screen.getByTestId("batch-file-input") as HTMLInputElement;

    const bookmarkHtml =
      '<DL><DT><A HREF="https://rust-unofficial.github.io/too-many-lists/">Lists</A><DT><A HREF="https://tokio.rs/tokio/tutorial">Tokio</A></DL>';
    const goodFile = new File([bookmarkHtml], "bookmarks.html", {
      type: "text/html",
    });
    fireEvent.change(fileInput, { target: { files: [goodFile] } });

    await waitFor(() => {
      expect(screen.getByText(/2 únicos/i)).toBeInTheDocument();
    });

    const oversizedFile = new File(["x"], "huge.html", { type: "text/html" });
    Object.defineProperty(oversizedFile, "size", {
      value: MAX_BATCH_FILE_BYTES + 1,
    });
    fireEvent.change(fileInput, { target: { files: [oversizedFile] } });

    expect(
      await screen.findByText(/arquivo muito grande/i)
    ).toBeInTheDocument();
  });

  it("submits BatchInspectRequest with minScore, skipAlreadySaved, and optional autoSaveCollection", async () => {
    const user = userEvent.setup();
    const onInspectBatch = vi.fn();
    render(
      <SearchBar
        loading={false}
        savedUrls={new Set()}
        collections={["Rust", "IA"]}
        onSearch={vi.fn()}
        onInspectUrl={vi.fn()}
        onInspectBatch={onInspectBatch}
      />
    );

    await user.click(screen.getByRole("button", { name: /lote/i }));
    const textarea = screen.getByPlaceholderText(/cole vários links/i);
    fireEvent.change(textarea, {
      target: {
        value: "https://doc.rust-lang.org/book/\nhttps://tokio.rs/tokio/tutorial",
      },
    });

    await user.click(screen.getByRole("button", { name: "75" }));
    await user.click(
      screen.getByRole("checkbox", { name: /auto-salvar aprovados/i })
    );
    const colInput = screen.getByPlaceholderText(/nome da coleção/i);
    await user.clear(colInput);
    await user.type(colInput, "Rust Async");

    await user.click(
      screen.getByRole("button", { name: /passar no crivo \(2\)/i })
    );

    expect(onInspectBatch).toHaveBeenCalledWith({
      rawInput:
        "https://doc.rust-lang.org/book/\nhttps://tokio.rs/tokio/tutorial",
      mustHave: null,
      language: "both",
      level: "any",
      minScore: 75,
      skipAlreadySaved: true,
      autoSaveCollection: "Rust Async",
    });
  });

  it("does not trigger main search when pressing Enter inside the auto-save collection input", async () => {
    const user = userEvent.setup();
    const onSearch = vi.fn();
    const onInspectUrl = vi.fn();
    const onInspectBatch = vi.fn();

    render(
      <SearchBar
        loading={false}
        savedUrls={new Set()}
        collections={["Rust"]}
        onSearch={onSearch}
        onInspectUrl={onInspectUrl}
        onInspectBatch={onInspectBatch}
      />
    );

    const mainInput = screen.getByPlaceholderText(/o que você quer aprender/i);
    await user.type(mainInput, "python do zero");

    await user.click(screen.getByRole("button", { name: /lote/i }));
    await user.click(
      screen.getByRole("checkbox", { name: /auto-salvar aprovados/i })
    );
    const colInput = screen.getByPlaceholderText(/nome da coleção/i);
    await user.type(colInput, " Estudo{enter}");

    expect(onSearch).not.toHaveBeenCalled();
    expect(onInspectUrl).not.toHaveBeenCalled();
  });
});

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
      coverage: null,
      density: 84,
      trust: 88,
      studyFit: 80,
      querylessMode: true,
    },
    delivers: ["Fundamentos completos"],
    warnings: [],
    whyPassed: ["Documentação oficial"],
    excerpts: [],
    extractedTextPreview: "Conteúdo técnico completo.",
  };
}

describe("RadarView batch summary & bulk-save bar", () => {
  it("renders batch summary banner including auto-save confirmation", () => {
    const c1 = makeCard("1", "https://doc.rust-lang.org/book/", "The Rust Book", 92);
    const response: SearchResponse = {
      query: "Lote (1 links)",
      expandedQueries: [c1.url],
      approved: [c1],
      discarded: [],
      warnings: [],
      elapsedMs: 1400,
    };
    const meta: BatchSummaryMeta = {
      totalExtracted: 3,
      inspectedCount: 1,
      skippedDuplicates: 1,
      skippedAlreadySaved: 2,
      truncatedCount: 0,
      minScore: 60,
      autoSavedCount: 1,
      autoSaveCollection: "Rust",
      suggestedCollection: "Rust",
    };

    render(
      <RadarView
        loading={false}
        events={[]}
        response={response}
        error={null}
        savedUrls={new Set([canonicalizeUrl(c1.url)])}
        batchMeta={meta}
        collections={["Rust", "IA"]}
        onSearch={vi.fn()}
        onInspectUrl={vi.fn()}
        onInspectBatch={vi.fn()}
        onSaveBatch={vi.fn()}
        onOpenCard={vi.fn()}
        onSaveCard={vi.fn()}
        onCompareWithAi={vi.fn()}
        onOpenExternal={vi.fn()}
      />
    );

    expect(screen.getByText(/lote: 1 inspecionado/i)).toBeInTheDocument();
    expect(screen.getByText(/2 já na Estante/i)).toBeInTheDocument();
    expect(
      screen.getByText(/1 aprovado salvo automaticamente em #Rust/i)
    ).toBeInTheDocument();
  });

  it("bulk-save bar sends only unsaved approved cards to onSaveBatch with chosen collection", async () => {
    const user = userEvent.setup();
    const savedCard = makeCard("1", "https://doc.rust-lang.org/book/", "The Rust Book", 92);
    const unsavedCard = makeCard("2", "https://tokio.rs/tokio/tutorial", "Tokio Tutorial", 86);
    const onSaveBatch = vi.fn().mockResolvedValue(undefined);

    const response: SearchResponse = {
      query: "Lote (2 links)",
      expandedQueries: [savedCard.url, unsavedCard.url],
      approved: [savedCard, unsavedCard],
      discarded: [],
      warnings: [],
      elapsedMs: 1800,
    };
    const meta: BatchSummaryMeta = {
      totalExtracted: 2,
      inspectedCount: 2,
      skippedDuplicates: 0,
      skippedAlreadySaved: 0,
      truncatedCount: 0,
      minScore: 60,
      autoSavedCount: 0,
      autoSaveCollection: null,
      suggestedCollection: "Gerais",
    };

    render(
      <RadarView
        loading={false}
        events={[]}
        response={response}
        error={null}
        savedUrls={new Set([canonicalizeUrl(savedCard.url)])}
        batchMeta={meta}
        collections={["Rust", "Backend"]}
        onSearch={vi.fn()}
        onInspectUrl={vi.fn()}
        onInspectBatch={vi.fn()}
        onSaveBatch={onSaveBatch}
        onOpenCard={vi.fn()}
        onSaveCard={vi.fn()}
        onCompareWithAi={vi.fn()}
        onOpenExternal={vi.fn()}
      />
    );

    const colInput = screen.getByLabelText(/coleção para salvamento em massa/i);
    await user.clear(colInput);
    await user.type(colInput, "Backend");

    await user.click(
      screen.getByRole("button", { name: /salvar 1 aprovado/i })
    );

    expect(onSaveBatch).toHaveBeenCalledTimes(1);
    expect(onSaveBatch).toHaveBeenCalledWith([unsavedCard], "Backend");
  });

  it("runs Crivo em Lote end-to-end inside App and bulk-saves approved cards", async () => {
    const user = userEvent.setup();
    const c1 = makeCard("1", "https://doc.rust-lang.org/book/", "The Rust Book", 94);
    const c2 = makeCard("2", "https://tokio.rs/tokio/tutorial", "Tokio Tutorial", 85);

    vi.mocked(tauriApi.inspectBatch).mockResolvedValueOnce({
      response: {
        query: "Lote (2 links)",
        expandedQueries: [c1.url, c2.url],
        approved: [c1, c2],
        discarded: [],
        warnings: [],
        elapsedMs: 1200,
      },
      totalExtracted: 2,
      skippedDuplicates: 0,
      skippedAlreadySaved: 0,
      truncatedCount: 0,
      autoSavedCount: 0,
      autoSaveCollection: null,
    });
    vi.mocked(tauriApi.saveBatchToShelf).mockResolvedValueOnce([]);

    render(<App />);

    const mainInput = screen.getByPlaceholderText(/o que você quer aprender/i);
    fireEvent.paste(mainInput, {
      clipboardData: { getData: () => `${c1.url}\n${c2.url}` },
    });

    await user.click(
      await screen.findByRole("button", { name: /passar no crivo \(2\)/i })
    );

    expect(await screen.findByText(/lote: 2 inspecionados/i)).toBeInTheDocument();
    expect(tauriApi.inspectBatch).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole("button", { name: /salvar 2 aprovados/i })
    );

    await waitFor(() => {
      expect(tauriApi.saveBatchToShelf).toHaveBeenCalledWith([c1, c2], "Gerais");
    });
    expect(
      await screen.findByText(/2 materiais salvos em #Gerais/i)
    ).toBeInTheDocument();
  });
});
