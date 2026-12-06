import { useEffect, useState } from "react";
import type { TelemetryEvent, TelemetryStatus } from "../types/crivo";
import { AsciiBar } from "./AsciiBar";
import { AsciiRadarMatrix } from "./AsciiRadar";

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

  if (!active && events.length === 0) return null;

  const latestBySource = new Map<string, TelemetryEvent>();
  for (const ev of events) {
    latestBySource.set(ev.sourceId, ev);
  }
  const rows = Array.from(latestBySource.values());
  const activeWorkers = rows.filter(
    (r) => r.status === "scan" || r.status === "fetch" || r.status === "parse"
  ).length;
  const completedWorkers = rows.length - activeWorkers;
  const warnCount = rows.filter((r) => r.status === "warn").length;
  const spinner = BRAILLE_FRAMES[frame % BRAILLE_FRAMES.length];

  if (!active && !expandedWhenIdle) {
    const headline = summary
      ? `${summary.approvedCount} ${
          summary.approvedCount === 1 ? "material filtrado" : "materiais filtrados"
        } em ${(summary.elapsedMs / 1000).toFixed(1)}s`
      : `varredura concluída · ${rows.length} ${
          rows.length === 1 ? "fonte" : "fontes"
        }`;

    return (
      <section
        aria-label="Telemetria ao vivo"
        className="flex items-center justify-between gap-3 px-3 py-1.5 bg-[var(--bg-raised)] border border-[var(--line)] text-[12px]"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[var(--accent)] shrink-0">●</span>
          <span className="text-[var(--dim)] truncate">{headline}</span>
          {warnCount > 0 && (
            <span className="text-[var(--warn)] shrink-0">
              · {warnCount} {warnCount === 1 ? "aviso" : "avisos"}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setExpandedWhenIdle(true)}
          className="shrink-0 text-[12px] text-[var(--dim)] hover:text-[var(--accent)] transition-colors cursor-pointer"
        >
          [ver log]
        </button>
      </section>
    );
  }

  return (
    <section
      aria-label="Telemetria ao vivo"
      className={`tui-panel overflow-hidden text-[12px] ${
        active ? "tui-panel-active" : ""
      }`}
    >
      <div className="flex items-center justify-between px-4 py-2 border-b border-[var(--line)] bg-[var(--bg)]">
        <div className="flex items-center gap-2">
          <span className="text-[var(--accent)]">
            {active ? spinner : "●"}
          </span>
          <span className="text-[var(--fg)] font-bold">
            {active ? "telemetria ao vivo" : "log da varredura"}
          </span>
          {active && (
            <span className="text-[var(--dim)] tabular-nums">
              {(elapsedTenths / 10).toFixed(1)}s
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          {events.length > 0 && (
            <button
              type="button"
              onClick={() => setShowRaw((s) => !s)}
              className="text-[var(--dim)] hover:text-[var(--accent)] transition-colors cursor-pointer"
            >
              {showRaw ? "[- ocultar bruto]" : `[+ log bruto (${events.length})]`}
            </button>
          )}
          {!active && (
            <button
              type="button"
              onClick={() => setExpandedWhenIdle(false)}
              className="text-[var(--dim)] hover:text-[var(--fg)] transition-colors cursor-pointer"
            >
              [recolher]
            </button>
          )}
        </div>
      </div>

      <div className="p-4 space-y-3">
        {active && (
          <AsciiRadarMatrix
            frame={frame}
            activeWorkers={activeWorkers}
            completedWorkers={completedWorkers}
            totalWorkers={rows.length}
          />
        )}

        {rows.length === 0 && active && (
          <div className="flex items-center gap-2 text-[var(--dim)] px-1">
            <span className="text-[var(--accent)]">{spinner}</span>
            <span>inicializando adaptadores paralelos em rust...</span>
          </div>
        )}

        {rows.length > 0 && (
          <div className="space-y-1.5">
            {rows.map((ev) => {
              const b = badgeStyle(ev.status);
              const isRunning =
                ev.status === "scan" ||
                ev.status === "fetch" ||
                ev.status === "parse";
              return (
                <div
                  key={ev.sourceId}
                  className="grid grid-cols-[16px_64px_96px_1fr_auto] items-center gap-2 py-0.5 text-[12px]"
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
                    blocks={8}
                    tone={ev.status === "warn" ? "amber" : "emerald"}
                  />
                </div>
              );
            })}
          </div>
        )}

        {showRaw && events.length > 0 && (
          <div className="mt-2 pt-2.5 border-t border-[var(--line)] max-h-36 overflow-y-auto space-y-1 text-[12px] text-[var(--dim)]">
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
    </section>
  );
}
