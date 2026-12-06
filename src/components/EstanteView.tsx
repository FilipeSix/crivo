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
  { id: "all", label: "Todos" },
  { id: "toStudy", label: "Para estudar" },
  { id: "studying", label: "Estudando" },
  { id: "done", label: "Concluído" },
];

function statusBadge(status: ShelfStatus): { label: string; cls: string } {
  switch (status) {
    case "done":
      return {
        label: "Concluído",
        cls: "border-[#34D399]/35 bg-[#34D399]/10 text-[#34D399]",
      };
    case "studying":
      return {
        label: "Estudando",
        cls: "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#F59E0B]",
      };
    default:
      return {
        label: "Para estudar",
        cls: "border-[#38BDF8]/35 bg-[#38BDF8]/10 text-[#38BDF8]",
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
  const [selectedCollection, setSelectedCollection] = useState<string | null>(
    null
  );
  const [selectedStatus, setSelectedStatus] = useState<ShelfStatus | "all">(
    "all"
  );
  const [localQuery, setLocalQuery] = useState("");

  const filtered = useMemo(() => {
    const q = localQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedCollection && item.collection !== selectedCollection)
        return false;
      if (selectedStatus !== "all" && item.status !== selectedStatus)
        return false;
      if (q) {
        const hay = `${item.card.title} ${item.collection} ${item.notes} ${
          item.aiVerdict ?? ""
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, selectedCollection, selectedStatus, localQuery]);

  return (
    <div className="space-y-6 pb-16">
      {/* Command Header */}
      <div className="crivo-command-box overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2 border-b border-white/[0.06] text-[11px]">
          <div className="flex items-center gap-2 font-mono-tui">
            <span className="text-[#34D399]">crivo://estante</span>
            <span className="text-[#5C6573]">·</span>
            <span className="text-[#9BA3B0]">
              biblioteca local SQLite · {items.length}{" "}
              {items.length === 1 ? "salvo" : "salvos"}
            </span>
          </div>
        </div>

        <div className="p-4 space-y-3">
          {/* Instant local search */}
          <div className="flex items-center gap-2.5 bg-[#080A0D] border border-white/[0.07] focus-within:border-[#34D399]/45 rounded-lg px-3.5 py-2.5 text-xs">
            <span className="font-mono-tui text-[#34D399] font-bold">/</span>
            <input
              type="text"
              value={localQuery}
              onChange={(e) => setLocalQuery(e.target.value)}
              placeholder="Filtrar na estante por título, assunto, anotação ou veredito..."
              className="w-full bg-transparent text-xs text-[#EEF2F6] placeholder-[#5C6573] font-prose focus:outline-none"
            />
          </div>

          {/* Clean Segmented Status Filter Tabs */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div
              role="group"
              aria-label="Filtrar por status"
              className="inline-flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-[#080A0D] border border-white/[0.06]"
            >
              {STATUS_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedStatus(tab.id)}
                  className={`px-3 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                    selectedStatus === tab.id
                      ? "bg-[#171E28] text-[#34D399]"
                      : "text-[#9BA3B0] hover:text-[#EEF2F6]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Collections Progress Strip */}
      {collections.length > 0 && (
        <section
          aria-label="Coleções"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
        >
          <button
            type="button"
            onClick={() => setSelectedCollection(null)}
            className={`p-4 rounded-xl text-left border transition-colors cursor-pointer space-y-1.5 ${
              selectedCollection === null
                ? "border-[#34D399]/45 bg-[#34D399]/8"
                : "border-white/[0.07] bg-[#0E1217] hover:border-white/[0.14]"
            }`}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#EEF2F6] font-prose">
                Todas as coleções
              </span>
              <span className="font-mono-tui text-[#34D399] tabular-nums">
                {items.length}
              </span>
            </div>
            <div className="text-[11px] text-[#9BA3B0] font-prose">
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
                className={`p-4 rounded-xl text-left border transition-colors cursor-pointer space-y-2 ${
                  active
                    ? "border-[#34D399]/45 bg-[#34D399]/8"
                    : "border-white/[0.07] bg-[#0E1217] hover:border-white/[0.14]"
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#EEF2F6] truncate font-prose">
                    #{col.name}
                  </span>
                  <span className="font-mono-tui text-[#34D399] tabular-nums">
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
        <div className="tui-panel p-10 text-center text-xs text-[#9BA3B0] space-y-2">
          <div className="font-mono-tui text-[#5C6573]">
            [ESTANTE VAZIA PARA ESTE FILTRO]
          </div>
          <p className="font-prose">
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
                className="tui-panel p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:border-white/[0.16] transition-colors"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span
                      className={`px-2 py-0.5 rounded-md border font-medium ${st.cls}`}
                    >
                      {st.label}
                    </span>
                    <span className="font-mono-tui text-[#C8D0DC]">
                      #{item.collection}
                    </span>
                    <span className="text-[#5C6573]">·</span>
                    <span className="text-[#9BA3B0] font-prose">
                      {item.card.sourceLabel} · {item.card.language} ·{" "}
                      {item.card.estimatedLabel}
                    </span>
                    <span className="font-mono-tui text-[#34D399] font-semibold tabular-nums">
                      {item.card.score}/100
                    </span>
                    {item.aiVerdict && (
                      <span className="px-2 py-0.5 rounded-md border border-[#34D399]/30 bg-[#34D399]/8 font-mono-tui text-[10px] text-[#34D399]">
                        ⚡ IA salva
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenItem(item)}
                    className="block text-left text-[15px] font-semibold text-[#EEF2F6] hover:text-[#34D399] transition-colors cursor-pointer font-prose"
                  >
                    {item.card.title}
                  </button>

                  {item.notes && (
                    <p className="text-xs text-[#9BA3B0] font-prose line-clamp-1">
                      Nota: {item.notes}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
                  <select
                    aria-label={`Status de ${item.card.title}`}
                    value={item.status}
                    onChange={(e) =>
                      onStatusChange(item.id, e.target.value as ShelfStatus)
                    }
                    className="rounded-lg bg-[#080A0D] border border-white/[0.08] px-2.5 py-1.5 text-[11px] text-[#C8D0DC] focus:border-[#34D399]/50 focus:outline-none cursor-pointer"
                  >
                    <option value="toStudy" className="bg-[#0E1217]">
                      Para estudar
                    </option>
                    <option value="studying" className="bg-[#0E1217]">
                      Estudando
                    </option>
                    <option value="done" className="bg-[#0E1217]">
                      Concluído
                    </option>
                  </select>

                  <button
                    type="button"
                    onClick={() => onOpenItem(item)}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] border border-white/[0.08] bg-white/[0.02] text-[#EEF2F6] hover:border-[#34D399]/40 hover:text-[#34D399] transition-colors cursor-pointer"
                  >
                    Raio-X
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenExternal(item.url)}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] border border-white/[0.08] bg-white/[0.02] text-[#9BA3B0] hover:border-[#38BDF8]/40 hover:text-[#38BDF8] transition-colors cursor-pointer"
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
