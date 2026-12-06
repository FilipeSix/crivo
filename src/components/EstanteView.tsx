import { useMemo, useState } from "react";
import type {
  CollectionSummary,
  ShelfItem,
  ShelfStatus,
} from "../types/crivo";
import { AsciiBar } from "./AsciiBar";

interface EstanteViewProps {
  items: ShelfItem[];
  collections: CollectionSummary[];
  onOpenItem: (item: ShelfItem) => void;
  onStatusChange: (id: string, status: ShelfStatus) => void;
  onOpenExternal: (url: string) => void;
}

const STATUS_TABS: { id: ShelfStatus | "all"; label: string }[] = [
  { id: "all", label: "TODOS" },
  { id: "toStudy", label: "PARA ESTUDAR" },
  { id: "studying", label: "ESTUDANDO" },
  { id: "done", label: "CONCLUÍDO" },
];

function statusBadge(status: ShelfStatus): { label: string; cls: string } {
  switch (status) {
    case "done":
      return {
        label: "CONCLUÍDO",
        cls: "border-[#34D399]/60 bg-[#34D399]/15 text-[#34D399]",
      };
    case "studying":
      return {
        label: "ESTUDANDO",
        cls: "border-[#F59E0B]/60 bg-[#F59E0B]/15 text-[#F59E0B]",
      };
    default:
      return {
        label: "PARA ESTUDAR",
        cls: "border-[#38BDF8]/50 bg-[#38BDF8]/10 text-[#38BDF8]",
      };
  }
}

