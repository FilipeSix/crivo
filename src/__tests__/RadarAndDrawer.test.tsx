import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DetailDrawer } from "../components/DetailDrawer";
import { RadarView } from "../components/RadarView";
import type { MaterialCard, SearchResponse } from "../types/crivo";

function makeCard(id: string, title: string, score: number): MaterialCard {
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
      density: 85,
      trust: 88,
      studyFit: 84,
      querylessMode: false,
    },
    delivers: ["Cobre no conteúdo real: vector, database"],
    warnings: ["Sem transcrição"],
    whyPassed: ["Bem estruturado (4 seções)"],
    excerpts: [
      {
        concept: "vector",
        text: "Vector databases store embeddings for fast retrieval.",
        timestamp: "02:14",
      },
    ],
    extractedTextPreview: "Vector databases store embeddings for fast retrieval.",
  };
}

describe("RadarView & DetailDrawer", () => {
  it("renders approved cards, expands discarded items, and activates compare bar for 2 selected items", async () => {
    const user = userEvent.setup();
    const response: SearchResponse = {
      query: "vector database",
      expandedQueries: ["vector database"],
      approved: [makeCard("1", "Vector DB Practical", 91), makeCard("2", "HNSW Deep Dive", 84)],
      discarded: [
        {
          url: "https://spam.example/x",
          title: "Clickbait Post",
          format: "guide",
          sourceLabel: "Web",
          score: 22,
          reason: "Conteúdo muito raso ou com sinais de clickbait",
        },
      ],
      warnings: [],
      elapsedMs: 1200,
    };

    const onCompareWithAi = vi.fn();

    render(
      <RadarView
        loading={false}
        events={[]}
        response={response}
        error={null}
        savedUrls={new Set()}
        onSearch={vi.fn()}
        onInspectUrl={vi.fn()}
        onOpenCard={vi.fn()}
        onSaveCard={vi.fn()}
        onCompareWithAi={onCompareWithAi}
        onOpenExternal={vi.fn()}
      />
    );

    const listbox = screen.getByRole("listbox");
    expect(within(listbox).getByText("Vector DB Practical")).toBeInTheDocument();
    expect(within(listbox).getByText("HNSW Deep Dive")).toBeInTheDocument();

    // Expand discarded section
    await user.click(screen.getByRole("button", { name: /descartados pelo filtro \(1\)/i }));
    expect(screen.getByText(/Conteúdo muito raso/i)).toBeInTheDocument();

    // Select 2 items to compare
    const checkboxes = screen.getAllByRole("checkbox", { name: /comparar/i });
    await user.click(checkboxes[0]);
    await user.click(checkboxes[1]);

    const compareBtn = screen.getByRole("button", { name: /comparar com ia \(2\)/i });
    expect(compareBtn).toBeInTheDocument();
    await user.click(compareBtn);
    expect(onCompareWithAi).toHaveBeenCalledTimes(1);
    expect(onCompareWithAi.mock.calls[0][0]).toHaveLength(2);
  });

  it("triggers AI prompt copy and saves pasted verdict in DetailDrawer", async () => {
    const user = userEvent.setup();
    const card = makeCard("1", "Vector DB Practical", 91);
    const onCopyAiPrompt = vi.fn().mockResolvedValue({
      prompt: "Prompt pronto",
      charCount: 13,
      itemCount: 1,
      truncated: false,
    });
    const onSaveVerdict = vi.fn().mockResolvedValue(undefined);

    render(
      <DetailDrawer
        card={card}
        shelfItem={null}
        collections={["Gerais", "IA"]}
        goal="aprender busca vetorial"
        onClose={vi.fn()}
        onOpenExternal={vi.fn()}
        onSaveToShelf={vi.fn()}
        onUpdateShelfItem={vi.fn()}
        onDeleteShelfItem={vi.fn()}
        onCopyAiPrompt={onCopyAiPrompt}
        onSaveVerdict={onSaveVerdict}
      />
    );

    await user.click(screen.getByRole("button", { name: /aprofundar com ia/i }));
    expect(onCopyAiPrompt).toHaveBeenCalledWith("aprender busca vetorial", [card]);

    const verdictBox = screen.getByPlaceholderText(/cole aqui o veredito/i);
    await user.type(verdictBox, "Excelente material, vale muito estudar.");
    await user.click(screen.getByRole("button", { name: /salvar veredito/i }));

    expect(onSaveVerdict).toHaveBeenCalledWith(
      [card],
      "Excelente material, vale muito estudar."
    );
  });

  it("clicking saved Estante button on MaterialCard opens detail instead of overwriting collection", async () => {
    const user = userEvent.setup();
    const card = makeCard("1", "Saved Guide", 90);
    const onOpenCard = vi.fn();
    const onSaveCard = vi.fn();

    render(
      <RadarView
        loading={false}
        events={[]}
        response={{
          query: "guide",
          expandedQueries: ["guide"],
          approved: [card],
          discarded: [],
          warnings: [],
          elapsedMs: 100,
        }}
        error={null}
        savedUrls={new Set([card.url])}
        onSearch={vi.fn()}
        onInspectUrl={vi.fn()}
        onOpenCard={onOpenCard}
        onSaveCard={onSaveCard}
        onCompareWithAi={vi.fn()}
        onOpenExternal={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: /✓ Estante/i }));
    expect(onOpenCard).toHaveBeenCalledWith(card);
    expect(onSaveCard).not.toHaveBeenCalled();
  });

  it("preserves verdict confirmation when unsaved card transitions to saved shelfItem", async () => {
    const user = userEvent.setup();
    const card = makeCard("1", "Vector DB", 91);
    const onSaveVerdict = vi.fn().mockResolvedValue(undefined);

    const { rerender } = render(
      <DetailDrawer
        card={card}
        shelfItem={null}
        collections={["Gerais"]}
        goal="vector"
        onClose={vi.fn()}
        onOpenExternal={vi.fn()}
        onSaveToShelf={vi.fn()}
        onUpdateShelfItem={vi.fn()}
        onDeleteShelfItem={vi.fn()}
        onCopyAiPrompt={vi.fn()}
        onSaveVerdict={onSaveVerdict}
      />
    );

    await user.type(screen.getByPlaceholderText(/cole aqui o veredito/i), "Muito bom!");
    await user.click(screen.getByRole("button", { name: /salvar veredito/i }));
    expect(screen.getByText(/Veredito salvo na Estante/i)).toBeInTheDocument();

    rerender(
      <DetailDrawer
        card={card}
        shelfItem={{
          id: "new-id",
          url: card.url,
          collection: "Gerais",
          status: "toStudy",
          notes: "",
          aiVerdict: "Muito bom!",
          card,
          createdAt: "2026-12-06T00:00:00Z",
          updatedAt: "2026-12-06T00:00:00Z",
        }}
        collections={["Gerais"]}
        goal="vector"
        onClose={vi.fn()}
        onOpenExternal={vi.fn()}
        onSaveToShelf={vi.fn()}
        onUpdateShelfItem={vi.fn()}
        onDeleteShelfItem={vi.fn()}
        onCopyAiPrompt={vi.fn()}
        onSaveVerdict={onSaveVerdict}
      />
    );

    expect(screen.getByText(/Veredito salvo na Estante/i)).toBeInTheDocument();
  });

  it("triggers search when clicking idle hero quick-start chip 'matemática para programação'", async () => {
    const user = userEvent.setup();
    const onSearch = vi.fn();

    render(
      <RadarView
        loading={false}
        events={[]}
        response={null}
        error={null}
        savedUrls={new Set()}
        onSearch={onSearch}
        onInspectUrl={vi.fn()}
        onOpenCard={vi.fn()}
        onSaveCard={vi.fn()}
        onCompareWithAi={vi.fn()}
        onOpenExternal={vi.fn()}
      />
    );

    await user.click(
      screen.getByRole("button", { name: /matemática para programação/i })
    );
    expect(onSearch).toHaveBeenCalledWith({
      query: "matemática para programação",
      mustHave: null,
      formats: [],
      language: "both",
      level: "any",
    });
  });

  it("closes DetailDrawer when clicking the backdrop overlay", async () => {
    const user = userEvent.setup();
    const card = makeCard("1", "Backdrop Test", 88);
    const onClose = vi.fn();

    render(
      <DetailDrawer
        card={card}
        shelfItem={null}
        collections={["Gerais"]}
        goal="test"
        onClose={onClose}
        onOpenExternal={vi.fn()}
        onSaveToShelf={vi.fn()}
        onUpdateShelfItem={vi.fn()}
        onDeleteShelfItem={vi.fn()}
        onCopyAiPrompt={vi.fn()}
        onSaveVerdict={vi.fn()}
      />
    );

    await user.click(screen.getByRole("dialog"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("supports fzf keyboard navigation (j/k, space compare, s save, x open Raio-X)", async () => {
    const c1 = makeCard("1", "First Course", 94);
    const c2 = makeCard("2", "Second Guide", 89);
    const onOpenCard = vi.fn();
    const onSaveCard = vi.fn();

    render(
      <RadarView
        loading={false}
        events={[]}
        response={{
          query: "python",
          expandedQueries: ["python"],
          approved: [c1, c2],
          discarded: [],
          warnings: [],
          elapsedMs: 500,
        }}
        error={null}
        savedUrls={new Set()}
        onSearch={vi.fn()}
        onInspectUrl={vi.fn()}
        onOpenCard={onOpenCard}
        onSaveCard={onSaveCard}
        onCompareWithAi={vi.fn()}
        onOpenExternal={vi.fn()}
      />
    );

    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveAttribute("aria-selected", "true");

    // j moves to item 2
    fireEvent.keyDown(window, { key: "j" });
    expect(options[1]).toHaveAttribute("aria-selected", "true");

    // space marks item 2 for comparison
    fireEvent.keyDown(window, { key: " " });
    const checkboxes = screen.getAllByRole("checkbox", { name: /comparar/i });
    expect(checkboxes[1]).toHaveAttribute("aria-checked", "true");

    // s saves selected item 2
    fireEvent.keyDown(window, { key: "s" });
    expect(onSaveCard).toHaveBeenCalledWith(c2);

    // k moves back to item 1, x opens Raio-X for item 1
    fireEvent.keyDown(window, { key: "k" });
    fireEvent.keyDown(window, { key: "x" });
    expect(onOpenCard).toHaveBeenCalledWith(c1);
  });
});
