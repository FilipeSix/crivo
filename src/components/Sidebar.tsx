import { useEffect, useState } from "react";
import type {
  CollectionSummary,
  SearchResponse,
  ShelfItem,
  TelemetryEvent,
} from "../types/crivo";
import { AsciiBar } from "./AsciiBar";
import { HarpySidebarIcon } from "./HarpyIcons";

export type ActiveView = "radar" | "estante";

interface SidebarProps {
  activeView: ActiveView;
  onSelectView: (view: ActiveView) => void;
  shelfCount: number;
  scanning: boolean;
  shelfItems?: ShelfItem[];
  collections?: CollectionSummary[];
  lastResponse?: SearchResponse | null;
  telemetryEvents?: TelemetryEvent[];
}

const BRAILLE = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

const ENGINE_SOURCES: { id: string; label: string }[] = [
  { id: "youtube", label: "yt" },
  { id: "web", label: "web" },
  { id: "github", label: "gh" },
  { id: "hn", label: "hn" },
  { id: "books", label: "lib" },
  { id: "academic", label: "arxiv" },
];

function SectionDivider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 text-[11px] text-[var(--dim)] select-none">
      <span aria-hidden="true" className="text-[var(--line)]">
        ─
      </span>
      <span className="shrink-0">{label}</span>
      <span
        aria-hidden="true"
        className="flex-1 border-t border-[var(--line)]"
      />
    </div>
  );
}