export function EstanteView({
  items,
  collections,
  onOpenItem,
  onStatusChange,
  onOpenExternal,
}: EstanteViewProps) {
  const [selectedCollection, setSelectedCollection] = useState<string | null>(null);
  const [selectedStatus, setSelectedStatus] = useState<ShelfStatus | "all">("all");
  const [localQuery, setLocalQuery] = useState("");

  const filtered = useMemo(() => {
    const q = localQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedCollection && item.collection !== selectedCollection) return false;
      if (selectedStatus !== "all" && item.status !== selectedStatus) return false;
      if (q) {
        const hay = `${item.card.title} ${item.collection} ${item.notes} ${item.aiVerdict ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, selectedCollection, selectedStatus, localQuery]);

  return (
    <div className="space-y-5 pb-16">
      {/* Header Bar */}
      <div className="tui-panel">
        <div className="flex items-center justify-between px-4 py-2 border-b border-[#242B35] bg-[#0D1014] text-[11px] text-[#8B949E]">
          <div className="flex items-center gap-2">
            <span className="text-[#34D399]">┌─</span>
            <span className="text-[#E6EDF3] font-semibold">crivo://estante</span>
            <span className="text-[#4B5563]">::</span>
            <span>biblioteca local SQLite · {items.length} salvos</span>
          </div>
        </div>

        <div className="p-4 space-y-3">
          {/* Instant local search */}
          <div className="flex items-center gap-2.5 bg-[#0A0C0E] border border-[#242B35] focus-within:border-[#34D399]/70 px-3 py-2 text-xs">
            <span className="text-[#34D399] font-bold">/</span>
            <input
              type="text"
              value={localQuery}
              onChange={(e) => setLocalQuery(e.target.value)}
              placeholder="Filtrar na sua estante por título, assunto, anotação ou veredito..."
              className="w-full bg-transparent text-xs text-[#E6EDF3] placeholder-[#525D6B] focus:outline-none"
            />
          </div>

          {/* Status Filter Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-[#6E7681] mr-1">STATUS:</span>
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedStatus(tab.id)}
                className={`px-2 py-0.5 border cursor-pointer transition-colors ${
                  selectedStatus === tab.id
                    ? "border-[#34D399] bg-[#34D399]/15 text-[#34D399] font-bold"
                    : "border-[#242B35] text-[#8B949E] hover:text-[#E6EDF3]"
                }`}
              >
                [{tab.label}]
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Collections Progress Strip */}
      {collections.length > 0 && (
        <section aria-label="Coleções" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setSelectedCollection(null)}
            className={`p-3 text-left border transition-colors cursor-pointer ${
              selectedCollection === null
                ? "border-[#34D399] bg-[#34D399]/10"
                : "border-[#242B35] bg-[#111418] hover:border-[#34D399]/40"
            }`}
          >
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="font-bold text-[#E6EDF3]">TODAS AS COLEÇÕES</span>
              <span className="text-[#34D399]">{items.length}</span>
            </div>
            <div className="text-[11px] text-[#6E7681]">
              {items.filter((i) => i.status === "done").length} concluídos ·{" "}
              {items.filter((i) => i.status === "studying").length} em andamento
            </div>
          </button>

          {collections.map((col) => {
            const active = selectedCollection === col.name;
            return (
              <button
                key={col.name}
                type="button"
                onClick={() => setSelectedCollection(active ? null : col.name)}
                className={`p-3 text-left border transition-colors cursor-pointer space-y-1.5 ${
                  active
                    ? "border-[#34D399] bg-[#34D399]/10"
                    : "border-[#242B35] bg-[#111418] hover:border-[#34D399]/40"
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#E6EDF3] truncate">{col.name}</span>
                  <span className="text-[#34D399] tabular-nums">
                    {col.done}/{col.total}
                  </span>
                </div>
                <AsciiBar
                  value={col.done}
                  max={col.total}
                  blocks={10}
                  showPercent={false}
                  tone="emerald"
                />
              </button>
            );
          })}
        </section>
      )}

      {/* Items List */}
      {filtered.length === 0 ? (
        <div className="tui-panel p-8 text-center text-xs text-[#8B949E] space-y-2">
          <div className="text-[#6E7681]">[ESTANTE VAZIA PARA ESTE FILTRO]</div>
          <p>
            Salve materiais direto do Radar ou cole um veredito de IA para vê-los organizados aqui.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const st = statusBadge(item.status);
            return (
              <article
                key={item.id}
                className="tui-panel p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:border-[#34D399]/45 transition-colors"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-[10px]">
                    <span className={`px-1.5 py-0.5 border font-bold ${st.cls}`}>
                      {st.label}
                    </span>
                    <span className="px-1.5 py-0.5 border border-[#242B35] text-[#C9D1D9]">
                      #{item.collection}
                    </span>
                    <span className="text-[#8B949E]">
                      {item.card.sourceLabel} · {item.card.language} · {item.card.estimatedLabel}
                    </span>
                    <span className="text-[#34D399] font-bold">
                      {item.card.score}/100
                    </span>
                    {item.aiVerdict && (
                      <span className="px-1.5 py-0.5 border border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]">
                        ⚡ IA SALVA
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenItem(item)}
                    className="block text-left text-sm font-semibold text-[#E6EDF3] hover:text-[#34D399] cursor-pointer"
                  >
                    {item.card.title}
                  </button>

                  {item.notes && (
                    <p className="text-xs text-[#8B949E] font-prose line-clamp-1">
                      Nota: {item.notes}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 text-[11px]">
                  <select
                    aria-label={`Status de ${item.card.title}`}
                    value={item.status}
                    onChange={(e) =>
                      onStatusChange(item.id, e.target.value as ShelfStatus)
                    }
                    className="bg-[#0A0C0E] border border-[#242B35] px-2 py-1 text-[#C9D1D9] focus:border-[#34D399] focus:outline-none cursor-pointer"
                  >
                    <option value="toStudy">Para estudar</option>
                    <option value="studying">Estudando</option>
                    <option value="done">Concluído</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => onOpenItem(item)}
                    className="px-2.5 py-1 border border-[#242B35] text-[#34D399] hover:border-[#34D399] cursor-pointer"
                  >
                    Raio-X
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenExternal(item.url)}
                    className="px-2.5 py-1 border border-[#242B35] text-[#C9D1D9] hover:border-[#38BDF8] hover:text-[#38BDF8] cursor-pointer"
                  >
                    Abrir ↗
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
