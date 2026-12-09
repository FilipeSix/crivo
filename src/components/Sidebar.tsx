import {
  Bookmark,
  BookOpen,
  Compass,
  Radio,
  SlidersHorizontal,
  Wrench,
} from "lucide-react";
import { useEffect, useState } from "react";
import type {
  AiProvider,
  CollectionSummary,
  SearchResponse,
  ShelfItem,
  TelemetryEvent,
} from "../types/crivo";
import { AsciiBar } from "./AsciiBar";
import { HarpySidebarIcon } from "./HarpyIcons";

export type ActiveView = "radar" | "estante" | "vigias" | "guia" | "oficina";

interface SidebarProps {
  activeView: ActiveView;
  onSelectView: (view: ActiveView) => void;
  shelfCount: number;
  scanning: boolean;
  watchUnreadCount?: number;
  watchScanning?: boolean;
  shelfItems?: ShelfItem[];
  collections?: CollectionSummary[];
  lastResponse?: SearchResponse | null;
  telemetryEvents?: TelemetryEvent[];
  aiProvider?: AiProvider;
  onOpenSettings?: () => void;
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

export function Sidebar({
  activeView,
  onSelectView,
  shelfCount,
  scanning,
  watchUnreadCount = 0,
  watchScanning = false,
  shelfItems = [],
  collections = [],
  lastResponse = null,
  telemetryEvents = [],
  aiProvider = "none",
  onOpenSettings,
}: SidebarProps) {
  const [spinFrame, setSpinFrame] = useState(0);

  useEffect(() => {
    if (!scanning && !watchScanning) return;
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const id = window.setInterval(() => setSpinFrame((f) => f + 1), 90);
    return () => window.clearInterval(id);
  }, [scanning, watchScanning]);

  const navRailY =
    activeView === "radar"
      ? 0
      : activeView === "estante"
        ? 40
        : activeView === "vigias"
          ? 80
          : activeView === "guia"
            ? 120
            : 160;
  const doneCount = shelfItems.filter((i) => i.status === "done").length;
  const studyingCount = shelfItems.filter((i) => i.status === "studying").length;
  const toStudyCount = Math.max(0, shelfItems.length - doneCount - studyingCount);

  const sourceState = new Map<string, TelemetryEvent["status"]>();
  for (const ev of telemetryEvents) {
    sourceState.set(ev.sourceId.toLowerCase(), ev.status);
  }

  return (
    <aside className="w-[248px] shrink-0 border-r border-[var(--line)] bg-[var(--bg-deep)] flex flex-col justify-between select-none relative z-[2]">
      <div className="flex-1 overflow-y-auto px-4 pt-5 pb-4">
        {/* Brand Header */}
        <div className="pb-5 border-b border-[var(--line)] flex items-center gap-3">
          <HarpySidebarIcon scanning={scanning} />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[17px] font-semibold text-[var(--fg)] leading-none tracking-[-0.01em]">
                Crivo
              </span>
              <span className="font-mono-tui text-[11px] text-[var(--muted)] tabular-nums">
                v0.1
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[12px] text-[var(--muted)]">
              <span
                className={
                  scanning
                    ? "font-mono-tui text-[var(--accent)]"
                    : "text-[var(--ok)] text-[9px] leading-none"
                }
              >
                {scanning ? BRAILLE[spinFrame % BRAILLE.length] : "●"}
              </span>
              <span className={scanning ? "text-[var(--accent)]" : ""}>
                {scanning ? "Varrendo fontes" : "Pronto · local"}
              </span>
            </div>
          </div>
        </div>

        {/* Navigation (unslop: 24px above label, 8px below, 36px rows, 4px gap) */}
        <div className="mt-6">
          <div className="mb-2 px-2 text-[12px] text-[var(--muted)]">
            Navegação
          </div>

          <nav aria-label="Navegação principal" className="relative space-y-1">
            {/* Smooth gliding champagne accent pill bar */}
            <span
              aria-hidden="true"
              style={{ transform: `translateY(${navRailY}px)` }}
              className="selection-rail-indicator pointer-events-none absolute left-0 top-2 z-10 w-[2px] h-5 rounded-full bg-[var(--accent)]"
            />

            <button
              type="button"
              onClick={() => onSelectView("radar")}
              className={`w-full h-9 flex items-center justify-between px-2.5 rounded-[8px] text-left text-[14px] transition-colors cursor-pointer ${
                activeView === "radar"
                  ? "bg-[var(--bg-raised)] text-[var(--fg)] font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                  : "text-[var(--dim)] hover:bg-[rgba(242,239,233,0.04)] hover:text-[var(--fg)]"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Compass
                  size={16}
                  strokeWidth={1.5}
                  className={
                    activeView === "radar"
                      ? "text-[var(--accent)]"
                      : "text-[var(--muted)]"
                  }
                />
                <span>Radar</span>
              </span>
              <kbd className="keycap">1</kbd>
            </button>

            <button
              type="button"
              onClick={() => onSelectView("estante")}
              className={`w-full h-9 flex items-center justify-between px-2.5 rounded-[8px] text-left text-[14px] transition-colors cursor-pointer ${
                activeView === "estante"
                  ? "bg-[var(--bg-raised)] text-[var(--fg)] font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                  : "text-[var(--dim)] hover:bg-[rgba(242,239,233,0.04)] hover:text-[var(--fg)]"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Bookmark
                  size={16}
                  strokeWidth={1.5}
                  className={
                    activeView === "estante"
                      ? "text-[var(--accent)]"
                      : "text-[var(--muted)]"
                  }
                />
                <span>Estante</span>
              </span>
              <span className="flex items-center gap-2">
                {shelfCount > 0 && (
                  <span className="font-mono-tui text-[12px] text-[var(--accent)] tabular-nums">
                    {shelfCount}
                  </span>
                )}
                <kbd className="keycap">2</kbd>
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSelectView("vigias")}
              className={`w-full h-9 flex items-center justify-between px-2.5 rounded-[8px] text-left text-[14px] transition-colors cursor-pointer ${
                activeView === "vigias"
                  ? "bg-[var(--bg-raised)] text-[var(--fg)] font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                  : "text-[var(--dim)] hover:bg-[rgba(242,239,233,0.04)] hover:text-[var(--fg)]"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Radio
                  size={16}
                  strokeWidth={1.5}
                  className={
                    activeView === "vigias"
                      ? "text-[var(--accent)]"
                      : "text-[var(--muted)]"
                  }
                />
                <span>Vigias</span>
              </span>
              <span className="flex items-center gap-2">
                {watchScanning ? (
                  <span
                    aria-label="Verificando vigias"
                    className="font-mono-tui text-[12px] text-[var(--accent)]"
                  >
                    {BRAILLE[spinFrame % BRAILLE.length]}
                  </span>
                ) : (
                  watchUnreadCount > 0 && (
                    <span className="font-mono-tui text-[12px] text-[var(--accent)] tabular-nums">
                      {watchUnreadCount}
                    </span>
                  )
                )}
                <kbd className="keycap">3</kbd>
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSelectView("guia")}
              className={`w-full h-9 flex items-center justify-between px-2.5 rounded-[8px] text-left text-[14px] transition-colors cursor-pointer ${
                activeView === "guia"
                  ? "bg-[var(--bg-raised)] text-[var(--fg)] font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                  : "text-[var(--dim)] hover:bg-[rgba(242,239,233,0.04)] hover:text-[var(--fg)]"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <BookOpen
                  size={16}
                  strokeWidth={1.5}
                  className={
                    activeView === "guia"
                      ? "text-[var(--accent)]"
                      : "text-[var(--muted)]"
                  }
                />
                <span>Guia</span>
              </span>
              <kbd className="keycap">4</kbd>
            </button>

            <button
              type="button"
              onClick={() => onSelectView("oficina")}
              className={`w-full h-9 flex items-center justify-between px-2.5 rounded-[8px] text-left text-[14px] transition-colors cursor-pointer ${
                activeView === "oficina"
                  ? "bg-[var(--bg-raised)] text-[var(--fg)] font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                  : "text-[var(--dim)] hover:bg-[rgba(242,239,233,0.04)] hover:text-[var(--fg)]"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Wrench
                  size={16}
                  strokeWidth={1.5}
                  className={
                    activeView === "oficina"
                      ? "text-[var(--accent)]"
                      : "text-[var(--muted)]"
                  }
                />
                <span>Oficina</span>
              </span>
              <kbd className="keycap">5</kbd>
            </button>
          </nav>
        </div>

        {/* Real Shelf Progress */}
        <div className="mt-6">
          <div className="mb-2 px-2 flex items-center justify-between text-[12px]">
            <span className="text-[var(--muted)]">Progresso</span>
            <span className="font-mono-tui text-[var(--dim)] tabular-nums">
              {doneCount}/{shelfCount}
            </span>
          </div>

          <div className="rounded-[10px] bg-[var(--bg-card)] border border-[var(--line)] p-3.5 space-y-3">
            <AsciiBar
              value={doneCount}
              max={Math.max(shelfCount, 1)}
              blocks={14}
              showPercent={false}
              animate={false}
            />

            {shelfCount > 0 ? (
              <>
                <div className="pt-2.5 border-t border-[var(--line)] grid grid-cols-3 gap-2 text-[12px] tabular-nums">
                  <div>
                    <div className="font-mono-tui text-[14px] font-medium text-[var(--fg)]">
                      {toStudyCount}
                    </div>
                    <div className="text-[11px] text-[var(--muted)]">Fila</div>
                  </div>
                  <div>
                    <div className="font-mono-tui text-[14px] font-medium text-[var(--accent)]">
                      {studyingCount}
                    </div>
                    <div className="text-[11px] text-[var(--muted)]">Lendo</div>
                  </div>
                  <div>
                    <div className="font-mono-tui text-[14px] font-medium text-[var(--ok)]">
                      {doneCount}
                    </div>
                    <div className="text-[11px] text-[var(--muted)]">Feitos</div>
                  </div>
                </div>

                {collections.length > 0 && (
                  <div className="pt-2.5 border-t border-[var(--line)] space-y-1">
                    {collections.slice(0, 3).map((col) => (
                      <button
                        key={col.name}
                        type="button"
                        onClick={() => onSelectView("estante")}
                        className="w-full h-7 px-1.5 -mx-1.5 rounded-[6px] flex items-center justify-between gap-2 text-left text-[12px] text-[var(--dim)] hover:bg-[rgba(242,239,233,0.04)] hover:text-[var(--fg)] cursor-pointer transition-colors"
                      >
                        <span className="font-mono-tui truncate">
                          #{col.name}
                        </span>
                        <span className="font-mono-tui tabular-nums shrink-0 text-[var(--muted)]">
                          {col.done}/{col.total}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="text-[12px] text-[var(--muted)] leading-relaxed">
                Salve materiais do Radar com{" "}
                <kbd className="keycap mx-0.5">s</kbd> para acompanhar aqui
              </p>
            )}
          </div>
        </div>

        {/* Quiet Local Engine Status */}
        <div className="mt-6">
          <div className="mb-2 px-2 flex items-center justify-between text-[12px]">
            <span className="text-[var(--muted)]">Fontes locais</span>
            <span className="font-mono-tui text-[11px] text-[var(--muted)] tabular-nums">
              {lastResponse
                ? `${lastResponse.approved.length} ok · ${(
                    lastResponse.elapsedMs / 1000
                  ).toFixed(1)}s`
                : "sqlite"}
            </span>
          </div>

          <div className="px-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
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
                  className="font-mono-tui inline-flex items-center gap-1.5 text-[11px] text-[var(--muted)]"
                >
                  <span aria-hidden="true" className={dotCls}>
                    ●
                  </span>
                  <span className={active || ok ? "text-[var(--fg)]" : ""}>
                    {src.label}
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      </div>

      {/* Crisp Keycaps Shortcuts & Settings Footer */}
      <div className="px-4 py-3.5 border-t border-[var(--line)] space-y-3">
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Configurações"
            className="w-full h-8 px-2.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-card)] hover:border-[var(--line-strong)] hover:bg-[var(--bg-raised)] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 text-[12px] text-[var(--dim)]">
              <SlidersHorizontal
                size={13}
                strokeWidth={1.6}
                className={
                  aiProvider !== "none"
                    ? "text-[var(--accent)]"
                    : "text-[var(--muted)]"
                }
              />
              <span>Configurações</span>
            </span>
            <span className="font-mono-tui text-[10px] text-[var(--muted)] truncate">
              {aiProvider === "ollama"
                ? "IA: Ollama"
                : aiProvider === "gemini"
                  ? "IA: Gemini"
                  : aiProvider === "openaiCompatible"
                    ? "IA: API"
                    : "IA: copiar prompt"}
            </span>
          </button>
        )}

        <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[12px] text-[var(--muted)]">
          <div className="flex items-center gap-2 whitespace-nowrap">
            <kbd className="keycap">/</kbd>
            <span>Buscar</span>
          </div>
          <div className="flex items-center gap-2 whitespace-nowrap">
            <kbd className="keycap">j k</kbd>
            <span>Navegar</span>
          </div>
          <div className="flex items-center gap-2 whitespace-nowrap">
            <kbd className="keycap">s</kbd>
            <span>Estante</span>
          </div>
          <div className="flex items-center gap-2 whitespace-nowrap">
            <kbd className="keycap">x</kbd>
            <span>Raio-X</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
