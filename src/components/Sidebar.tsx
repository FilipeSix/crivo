import { SIDEBAR_HARPY_HEAD } from "../lib/harpyArt";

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
  const navRailY = activeView === "radar" ? 0 : 40;

  return (
    <aside className="w-52 shrink-0 border-r border-[var(--line)] bg-[var(--bg)] flex flex-col justify-between select-none relative z-[2]">
      <div className="px-4 pt-5 pb-4 space-y-6">
        {/* Compact Terminal Logo + Static ASCII Cat + Status */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="space-y-1.5">
              <div className="text-[17px] font-bold text-[var(--fg)] leading-none tracking-tight">
                crivo
              </div>
              <div className="inline-flex items-center gap-1.5 text-[13px] text-[var(--dim)]">
                <span
                  className={
                    scanning ? "text-[var(--accent)]" : "text-[var(--dim)]"
                  }
                >
                  ●
                </span>
                <span>{scanning ? "buscando" : "pronto"}</span>
              </div>
            </div>
            <pre
              aria-hidden="true"
              data-testid="sidebar-harpy-head"
              className="m-0 text-[11px] leading-[1.15] text-[var(--dim)] select-none shrink-0 whitespace-pre"
            >
              {SIDEBAR_HARPY_HEAD}
            </pre>
          </div>
        </div>

        {/* Navigation with smooth gliding ▌ indicator */}
        <nav aria-label="Navegação principal" className="relative space-y-1">
          <span
            aria-hidden="true"
            style={{ transform: `translateY(${navRailY}px)` }}
            className="selection-rail-indicator pointer-events-none absolute left-2 top-2 z-10 text-[14px] leading-[20px] font-bold text-[var(--accent)]"
          >
            ▌
          </span>

          <button
            type="button"
            onClick={() => onSelectView("radar")}
            className={`w-full h-9 flex items-center justify-between px-2 text-left text-[14px] transition-colors cursor-pointer ${
              activeView === "radar"
                ? "bg-[var(--bg-raised)] text-[var(--fg)] font-bold"
                : "text-[var(--dim)] hover:bg-[var(--bg-raised)] hover:text-[var(--fg)]"
            }`}
          >
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="text-transparent">
                ▌
              </span>
              <span>~/radar</span>
            </span>
            <span className="text-[13px] text-[var(--dim)]">1</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectView("estante")}
            className={`w-full h-9 flex items-center justify-between px-2 text-left text-[14px] transition-colors cursor-pointer ${
              activeView === "estante"
                ? "bg-[var(--bg-raised)] text-[var(--fg)] font-bold"
                : "text-[var(--dim)] hover:bg-[var(--bg-raised)] hover:text-[var(--fg)]"
            }`}
          >
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="text-transparent">
                ▌
              </span>
              <span>~/estante</span>
            </span>
            <span className="flex items-center gap-1.5 text-[13px]">
              {shelfCount > 0 && (
                <span className="text-[var(--accent)] tabular-nums">
                  ({shelfCount})
                </span>
              )}
              <span className="text-[var(--dim)]">2</span>
            </span>
          </button>
        </nav>
      </div>

      {/* Plain Text Footer Shortcuts */}
      <div className="px-4 py-3.5 border-t border-[var(--line)] text-[13px] text-[var(--dim)] leading-relaxed space-y-1">
        <div>
          <span className="text-[var(--fg)]">/</span> buscar{"  "}
          <span className="text-[var(--fg)]">1 2</span> abas
        </div>
        <div>
          <span className="text-[var(--fg)]">j k</span> mover{"  "}
          <span className="text-[var(--fg)]">x</span> raio-x
        </div>
        <div>
          <span className="text-[var(--fg)]">s</span> estante{"  "}
          <span className="text-[var(--fg)]">esc</span> fechar
        </div>
      </div>
    </aside>
  );
}
