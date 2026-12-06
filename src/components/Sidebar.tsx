export type ActiveView = "radar" | "estante";

interface SidebarProps {
  activeView: ActiveView;
  onSelectView: (view: ActiveView) => void;
  shelfCount: number;
  scanning: boolean;
}

export function Sidebar({
  activeView,
  onSelectView,
  shelfCount,
  scanning,
}: SidebarProps) {
  return (
    <aside className="w-56 shrink-0 border-r border-white/[0.07] bg-[#0A0D11]/95 flex flex-col justify-between select-none">
      <div className="px-4 pt-5 pb-4 space-y-7">
        {/* Minimal ASCII Wordmark + Live Status Pill */}
        <div className="space-y-3 px-1">
          <div className="flex items-center justify-between">
            <span className="font-mono-tui text-[10px] tracking-[0.18em] text-[#5C6573]">
              CRIVO // TUI
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono-tui border ${
                scanning
                  ? "border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]"
                  : "border-white/[0.08] bg-white/[0.03] text-[#9BA3B0]"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  scanning
                    ? "bg-[#34D399] animate-pulse-emerald"
                    : "bg-[#34D399]/75"
                }`}
              />
              {scanning ? "SCAN" : "READY"}
            </span>
          </div>

          <pre
            aria-label="Crivo"
            className="font-mono-tui text-[10.5px] leading-[1.12] text-[#34D399] tracking-tight"
          >
{`┌─┐┬─┐┬┬  ┬┌─┐
│  ├┬┘│└┐┌┘│ │
└─┘┴└─┴ └┘ └─┘`}
          </pre>
          <p className="text-[11px] text-[#5C6573] font-prose leading-snug">
            Curadoria determinística de estudos · local &amp; gratuita
          </p>
        </div>

        {/* Navigation */}
        <nav aria-label="Navegação principal" className="space-y-1">
          <div className="px-2.5 pb-1.5 font-mono-tui text-[10px] uppercase tracking-[0.16em] text-[#5C6573]">
            Workspace
          </div>

          <button
            type="button"
            onClick={() => onSelectView("radar")}
            className={`group relative w-full flex items-center justify-between px-3 py-2 rounded-lg text-left text-[13px] transition-colors cursor-pointer ${
              activeView === "radar"
                ? "bg-[#34D399]/10 text-[#EEF2F6] font-medium"
                : "text-[#9BA3B0] hover:bg-white/[0.04] hover:text-[#EEF2F6]"
            }`}
          >
            {activeView === "radar" && (
              <span
                aria-hidden="true"
                className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-full bg-[#34D399]"
              />
            )}
            <span className="flex items-center gap-2.5">
              <span
                className={`font-mono-tui text-xs ${
                  activeView === "radar"
                    ? "text-[#34D399]"
                    : "text-[#5C6573] group-hover:text-[#9BA3B0]"
                }`}
              >
                ◈
              </span>
              <span>Radar</span>
            </span>
            <kbd className="font-mono-tui text-[10px] px-1.5 py-0.5 rounded bg-white/[0.04] text-[#5C6573]">
              1
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => onSelectView("estante")}
            className={`group relative w-full flex items-center justify-between px-3 py-2 rounded-lg text-left text-[13px] transition-colors cursor-pointer ${
              activeView === "estante"
                ? "bg-[#34D399]/10 text-[#EEF2F6] font-medium"
                : "text-[#9BA3B0] hover:bg-white/[0.04] hover:text-[#EEF2F6]"
            }`}
          >
            {activeView === "estante" && (
              <span
                aria-hidden="true"
                className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-full bg-[#34D399]"
              />
            )}
            <span className="flex items-center gap-2.5">
              <span
                className={`font-mono-tui text-xs ${
                  activeView === "estante"
                    ? "text-[#34D399]"
                    : "text-[#5C6573] group-hover:text-[#9BA3B0]"
                }`}
              >
                ▤
              </span>
              <span>Estante</span>
            </span>
            <span className="flex items-center gap-1.5">
              {shelfCount > 0 && (
                <span className="font-mono-tui text-[11px] px-1.5 py-0.2 rounded-full bg-[#34D399]/12 text-[#34D399] tabular-nums">
                  {shelfCount}
                </span>
              )}
              <kbd className="font-mono-tui text-[10px] px-1.5 py-0.5 rounded bg-white/[0.04] text-[#5C6573]">
                2
              </kbd>
            </span>
          </button>
        </nav>
      </div>

      {/* Subtle Footer Keymap */}
      <div className="px-4 py-4 border-t border-white/[0.06] text-[11px] text-[#5C6573] space-y-2">
        <div className="font-mono-tui text-[10px] uppercase tracking-[0.15em] text-[#5C6573]/80">
          Atalhos
        </div>
        <div className="flex items-center justify-between font-prose">
          <span>Buscar</span>
          <kbd className="font-mono-tui text-[10px] px-1.5 py-0.5 rounded bg-white/[0.04] border border-white/[0.07] text-[#9BA3B0]">
            /
          </kbd>
        </div>
        <div className="flex items-center justify-between font-prose">
          <span>Alternar abas</span>
          <kbd className="font-mono-tui text-[10px] px-1.5 py-0.5 rounded bg-white/[0.04] border border-white/[0.07] text-[#9BA3B0]">
            1 · 2
          </kbd>
        </div>
        <div className="flex items-center justify-between font-prose">
          <span>Fechar painel</span>
          <kbd className="font-mono-tui text-[10px] px-1.5 py-0.5 rounded bg-white/[0.04] border border-white/[0.07] text-[#9BA3B0]">
            Esc
          </kbd>
        </div>
      </div>
    </aside>
  );
}
