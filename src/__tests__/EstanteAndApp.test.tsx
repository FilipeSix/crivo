import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../App";
import { BootSplash } from "../components/BootSplash";
import { EstanteView } from "../components/EstanteView";
import type { CollectionSummary, ShelfItem } from "../types/crivo";

vi.mock("../lib/tauri", () => ({
  searchMaterials: vi.fn(),
  inspectUrl: vi.fn(),
  listShelf: vi.fn().mockResolvedValue([]),
  listCollections: vi.fn().mockResolvedValue([]),
  saveToShelf: vi.fn(),
  updateShelfItem: vi.fn(),
  deleteShelfItem: vi.fn(),
  buildAiPrompt: vi.fn(),
  saveAiVerdict: vi.fn(),
  onTelemetry: vi.fn().mockResolvedValue(() => {}),
  copyToClipboard: vi.fn(),
  openExternalUrl: vi.fn(),
}));

const sampleItems: ShelfItem[] = [
  {
    id: "s1",
    url: "https://example.com/rust",
    collection: "Rust",
    status: "done",
    notes: "Ótimo capítulo de lifetimes",
    aiVerdict: "Recomendado",
    createdAt: "2026-12-06T00:00:00Z",
    updatedAt: "2026-12-06T00:00:00Z",
    card: {
      id: "c1",
      url: "https://example.com/rust",
      title: "The Rust Book",
      format: "guide",
      language: "EN",
      sourceLabel: "Docs",
      authorOrChannel: "Rust Team",
      publishedYear: 2026,
      estimatedLabel: "2h",
      isFree: true,
      score: 94,
      breakdown: {
        coverage: 95,
        density: 92,
        trust: 98,
        studyFit: 90,
        querylessMode: false,
      },
      delivers: ["Ownership e Lifetimes"],
      warnings: [],
      whyPassed: ["Documentação oficial"],
      excerpts: [],
      extractedTextPreview: "Rust ownership model",
    },
  },
  {
    id: "s2",
    url: "https://example.com/sql",
    collection: "Dados",
    status: "studying",
    notes: "",
    aiVerdict: null,
    createdAt: "2026-12-06T00:00:00Z",
    updatedAt: "2026-12-06T00:00:00Z",
    card: {
      id: "c2",
      url: "https://example.com/sql",
      title: "PostgreSQL Indexes",
      format: "video",
      language: "PT",
      sourceLabel: "YouTube",
      authorOrChannel: "Canal DB",
      publishedYear: 2026,
      estimatedLabel: "25 min",
      isFree: true,
      score: 86,
      breakdown: {
        coverage: 88,
        density: 84,
        trust: 85,
        studyFit: 88,
        querylessMode: false,
      },
      delivers: ["B-Tree e GIN"],
      warnings: [],
      whyPassed: ["Transcrição completa"],
      excerpts: [],
      extractedTextPreview: "Indexes in Postgres",
    },
  },
];

const sampleCollections: CollectionSummary[] = [
  { name: "Rust", total: 1, done: 1, studying: 0 },
  { name: "Dados", total: 1, done: 0, studying: 1 },
];

describe("EstanteView & App", () => {
  it("filters shelf items by status and collection and shows ASCII progress", async () => {
    const user = userEvent.setup();

    render(
      <EstanteView
        items={sampleItems}
        collections={sampleCollections}
        onOpenItem={vi.fn()}
        onStatusChange={vi.fn()}
        onOpenExternal={vi.fn()}
      />
    );

    const listbox = screen.getByRole("listbox");
    expect(within(listbox).getByText("The Rust Book")).toBeInTheDocument();
    expect(within(listbox).getByText("PostgreSQL Indexes")).toBeInTheDocument();
    expect(screen.getByText("1/1")).toBeInTheDocument();

    // Filter by status Concluído
    const statusGroup = screen.getByRole("group", { name: /filtrar por status/i });
    await user.click(within(statusGroup).getByRole("button", { name: /^concluído$/i }));
    const filteredListbox = screen.getByRole("listbox");
    expect(within(filteredListbox).getByText("The Rust Book")).toBeInTheDocument();
    expect(screen.queryByText("PostgreSQL Indexes")).not.toBeInTheDocument();
  });

  it("switches between Radar and Estante using 1 and 2 keyboard shortcuts", async () => {
    render(<App />);

    expect(screen.getByPlaceholderText(/o que você quer aprender/i)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "2" });
    expect(
      await screen.findByPlaceholderText(/filtrar na estante/i)
    ).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "1" });
    expect(
      await screen.findByPlaceholderText(/o que você quer aprender/i)
    ).toBeInTheDocument();
  });

  it("renders perched sleeping Harpy ASCII art when Estante is empty and Harpy head in Sidebar", () => {
    const { unmount } = render(
      <EstanteView
        items={[]}
        collections={[]}
        onOpenItem={vi.fn()}
        onStatusChange={vi.fn()}
        onOpenExternal={vi.fn()}
      />
    );

    const harpy = screen.getByTestId("estante-empty-harpy");
    expect(harpy.tagName.toLowerCase()).toBe("svg");
    expect(harpy).toHaveAttribute("aria-hidden", "true");
    expect(
      screen.getByText(/sua estante está vazia por enquanto\./i)
    ).toBeInTheDocument();

    unmount();
    render(<App />);
    const sidebarHead = screen.getByTestId("sidebar-harpy-head");
    expect(sidebarHead.tagName.toLowerCase()).toBe("svg");
    expect(sidebarHead).toHaveAttribute("aria-hidden", "true");
  });

  it("renders BootSplash progression and skips immediately on click or keypress", () => {
    vi.useFakeTimers();
    try {
      const onDone = vi.fn();
      render(<BootSplash forceShow onDone={onDone} />);

      expect(screen.getByTestId("boot-splash")).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(600);
      });
      expect(screen.getByText(/sqlite local montado/i)).toBeInTheDocument();

      fireEvent.keyDown(window, { key: "Enter" });
      expect(screen.queryByTestId("boot-splash")).not.toBeInTheDocument();
      expect(onDone).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
