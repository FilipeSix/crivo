import { useEffect, useState } from "react";
import type { TelemetryEvent, TelemetryStatus } from "../types/crivo";
import { AsciiBar } from "./AsciiBar";

interface TelemetryConsoleProps {
  events: TelemetryEvent[];
  active: boolean;
}

const BRAILLE_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const RADAR_WAVES = [
  "▁▂▃▄▅▆▇█▇▆▅▄▃▂▁",
  "▂▃▄▅▆▇█▇▆▅▄▃▂▁▂",
  "▃▄▅▆▇█▇▆▅▄▃▂▁▂▃",
  "▄▅▆▇█▇▆▅▄▃▂▁▂▃▄",
  "▅▆▇█▇▆▅▄▃▂▁▂▃▄▅",
  "▆▇█▇▆▅▄▃▂▁▂▃▄▅▆",
];

function badgeStyle(status: TelemetryStatus): { tag: string; cls: string } {
  switch (status) {
    case "scan":
      return { tag: "[SCAN]", cls: "text-[#38BDF8]" };
    case "fetch":
      return { tag: "[FETCH]", cls: "text-[#A78BFA]" };
    case "parse":
      return { tag: "[PARSE]", cls: "text-[#34D399]" };
    case "ok":
      return { tag: "[OK]", cls: "text-[#34D399] font-bold" };
    case "warn":
      return { tag: "[WARN]", cls: "text-[#F59E0B] font-bold" };
    case "skip":
      return { tag: "[SKIP]", cls: "text-[#8B949E]" };
  }
}

export function TelemetryConsole({ events, active }: TelemetryConsoleProps) {
  const [frame, setFrame] = useState(0);
  const [showRaw, setShowRaw] = useState(false);

  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      setFrame((f) => f + 1);
    }, 90);
    return () => window.clearInterval(id);
  }, [active]);

  if (!active && events.length === 0) return null;

  // Latest state per sourceId while preserving order
  const latestBySource = new Map<string, TelemetryEvent>();
  for (const ev of events) {
    latestBySource.set(ev.sourceId, ev);
  }
  const rows = Array.from(latestBySource.values());
  const spinner = BRAILLE_FRAMES[frame % BRAILLE_FRAMES.length];
  const wave = RADAR_WAVES[frame % RADAR_WAVES.length];

  return (
    <section
      aria-label="Telemetria ao vivo"
      className={`tui-panel text-xs font-mono-tui ${active ? "tui-panel-active" : ""}`}
    >
      <div className="flex items-center justify-between px-4 py-2 border-b border-[#242B35] bg-[#0D1014]">
        <div className="flex items-center gap-2.5">
          <span className="text-[#34D399]">
            {active ? spinner : "✓"}
          </span>
          <span className="text-[#E6EDF3] font-semibold tracking-wider">
            TELEMETRIA AO VIVO
          </span>
          {active && (
            <span className="text-[#34D399]/80 tracking-widest hidden sm:inline">
              {wave}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setShowRaw((s) => !s)}
          className="text-[11px] text-[#8B949E] hover:text-[#34D399] cursor-pointer"
        >
          {showRaw ? "[- ocultar log]" : `[+ log bruto (${events.length})]`}
        </button>
      </div>

      <div className="p-3.5 space-y-2">
        {rows.length === 0 && active && (
          <div className="flex items-center gap-2 text-[#8B949E]">
            <span className="text-[#34D399]">{spinner}</span>
            <span>Inicializando adaptadores paralelos em Rust...</span>
          </div>
        )}

        {rows.map((ev) => {
          const b = badgeStyle(ev.status);
          const isRunning = ev.status === "scan" || ev.status === "fetch" || ev.status === "parse";
          return (
            <div
              key={ev.sourceId}
              className="grid grid-cols-[18px_64px_104px_1fr_auto] items-center gap-2 py-0.5"
            >
              <span className={isRunning ? "text-[#34D399]" : ev.status === "warn" ? "text-[#F59E0B]" : "text-[#34D399]"}>
                {isRunning && active ? spinner : ev.status === "warn" ? "!" : "✓"}
              </span>
              <span className={b.cls}>{b.tag}</span>
              <span className="text-[#E6EDF3] truncate">{ev.sourceId}</span>
              <span className="text-[#8B949E] truncate">:: {ev.message}</span>
              <AsciiBar
                value={ev.progress}
                blocks={10}
                tone={ev.status === "warn" ? "amber" : isRunning ? "cyan" : "emerald"}
              />
            </div>
          );
        })}

        {showRaw && events.length > 0 && (
          <div className="mt-3 pt-2 border-t border-[#1D232C] max-h-36 overflow-y-auto space-y-1 text-[11px] text-[#6E7681]">
            {events.map((ev, i) => (
              <div key={`${ev.sourceId}-${i}`} className="truncate">
                <span className="text-[#4B5563]">[{String(i + 1).padStart(2, "0")}]</span>{" "}
                <span className={badgeStyle(ev.status).cls}>{badgeStyle(ev.status).tag}</span>{" "}
                <span className="text-[#C9D1D9]">{ev.sourceId}</span> — {ev.message}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
