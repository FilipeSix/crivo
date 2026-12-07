import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AmbientCanvas } from "../components/AmbientCanvas";
import { SearchBar } from "../components/SearchBar";
import { TelemetryConsole } from "../components/TelemetryConsole";
import { HarpyEngine } from "../lib/harpyEngine";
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

  it("renders non-interactive ambient/harpy canvas behind UI and transitions Harpy rift lifecycle on search", () => {
    render(<AmbientCanvas hasResults={false} searching={false} searchQuery="" telemetryEvents={[]} />);
    const canvas = screen.getByTestId("ambient-canvas");
    expect(canvas).toHaveAttribute("aria-hidden", "true");
    expect(canvas.className).toContain("pointer-events-none");
    expect(canvas.className).toContain("z-0");

    const engine = new HarpyEngine();
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      clip: vi.fn(),
      arc: vi.fn(),
      fillText: vi.fn(),
      measureText: () => ({ width: 6.5 }),
    } as unknown as CanvasRenderingContext2D;

    // Stays calm idle before searching
    engine.draw(mockCtx, 1280, 720, 1000, 16, {
      hasResults: false,
      searching: false,
      searchQuery: "",
      telemetryEvents: [],
      reducedMotion: false,
    });
    expect(engine.getPhase()).toBe("idle");

    // Pressing Enter (searching=true) triggers predatory strike
    engine.draw(mockCtx, 1280, 720, 2000, 16, {
      hasResults: false,
      searching: true,
      searchQuery: "rust async",
      telemetryEvents: [],
      reducedMotion: false,
    });
    expect(engine.getPhase()).toBe("strike");

    // After strike completes (>670ms), space-time rift opens and leaks search info
    engine.draw(mockCtx, 1280, 720, 2800, 16, {
      hasResults: false,
      searching: true,
      searchQuery: "rust async",
      telemetryEvents: [
        {
          sourceId: "github",
          status: "parse",
          message: "lendo readme",
          progress: 50,
          timestampMs: 2700,
        },
      ],
      reducedMotion: false,
    });
    expect(engine.getPhase()).toBe("rift_open");

    // Once search finishes & min open time passes, rift closes smoothly and returns to idle
    engine.draw(mockCtx, 1280, 720, 4000, 16, {
      hasResults: true,
      searching: false,
      searchQuery: "rust async",
      telemetryEvents: [],
      reducedMotion: false,
    });
    expect(engine.getPhase()).toBe("rift_closing");

    engine.draw(mockCtx, 1280, 720, 4800, 16, {
      hasResults: true,
      searching: false,
      searchQuery: "rust async",
      telemetryEvents: [],
      reducedMotion: false,
    });
    expect(engine.getPhase()).toBe("idle");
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
