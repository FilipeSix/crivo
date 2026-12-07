import { useEffect, useState } from "react";
import type { TelemetryEvent, TelemetryStatus } from "../types/crivo";
import { AsciiBar } from "./AsciiBar";
import { BoxFrame } from "./BoxFrame";
import { TypewriterText } from "./TypewriterText";

interface TelemetrySummary {
  approvedCount: number;
  discardedCount: number;
  elapsedMs: number;
}

interface TelemetryConsoleProps {
  events: TelemetryEvent[];
  active: boolean;
  summary?: TelemetrySummary | null;
}

const BRAILLE_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

function badgeStyle(status: TelemetryStatus): { tag: string; cls: string } {
  switch (status) {
    case "scan":
      return { tag: "[SCAN]", cls: "text-[var(--dim)]" };
    case "fetch":
      return { tag: "[FETCH]", cls: "text-[var(--fg)]" };
    case "parse":
      return { tag: "[PARSE]", cls: "text-[var(--accent)]" };
    case "ok":
      return { tag: "[OK]", cls: "text-[var(--ok)] font-bold" };
    case "warn":
      return { tag: "[WARN]", cls: "text-[var(--warn)] font-bold" };
    case "skip":
      return { tag: "[SKIP]", cls: "text-[var(--dim)]" };
  }
}

export function TelemetryConsole({
  events,
  active,
  summary = null,
}: TelemetryConsoleProps) {
  const [frame, setFrame] = useState(0);
  const [elapsedTenths, setElapsedTenths] = useState(0);
  const [expandedWhenIdle, setExpandedWhenIdle] = useState(false);
  const [showRaw, setShowRaw] = useState(false);

  useEffect(() => {
    if (!active) return;
    setExpandedWhenIdle(false);
    setElapsedTenths(0);

    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const frameId = window.setInterval(() => {
      setFrame((f) => f + 1);
    }, 90);
    const timerId = window.setInterval(() => {
      setElapsedTenths((t) => t + 1);
    }, 100);

    return () => {
      window.clearInterval(frameId);
      window.clearInterval(timerId);
    };
  }, [active]);

  if (!active && events.length === 0 && !summary) return null;

  const latestBySource = new Map<string, TelemetryEvent>();
  for (const ev of events) {
    latestBySource.set(ev.sourceId, ev);
  }
  const rows = Array.from(latestBySource.values());
  const warnCount = rows.filter((r) => r.status === "warn").length;
  const spinner = BRAILLE_FRAMES[frame % BRAILLE_FRAMES.length];

  // Minimalist 1-line status bar when search is complete
  if (!active && !expandedWhenIdle) {
    const headline = summary
      ? `${summary.approvedCount} aprovados · ${summary.discardedCount} descartados · ${(
          summary.elapsedMs / 1000
        ).toFixed(1)}s`
      : `varredura concluída · ${rows.length} ${
          rows.length === 1 ? "fonte" : "fontes"
        }`;

    return (
      <section
        aria-label="Telemetria ao vivo"
        className="flex items-center justify-between gap-3 py-1.5 border-b border-[var(--line)] text-[13px] text-[var(--dim)]"
      >
        <div className="flex items-center gap-2 min-w-0">
          <TypewriterText
            text={headline}
            surface="bg"
            durationMs={360}
            className="truncate"
          />
          {warnCount > 0 && (
            <span className="text-[var(--warn)] shrink-0">
              · {warnCount} {warnCount === 1 ? "aviso" : "avisos"}
            </span>
          )}
        </div>
        {events.length > 0 && (
          <button
            type="button"
            onClick={() => setExpandedWhenIdle(true)}
            className="tui-action-dim shrink-0"
          >
            [ver log]
          </button>
        )}
      </section>
    );
  }

  return (
    <section aria-label="Telemetria ao vivo">
      <BoxFrame
        title={active ? `${spinner} buscando` : "log da varredura"}
        active={active}
        raised
        right={
          <span className="inline-flex items-center gap-2 text-[13px]">
            {active && (
              <span className="text-[var(--dim)] tabular-nums">
                {(elapsedTenths / 10).toFixed(1)}s
              </span>
            )}
            {events.length > 0 && (
              <button
                type="button"
                onClick={() => setShowRaw((s) => !s)}
                className="tui-action-dim"
              >
                {showRaw ? "[- bruto]" : `[+ bruto (${events.length})]`}
              </button>
            )}
            {!active && (
              <button
                type="button"
                onClick={() => setExpandedWhenIdle(false)}
                className="tui-action-dim"
              >
                [recolher]
              </button>
            )}
          </span>
        }
      >
        <div className="space-y-1.5 text-[13px]">
          {rows.length === 0 && active && (
            <div className="flex items-center gap-2 text-[var(--dim)]">
              <span className="text-[var(--accent)]">{spinner}</span>
              <span>inicializando adaptadores paralelos em rust...</span>
            </div>
          )}

          {rows.map((ev) => {
            const b = badgeStyle(ev.status);
            const isRunning =
              ev.status === "scan" ||
              ev.status === "fetch" ||
              ev.status === "parse";
            return (
              <div
                key={ev.sourceId}
                className="grid grid-cols-[14px_62px_92px_1fr_auto] items-center gap-2 py-0.5"
              >
                <span
                  className={
                    isRunning
                      ? "text-[var(--accent)]"
                      : ev.status === "warn"
                        ? "text-[var(--warn)]"
                        : ev.status === "skip"
                          ? "text-[var(--dim)]"
                          : "text-[var(--ok)]"
                  }
                >
                  {isRunning && active
                    ? spinner
                    : ev.status === "warn"
                      ? "!"
                      : ev.status === "skip"
                        ? "·"
                        : "●"}
                </span>
                <span className={b.cls}>{b.tag}</span>
                <span className="text-[var(--fg)] truncate">{ev.sourceId}</span>
                <span className="text-[var(--dim)] truncate">{ev.message}</span>
                <AsciiBar
                  value={ev.progress}
                  blocks={10}
                  tone={ev.status === "warn" ? "amber" : "emerald"}
                  animate={false}
                />
              </div>
            );
          })}

          {showRaw && events.length > 0 && (
            <div className="mt-2 pt-2 border-t border-[var(--line)] max-h-36 overflow-y-auto space-y-1 text-[11px] text-[var(--dim)]">
              {events.map((ev, i) => (
                <div key={`${ev.sourceId}-${i}`} className="truncate">
                  <span>[{String(i + 1).padStart(2, "0")}]</span>{" "}
                  <span className={badgeStyle(ev.status).cls}>
                    {badgeStyle(ev.status).tag}
                  </span>{" "}
                  <span className="text-[var(--fg)]">{ev.sourceId}</span> —{" "}
                  {ev.message}
                </div>
              ))}
            </div>
          )}
        </div>
      </BoxFrame>
    </section>
  );
}
