import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SearchBar } from "../components/SearchBar";
import { TelemetryConsole } from "../components/TelemetryConsole";
import type { TelemetryEvent } from "../types/crivo";

describe("SearchBar & TelemetryConsole", () => {
  it("detects pasted URL and triggers onInspectUrl even when mustHave is empty", async () => {
    const user = userEvent.setup();
    const onSearch = vi.fn();
    const onInspectUrl = vi.fn();

    render(
      <SearchBar
        loading={false}
        onSearch={onSearch}
        onInspectUrl={onInspectUrl}
      />
    );

    const input = screen.getByPlaceholderText(/o que você quer aprender/i);
    await user.type(input, "https://arxiv.org/abs/2301.00001");

    expect(screen.getByText(/MODO LINK DIRETO/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /inspecionar/i }));

    expect(onInspectUrl).toHaveBeenCalledTimes(1);
    expect(onInspectUrl).toHaveBeenCalledWith(
      "https://arxiv.org/abs/2301.00001",
      null,
      "both",
      "any"
    );
    expect(onSearch).not.toHaveBeenCalled();
  });

  it("does not enter direct URL mode when URL is followed by search words", async () => {
    const user = userEvent.setup();
    const onSearch = vi.fn();
    const onInspectUrl = vi.fn();

    render(
      <SearchBar
        loading={false}
        onSearch={onSearch}
        onInspectUrl={onInspectUrl}
      />
    );

    const input = screen.getByPlaceholderText(/o que você quer aprender/i);
    await user.type(input, "https://example.com rust tutorial");

    expect(screen.queryByText(/MODO LINK DIRETO/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /filtrar/i }));
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onInspectUrl).not.toHaveBeenCalled();
  });

  it("renders live telemetry rows with SCAN, OK, WARN badges and ASCII bars", () => {
    const events: TelemetryEvent[] = [
      {
        sourceId: "youtube",
        status: "scan",
        message: "extraindo transcrições",
        progress: 60,
        timestampMs: 1000,
      },
      {
        sourceId: "academic",
        status: "ok",
        message: "4 PDFs inspecionados",
        progress: 100,
        timestampMs: 1100,
      },
      {
        sourceId: "web",
        status: "warn",
        message: "timeout parcial — continuando",
        progress: 100,
        timestampMs: 1200,
      },
    ];

    render(<TelemetryConsole events={events} active={true} />);

    expect(screen.getByText("[SCAN]")).toBeInTheDocument();
    expect(screen.getByText("[OK]")).toBeInTheDocument();
    expect(screen.getByText("[WARN]")).toBeInTheDocument();
    expect(screen.getByText(/youtube/i)).toBeInTheDocument();
    expect(screen.getByText(/4 PDFs inspecionados/i)).toBeInTheDocument();
    expect(screen.getByText(/60%/)).toBeInTheDocument();
  });

  it("expands collapsible --foco input and includes mustHave in search request", async () => {
    const user = userEvent.setup();
    const onSearch = vi.fn();

    render(
      <SearchBar
        loading={false}
        onSearch={onSearch}
        onInspectUrl={vi.fn()}
      />
    );

    expect(
      screen.queryByPlaceholderText(/o que não pode faltar/i)
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /\+ --foco/i }));
    const focusInput = screen.getByPlaceholderText(/o que não pode faltar/i);
    await user.type(focusInput, "HNSW");

    const mainInput = screen.getByPlaceholderText(/o que você quer aprender/i);
    await user.type(mainInput, "vector database");
    await user.click(screen.getByRole("button", { name: /filtrar/i }));

    expect(onSearch).toHaveBeenCalledWith({
      query: "vector database",
      mustHave: "HNSW",
      formats: [],
      language: "both",
      level: "any",
    });
  });

  it("collapses telemetry to a 1-line ribbon when finished and expands on [ver log]", async () => {
    const user = userEvent.setup();
    const events: TelemetryEvent[] = [
      {
        sourceId: "youtube",
        status: "ok",
        message: "3 vídeos validados",
        progress: 100,
        timestampMs: 1200,
      },
    ];

    render(
      <TelemetryConsole
        events={events}
        active={false}
        summary={{ approvedCount: 5, discardedCount: 2, elapsedMs: 2400 }}
      />
    );

    expect(
      screen.getByText(/5 aprovados · 2 descartados · 2\.4s/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/3 vídeos validados/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /\[ver log\]/i }));
    expect(screen.getByText(/3 vídeos validados/i)).toBeInTheDocument();
  });

  it("renders ASCII cat mascot behind search box, peeks every 8s, and pauses while typing", () => {
    vi.useFakeTimers();
    try {
      render(
        <SearchBar
          loading={false}
          onSearch={vi.fn()}
          onInspectUrl={vi.fn()}
        />
      );

      const cat = screen.getByTestId("mascot-cat");
      expect(cat).toHaveAttribute("aria-hidden", "true");
      expect(cat.className).toContain("pointer-events-none");
      expect(cat.className).not.toContain("mascot-on");

      // Typing right before the 8s tick should skip this cycle
      act(() => {
        vi.advanceTimersByTime(7500);
        fireEvent.keyDown(window, { key: "a" });
        vi.advanceTimersByTime(500);
      });
      expect(cat.className).not.toContain("mascot-on");

      // Next 8s tick with no recent typing triggers the peek
      act(() => {
        vi.advanceTimersByTime(8000);
      });
      expect(cat.className).toContain("mascot-on");

      // Hides automatically after scene finishes (~2.5s)
      act(() => {
        vi.advanceTimersByTime(3500);
      });
      expect(cat.className).not.toContain("mascot-on");
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders labeled filters and triggers numbered suggestion on key 1/2/3 when hero input is empty", async () => {
    const user = userEvent.setup();
    const onSearch = vi.fn();

    render(
      <SearchBar
        loading={false}
        hero
        suggestions={[
          "matemática para programação",
          "banco de dados vetorial na prática",
          "rust async tokio fundamentos",
        ]}
        onSearch={onSearch}
        onInspectUrl={vi.fn()}
      />
    );

    expect(screen.getByText("tipo")).toBeInTheDocument();
    expect(screen.getByText("idioma")).toBeInTheDocument();
    expect(screen.getByText("nível")).toBeInTheDocument();
    expect(screen.getByText("foco")).toBeInTheDocument();

    const input = screen.getByPlaceholderText(/o que você quer aprender/i);
    await user.click(input);
    fireEvent.keyDown(input, { key: "2" });

    expect(onSearch).toHaveBeenCalledWith({
      query: "banco de dados vetorial na prática",
      mustHave: null,
      formats: [],
      language: "both",
      level: "any",
    });
  });
});
