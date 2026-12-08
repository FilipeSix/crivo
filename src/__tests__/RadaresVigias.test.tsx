import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RadarView } from "../components/RadarView";
import { Sidebar } from "../components/Sidebar";
import type {
  MaterialCard,
  RadarWatch,
  SearchRequest,
  SearchResponse,
} from "../types/crivo";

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

    // When a matching watch already exists -> shows disabled "Vigiado"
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
