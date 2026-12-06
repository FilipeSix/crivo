import { render, screen } from "@testing-library/react";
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
});
