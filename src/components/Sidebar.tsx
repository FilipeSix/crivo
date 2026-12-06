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
    <aside className="w-60 shrink-0 border-r border-[#242B35] bg-[#0B0E11] flex flex-col justify-between select-none">
      <div className="p-4 space-y-6">
        {/* ASCII Terminal Header */}
        <div className="border border-[#242B35] bg-[#101419] p-3">
          <div className="flex items-center justify-between text-[10px] text-[#8B949E] mb-1.5">
            <span>SYS::LOCAL</span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  scanning ? "bg-[#34D399] animate-pulse-emerald" : "bg-[#34D399]/70"
                }`}
              />
              {scanning ? "SCAN" : "IDLE"}
            </span>
          </div>
          <pre className="text-[11px] leading-[1.1] text-[#34D399] font-bold tracking-tight">
{`┌──────────────┐
│  > CRIVO_v1  │
└──────────────┘`}
          </pre>
          <p className="mt-2 text-[11px] text-[#8B949E] leading-relaxed">
            Filtro determinístico de materiais de estudo · Rust + Tauri
          </p>
        </div>

        {/* Navigation */}
        <nav aria-label="Navegação principal" className="space-y-1.5">
          <div className="px-2 text-[10px] uppercase tracking-widest text-[#6E7681] mb-2">
            ── MÓDULOS
          </div>

          <button
            type="button"
            onClick={() => onSelectView("radar")}
            className={`w-full flex items-center justify-between px-3 py-2.5 text-left text-xs border transition-colors cursor-pointer ${
              activeView === "radar"
                ? "border-[#34D399]/50 bg-[#34D399]/10 text-[#E6EDF3]"
                : "border-transparent text-[#8B949E] hover:border-[#242B35] hover:bg-[#111418] hover:text-[#E6EDF3]"
            }`}
          >
            <span className="flex items-center gap-2">
              <span className="text-[#34D399]">{activeView === "radar" ? "▸" : " "}</span>
              <span>01 // RADAR</span>
            </span>
            <kbd className="text-[10px] px-1.5 py-0.5 bg-[#0A0C0E] border border-[#242B35] text-[#6E7681]">
              1
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => onSelectView("estante")}
            className={`w-full flex items-center justify-between px-3 py-2.5 text-left text-xs border transition-colors cursor-pointer ${
              activeView === "estante"
                ? "border-[#34D399]/50 bg-[#34D399]/10 text-[#E6EDF3]"
                : "border-transparent text-[#8B949E] hover:border-[#242B35] hover:bg-[#111418] hover:text-[#E6EDF3]"
            }`}
          >
            <span className="flex items-center gap-2">
              <span className="text-[#34D399]">{activeView === "estante" ? "▸" : " "}</span>
              <span>02 // ESTANTE</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="text-[11px] text-[#34D399]">[{shelfCount}]</span>
              <kbd className="text-[10px] px-1.5 py-0.5 bg-[#0A0C0E] border border-[#242B35] text-[#6E7681]">
                2
              </kbd>
            </span>
          </button>
        </nav>
      </div>

      {/* Footer Shortcuts */}
      <div className="p-4 border-t border-[#1D232C] text-[11px] text-[#6E7681] space-y-1.5">
        <div className="text-[10px] uppercase tracking-widest text-[#4B5563]">
          ATALHOS CLI
        </div>
        <div className="flex justify-between">
          <span>Focar busca</span>
          <kbd className="px-1.5 bg-[#111418] border border-[#242B35] text-[#8B949E]">/</kbd>
        </div>
        <div className="flex justify-between">
          <span>Radar / Estante</span>
          <kbd className="px-1.5 bg-[#111418] border border-[#242B35] text-[#8B949E]">1 / 2</kbd>
        </div>
        <div className="flex justify-between">
          <span>Fechar gaveta</span>
          <kbd className="px-1.5 bg-[#111418] border border-[#242B35] text-[#8B949E]">Esc</kbd>
        </div>
      </div>
    </aside>
  );
}