export function Sidebar({
  activeView,
  onSelectView,
  shelfCount,
  scanning,
  shelfItems = [],
  collections = [],
  lastResponse = null,
  telemetryEvents = [],
}: SidebarProps) {
  const [spinFrame, setSpinFrame] = useState(0);

  useEffect(() => {
    if (!scanning) return;
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const id = window.setInterval(() => setSpinFrame((f) => f + 1), 90);
    return () => window.clearInterval(id);
  }, [scanning]);

  const navRailY = activeView === "radar" ? 0 : 42;
  const doneCount = shelfItems.filter((i) => i.status === "done").length;
  const studyingCount = shelfItems.filter((i) => i.status === "studying").length;
  const toStudyCount = Math.max(0, shelfItems.length - doneCount - studyingCount);

  const sourceState = new Map<string, TelemetryEvent["status"]>();
  for (const ev of telemetryEvents) {
    sourceState.set(ev.sourceId.toLowerCase(), ev.status);
  }

  return (
    <aside className="w-60 shrink-0 border-r border-[var(--line)] bg-[var(--bg)] flex flex-col justify-between select-none relative z-[2]">
      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-4 space-y-5">
        {/* Brand Block: Architectural Harpy Emblem + Wordmark + Live Status */}
        <div className="pb-4 border-b border-[var(--line)] flex items-center gap-3">
          <HarpySidebarIcon scanning={scanning} />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[17px] font-bold text-[var(--fg)] leading-none tracking-tight">
                crivo
              </span>
              <span className="text-[11px] text-[var(--decor)] tabular-nums">
                v0.1
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[12px] text-[var(--dim)]">
              <span
                className={
                  scanning ? "text-[var(--accent)] font-bold" : "text-[var(--dim)]"
                }
              >
                {scanning ? BRAILLE[spinFrame % BRAILLE.length] : "●"}
              </span>
              <span className={scanning ? "text-[var(--accent)]" : ""}>
                {scanning ? "varrendo fontes" : "pronto · local"}
              </span>
            </div>
          </div>
        </div>

        {/* Navigation Section */}
        <div className="space-y-2">
          <SectionDivider label="navegação" />

          <nav aria-label="Navegação principal" className="relative space-y-1.5">
            <span
              aria-hidden="true"
              style={{ transform: `translateY(${navRailY}px)` }}
              className="selection-rail-indicator pointer-events-none absolute left-2.5 top-2 z-10 text-[14px] leading-[20px] font-bold text-[var(--accent)]"
            >
              ▌
            </span>

            <button
              type="button"
              onClick={() => onSelectView("radar")}
              className={`w-full h-9 flex items-center justify-between px-2.5 text-left text-[14px] border transition-colors cursor-pointer ${
                activeView === "radar"
                  ? "bg-[var(--bg-raised)] border-[var(--line)] text-[var(--fg)] font-bold"
                  : "border-transparent text-[var(--dim)] hover:bg-[var(--bg-raised)]/60 hover:text-[var(--fg)]"
              }`}
            >
              <span className="flex items-center gap-2">
                <span aria-hidden="true" className="text-transparent">
                  ▌
                </span>
                <span>~/radar</span>
              </span>
              <span
                className={`text-[12px] tabular-nums ${
                  activeView === "radar"
                    ? "text-[var(--accent)]"
                    : "text-[var(--decor)]"
                }`}
              >
                1
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSelectView("estante")}
              className={`w-full h-9 flex items-center justify-between px-2.5 text-left text-[14px] border transition-colors cursor-pointer ${
                activeView === "estante"
                  ? "bg-[var(--bg-raised)] border-[var(--line)] text-[var(--fg)] font-bold"
                  : "border-transparent text-[var(--dim)] hover:bg-[var(--bg-raised)]/60 hover:text-[var(--fg)]"
              }`}
            >
              <span className="flex items-center gap-2">
                <span aria-hidden="true" className="text-transparent">
                  ▌
                </span>
                <span>~/estante</span>
              </span>
              <span className="flex items-center gap-1.5 text-[12px] tabular-nums">
                {shelfCount > 0 && (
                  <span className="text-[var(--accent)]">({shelfCount})</span>
                )}
                <span
                  className={
                    activeView === "estante"
                      ? "text-[var(--accent)]"
                      : "text-[var(--decor)]"
                  }
                >
                  2
                </span>
              </span>
            </button>
          </nav>
        </div>

        {/* Live Shelf Summary Panel (real SQLite data) */}
        <div className="space-y-2">
          <SectionDivider label="estante" />

          <div className="bg-[var(--bg-raised)] border border-[var(--line)] p-3 space-y-2.5 text-[12px]">
            <div className="flex items-center justify-between">
              <span className="text-[var(--dim)]">progresso</span>
              <span className="text-[var(--fg)] tabular-nums font-bold">
                {doneCount}/{shelfCount}
              </span>
            </div>

            <AsciiBar
              value={doneCount}
              max={Math.max(shelfCount, 1)}
              blocks={14}
              showPercent={false}
              animate={false}
            />

            {shelfCount > 0 ? (
              <>
                <div className="pt-1.5 border-t border-[var(--line)] grid grid-cols-3 gap-1 text-[11px] tabular-nums">
                  <div>
                    <div className="text-[var(--fg)] font-bold">
                      {toStudyCount}
                    </div>
                    <div className="text-[var(--dim)]">fila</div>
                  </div>
                  <div>
                    <div className="text-[var(--warn)] font-bold">
                      {studyingCount}
                    </div>
                    <div className="text-[var(--dim)]">lendo</div>
                  </div>
                  <div>
                    <div className="text-[var(--ok)] font-bold">{doneCount}</div>
                    <div className="text-[var(--dim)]">feitos</div>
                  </div>
                </div>

                {collections.length > 0 && (
                  <div className="pt-1.5 border-t border-[var(--line)] space-y-1">
                    {collections.slice(0, 3).map((col) => (
                      <button
                        key={col.name}
                        type="button"
                        onClick={() => onSelectView("estante")}
                        className="w-full flex items-center justify-between gap-2 text-left text-[12px] text-[var(--dim)] hover:text-[var(--fg)] cursor-pointer transition-colors"
                      >
                        <span className="truncate">#{col.name}</span>
                        <span className="tabular-nums shrink-0 text-[var(--fg)]">
                          {col.done}/{col.total}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="text-[11px] text-[var(--dim)] leading-relaxed">
                salve materiais no radar com{" "}
                <span className="text-[var(--fg)]">s</span> para acompanhar seu
                ritmo aqui.
              </p>
            )}
          </div>
        </div>

        {/* Local Engine & Sources Status Panel */}
        <div className="space-y-2">
          <SectionDivider label="motor local" />

          <div className="border border-[var(--line)] p-3 space-y-2.5 text-[12px]">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              {ENGINE_SOURCES.map((src) => {
                const st = sourceState.get(src.id);
                const active =
                  scanning &&
                  (st === "scan" || st === "fetch" || st === "parse");
                const ok = st === "ok";
                const warn = st === "warn";
                const dotCls = active
                  ? "text-[var(--accent)]"
                  : ok
                    ? "text-[var(--ok)]"
                    : warn
                      ? "text-[var(--warn)]"
                      : "text-[var(--decor)]";

                return (
                  <span
                    key={src.id}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--dim)]"
                  >
                    <span aria-hidden="true" className={dotCls}>
                      {active ? "▸" : "·"}
                    </span>
                    <span className={active || ok ? "text-[var(--fg)]" : ""}>
                      {src.label}
                    </span>
                  </span>
                );
              })}
            </div>

            <div className="pt-2 border-t border-[var(--line)] flex items-center justify-between text-[11px] text-[var(--dim)] tabular-nums">
              {lastResponse ? (
                <>
                  <span>última busca</span>
                  <span className="text-[var(--fg)]">
                    {lastResponse.approved.length} ok ·{" "}
                    {(lastResponse.elapsedMs / 1000).toFixed(1)}s
                  </span>
                </>
              ) : (
                <>
                  <span>armazenamento</span>
                  <span className="text-[var(--fg)]">sqlite local</span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Crisp Aligned 2-Column Shortcuts Footer (zero awkward wrapping) */}
      <div className="px-4 py-3.5 border-t border-[var(--line)] bg-[var(--bg-raised)]/40 space-y-2">
        <SectionDivider label="atalhos" />
        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px] text-[var(--dim)]">
          <div className="whitespace-nowrap">
            <span className="text-[var(--fg)] font-bold inline-block w-[3.2ch]">
              /
            </span>
            <span>buscar</span>
          </div>
          <div className="whitespace-nowrap">
            <span className="text-[var(--fg)] font-bold inline-block w-[3.5ch]">
              1 2
            </span>
            <span>abas</span>
          </div>
          <div className="whitespace-nowrap">
            <span className="text-[var(--fg)] font-bold inline-block w-[3.2ch]">
              j k
            </span>
            <span>mover</span>
          </div>
          <div className="whitespace-nowrap">
            <span className="text-[var(--fg)] font-bold inline-block w-[3.5ch]">
              x
            </span>
            <span>raio-x</span>
          </div>
          <div className="whitespace-nowrap">
            <span className="text-[var(--fg)] font-bold inline-block w-[3.2ch]">
              s
            </span>
            <span>estante</span>
          </div>
          <div className="whitespace-nowrap">
            <span className="text-[var(--fg)] font-bold inline-block w-[3.5ch]">
              esc
            </span>
            <span>fechar</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
