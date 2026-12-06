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
    <aside className="w-56 shrink-0 border-r border-[var(--line)] bg-[var(--bg)] flex flex-col justify-between select-none">
      <div className="px-4 pt-5 pb-4 space-y-6">
        {/* Wordmark + Status */}
        <div className="space-y-2.5 px-1">
          <div className="flex items-center justify-between text-[12px]">
            <span className="text-[var(--dim)]">crivo</span>
            <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--dim)]">
              <span
                className={
                  scanning ? "text-[var(--accent)]" : "text-[var(--dim)]"
                }
              >
                ●
              </span>
              {scanning ? "buscando" : "pronto"}
            </span>
          </div>

          <pre
            aria-label="Crivo"
            className="text-[11px] leading-[1.12] text-[var(--accent)]"
          >
{`┌─┐┬─┐┬┬  ┬┌─┐
│  ├┬┘│└┐┌┘│ │
└─┘┴└─┴ └┘ └─┘`}
          </pre>
          <p className="text-[12px] text-[var(--dim)] leading-snug">
            curadoria de estudos · local &amp; gratuita
          </p>
        </div>

        {/* Navigation */}
        <nav aria-label="Navegação principal" className="space-y-1">
          <div className="px-2 pb-1 text-[12px] text-[var(--dim)]">
            navegação
          </div>

          <button
            type="button"
            onClick={() => onSelectView("radar")}
            className={`relative w-full flex items-center justify-between px-2.5 py-2 text-left text-[13px] border transition-colors cursor-pointer ${
              activeView === "radar"
                ? "bg-[var(--bg-raised)] border-[var(--line)] text-[var(--fg)] font-bold"
                : "border-transparent text-[var(--dim)] hover:bg-[var(--bg-raised)] hover:text-[var(--fg)]"
            }`}
          >
            <span className="flex items-center gap-2">
              <span
                className={
                  activeView === "radar"
                    ? "text-[var(--accent)]"
                    : "text-[var(--dim)]"
                }
              >
                {activeView === "radar" ? "▌" : " "}
              </span>
              <span>~/radar</span>
            </span>
            <kbd className="text-[12px] text-[var(--dim)]">1</kbd>
          </button>

          <button
            type="button"
            onClick={() => onSelectView("estante")}
            className={`relative w-full flex items-center justify-between px-2.5 py-2 text-left text-[13px] border transition-colors cursor-pointer ${
              activeView === "estante"
                ? "bg-[var(--bg-raised)] border-[var(--line)] text-[var(--fg)] font-bold"
                : "border-transparent text-[var(--dim)] hover:bg-[var(--bg-raised)] hover:text-[var(--fg)]"
            }`}
          >
            <span className="flex items-center gap-2">
              <span
                className={
                  activeView === "estante"
                    ? "text-[var(--accent)]"
                    : "text-[var(--dim)]"
                }
              >
                {activeView === "estante" ? "▌" : " "}
              </span>
              <span>~/estante</span>
            </span>
            <span className="flex items-center gap-2">
              {shelfCount > 0 && (
                <span className="text-[12px] text-[var(--accent)] tabular-nums">
                  {shelfCount}
                </span>
              )}
              <kbd className="text-[12px] text-[var(--dim)]">2</kbd>
            </span>
          </button>
        </nav>
      </div>

      {/* Footer Keymap */}
      <div className="px-4 py-3.5 border-t border-[var(--line)] text-[12px] text-[var(--dim)] space-y-1">
        <div>
          <span className="text-[var(--fg)]">/</span> buscar
        </div>
        <div>
          <span className="text-[var(--fg)]">1 2</span> abas
        </div>
        <div>
          <span className="text-[var(--fg)]">esc</span> fechar
        </div>
      </div>
    </aside>
  );
}
