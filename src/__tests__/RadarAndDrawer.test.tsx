import { render, screen } from "@testing-library/react";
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

    expect(screen.getByText("Vector DB Practical")).toBeInTheDocument();
    expect(screen.getByText("HNSW Deep Dive")).toBeInTheDocument();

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
});
