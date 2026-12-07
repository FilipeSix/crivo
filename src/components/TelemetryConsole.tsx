import { ChevronDown, ChevronUp, Terminal } from "lucide-react";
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
      return { tag: "[SCAN]", cls: "text-[var(--muted)]" };
    case "fetch":
      return { tag: "[FETCH]", cls: "text-[var(--dim)]" };
    case "parse":
      return { tag: "[PARSE]", cls: "text-[var(--accent)]" };
    case "ok":
      return { tag: "[OK]", cls: "text-[var(--ok)] font-medium" };
    case "warn":
      return { tag: "[WARN]", cls: "text-[var(--warn)] font-medium" };
    case "skip":
      return { tag: "[SKIP]", cls: "text-[var(--muted)]" };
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

  // Quiet 1-line summary bar when search is complete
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
        className="flex items-center justify-between gap-4 px-1 py-1 text-[13px] text-[var(--dim)]"
      >
        <div className="font-mono-tui flex items-center gap-2 min-w-0 tabular-nums">
          <TypewriterText
            text={headline}
            surface="bg"
            durationMs={300}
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
            className="btn-ghost font-mono-tui text-[12px] px-2 py-1 shrink-0"
          >
            <Terminal size={13} strokeWidth={1.5} />
            <span>[ver log]</span>
          </button>
        )}
      </section>
    );
  }

  return (
    <section aria-label="Telemetria ao vivo" data-protect-rect>
      <BoxFrame
        title={active ? `${spinner} varrendo fontes` : "log da varredura"}
        active={active}
        raised
        right={
          <div className="inline-flex items-center gap-2 text-[12px]">
            {active && (
              <span className="font-mono-tui text-[var(--muted)] tabular-nums">
                {(elapsedTenths / 10).toFixed(1)}s
              </span>
            )}
            {events.length > 0 && (
              <button
                type="button"
                onClick={() => setShowRaw((s) => !s)}
                className="btn-ghost font-mono-tui text-[12px] px-2 py-0.5"
              >
                {showRaw ? (
                  <>
                    <ChevronUp size={13} strokeWidth={1.5} />
                    <span>bruto</span>
                  </>
                ) : (
                  <>
                    <ChevronDown size={13} strokeWidth={1.5} />
                    <span>bruto ({events.length})</span>
                  </>
                )}
              </button>
            )}
            {!active && (
              <button
                type="button"
                onClick={() => setExpandedWhenIdle(false)}
                className="btn-ghost font-mono-tui text-[12px] px-2 py-0.5"
              >
                Recolher
              </button>
            )}
          </div>
        }
      >
        <div className="space-y-2 text-[13px]">
          {rows.length === 0 && active && (
            <div className="font-mono-tui flex items-center gap-2.5 text-[var(--dim)]">
              <span className="text-[var(--accent)]">{spinner}</span>
              <span>Inicializando adaptadores paralelos em Rust</span>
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
                className="font-mono-tui grid grid-cols-[16px_64px_96px_1fr_auto] items-center gap-3 py-0.5 text-[12px]"
              >
                <span
                  className={
                    isRunning
                      ? "text-[var(--accent)]"
                      : ev.status === "warn"
                        ? "text-[var(--warn)]"
                        : ev.status === "skip"
                          ? "text-[var(--muted)]"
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
                <span className="font-sans-ui text-[var(--dim)] truncate text-[13px]">
                  {ev.message}
                </span>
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
            <div className="mt-3 pt-3 border-t border-[var(--line)] max-h-40 overflow-y-auto space-y-1 font-mono-tui text-[11px] text-[var(--muted)]">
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
