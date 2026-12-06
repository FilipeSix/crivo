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
    <aside className="w-48 shrink-0 border-r border-[var(--line)] bg-[var(--bg)] flex flex-col justify-between select-none">
      <div className="px-3.5 pt-4 pb-4 space-y-6">
        {/* Compact Terminal Header + Status */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[13px]">
            <span className="font-bold text-[var(--fg)]">crivo</span>
            <span className="inline-flex items-center gap-1 text-[12px] text-[var(--dim)]">
              <span
                className={
                  scanning ? "text-[var(--accent)]" : "text-[var(--dim)]"
                }
              >
                ●
              </span>
              <span>{scanning ? "buscando" : "pronto"}</span>
            </span>
          </div>
          <p className="text-[11px] text-[var(--dim)] leading-snug">
            curadoria · local &amp; gratuita
          </p>
        </div>

        {/* Navigation */}
        <nav aria-label="Navegação principal" className="space-y-1">
          <button
            type="button"
            onClick={() => onSelectView("radar")}
            className={`w-full flex items-center justify-between px-2 py-1.5 text-left text-[13px] transition-colors cursor-pointer ${
              activeView === "radar"
                ? "bg-[var(--bg-raised)] text-[var(--fg)] font-bold"
                : "text-[var(--dim)] hover:bg-[var(--bg-raised)] hover:text-[var(--fg)]"
            }`}
          >
            <span className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={
                  activeView === "radar"
                    ? "text-[var(--accent)]"
                    : "text-transparent"
                }
              >
                ▌
              </span>
              <span>~/radar</span>
            </span>
            <span className="text-[12px] text-[var(--dim)]">1</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectView("estante")}
            className={`w-full flex items-center justify-between px-2 py-1.5 text-left text-[13px] transition-colors cursor-pointer ${
              activeView === "estante"
                ? "bg-[var(--bg-raised)] text-[var(--fg)] font-bold"
                : "text-[var(--dim)] hover:bg-[var(--bg-raised)] hover:text-[var(--fg)]"
            }`}
          >
            <span className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={
                  activeView === "estante"
                    ? "text-[var(--accent)]"
                    : "text-transparent"
                }
              >
                ▌
              </span>
              <span>~/estante</span>
            </span>
            <span className="flex items-center gap-1.5 text-[12px]">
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
      <div className="px-3.5 py-3 border-t border-[var(--line)] text-[11px] text-[var(--dim)] leading-relaxed space-y-0.5">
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
