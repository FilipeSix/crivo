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
      return { tag: "[SCAN]", cls: "text-[#38BDF8]" };
    case "fetch":
      return { tag: "[FETCH]", cls: "text-[#A78BFA]" };
    case "parse":
      return { tag: "[PARSE]", cls: "text-[#34D399]" };
    case "ok":
      return { tag: "[OK]", cls: "text-[#34D399] font-semibold" };
    case "warn":
      return { tag: "[WARN]", cls: "text-[#F59E0B] font-semibold" };
    case "skip":
      return { tag: "[SKIP]", cls: "text-[#5C6573]" };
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

  // Latest state per sourceId while preserving order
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

  // Compact 1-line telemetry ribbon once scan finishes (unless user opens log)
  if (!active && !expandedWhenIdle) {
    const headline = summary
      ? `${summary.approvedCount} ${
          summary.approvedCount === 1 ? "material filtrado" : "materiais filtrados"
        } em ${(summary.elapsedMs / 1000).toFixed(1)}s`
      : `Varredura concluída · ${rows.length} ${
          rows.length === 1 ? "fonte" : "fontes"
        }`;

    return (
      <section
        aria-label="Telemetria ao vivo"
        className="flex items-center justify-between gap-3 px-4 py-2 rounded-lg bg-[#0C1015] border border-white/[0.07] text-xs font-mono-tui"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-[#34D399] shrink-0">✓</span>
          <span className="text-[#EEF2F6] truncate">{headline}</span>
          {warnCount > 0 && (
            <span className="text-[#F59E0B] text-[11px] shrink-0">
              · {warnCount} {warnCount === 1 ? "aviso" : "avisos"}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setExpandedWhenIdle(true)}
          className="shrink-0 text-[11px] text-[#9BA3B0] hover:text-[#34D399] transition-colors cursor-pointer"
        >
          [ver log]
        </button>
      </section>
    );
  }

  return (
    <section
      aria-label="Telemetria ao vivo"
      className={`tui-panel overflow-hidden text-xs font-mono-tui ${
        active ? "tui-panel-active" : ""
      }`}
    >
      {/* Live Header */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.06] bg-white/[0.02]">
        <div className="flex items-center gap-2.5">
          <span className="text-[#34D399]">
            {active ? spinner : "✓"}
          </span>
          <span className="text-[#EEF2F6] font-semibold tracking-wider text-[11px]">
            {active ? "TELEMETRIA AO VIVO" : "LOG DA VARREDURA"}
          </span>
          {active && (
            <span className="text-[11px] text-[#5C6573] tabular-nums">
              {(elapsedTenths / 10).toFixed(1)}s
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          {events.length > 0 && (
            <button
              type="button"
              onClick={() => setShowRaw((s) => !s)}
              className="text-[11px] text-[#9BA3B0] hover:text-[#34D399] transition-colors cursor-pointer"
            >
              {showRaw ? "[- ocultar bruto]" : `[+ log bruto (${events.length})]`}
            </button>
          )}
          {!active && (
            <button
              type="button"
              onClick={() => setExpandedWhenIdle(false)}
              className="text-[11px] text-[#9BA3B0] hover:text-[#EEF2F6] transition-colors cursor-pointer"
            >
              [recolher]
            </button>
          )}
        </div>
      </div>

      <div className="p-4 space-y-3">
        {/* Kinetic ASCII Radar Matrix while scanning */}
        {active && (
          <AsciiRadarMatrix
            frame={frame}
            activeWorkers={activeWorkers}
            completedWorkers={completedWorkers}
            totalWorkers={rows.length}
          />
        )}

        {rows.length === 0 && active && (
          <div className="flex items-center gap-2 text-[#9BA3B0] px-1">
            <span className="text-[#34D399]">{spinner}</span>
            <span>Inicializando adaptadores paralelos em Rust...</span>
          </div>
        )}

        {/* Worker Stream Rows */}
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
                  className="grid grid-cols-[16px_64px_96px_1fr_auto] items-center gap-2 py-0.5 text-[11px]"
                >
                  <span
                    className={
                      isRunning
                        ? "text-[#38BDF8]"
                        : ev.status === "warn"
                          ? "text-[#F59E0B]"
                          : ev.status === "skip"
                            ? "text-[#5C6573]"
                            : "text-[#34D399]"
                    }
                  >
                    {isRunning && active
                      ? spinner
                      : ev.status === "warn"
                        ? "!"
                        : ev.status === "skip"
                          ? "·"
                          : "✓"}
                  </span>
                  <span className={b.cls}>{b.tag}</span>
                  <span className="text-[#EEF2F6] truncate">{ev.sourceId}</span>
                  <span className="text-[#9BA3B0] truncate font-prose">
                    {ev.message}
                  </span>
                  <AsciiBar
                    value={ev.progress}
                    blocks={8}
                    tone={
                      ev.status === "warn"
                        ? "amber"
                        : isRunning
                          ? "cyan"
                          : "emerald"
                    }
                  />
                </div>
              );
            })}
          </div>
        )}

        {/* Raw Chronological Log */}
        {showRaw && events.length > 0 && (
          <div className="mt-2 pt-2.5 border-t border-white/[0.06] max-h-36 overflow-y-auto space-y-1 text-[11px] text-[#5C6573]">
            {events.map((ev, i) => (
              <div key={`${ev.sourceId}-${i}`} className="truncate">
                <span className="text-[#5C6573]/70">
                  [{String(i + 1).padStart(2, "0")}]
                </span>{" "}
                <span className={badgeStyle(ev.status).cls}>
                  {badgeStyle(ev.status).tag}
                </span>{" "}
                <span className="text-[#9BA3B0]">{ev.sourceId}</span> —{" "}
                {ev.message}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
