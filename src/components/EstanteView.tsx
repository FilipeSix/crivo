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

function statusLabel(status: ShelfStatus): { label: string; cls: string } {
  switch (status) {
    case "done":
      return { label: "concluído", cls: "text-[var(--ok)]" };
    case "studying":
      return { label: "estudando", cls: "text-[var(--warn)]" };
    default:
      return { label: "para estudar", cls: "text-[var(--dim)]" };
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
    <div className="space-y-5 pb-16">
      <div className="crivo-command-box overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2 border-b border-[var(--line)] text-[12px]">
          <div className="flex items-center gap-2">
            <span className="text-[var(--accent)]">~/estante</span>
            <span className="text-[var(--dim)]">·</span>
            <span className="text-[var(--dim)]">
              sqlite local · {items.length}{" "}
              {items.length === 1 ? "salvo" : "salvos"}
            </span>
          </div>
        </div>

        <div className="p-4 space-y-3">
          <div className="flex items-center gap-2.5 bg-[var(--bg-raised)] border border-[var(--line)] focus-within:border-[var(--accent)] px-3 py-2 text-[12px]">
            <span className="text-[var(--accent)] font-bold">/</span>
            <input
              type="text"
              value={localQuery}
              onChange={(e) => setLocalQuery(e.target.value)}
              placeholder="filtrar na estante por título, assunto, anotação ou veredito..."
              className="w-full bg-transparent text-[12px] text-[var(--fg)] placeholder-[var(--dim)] focus:outline-none"
            />
          </div>

          <div
            role="group"
            aria-label="Filtrar por status"
            className="inline-flex flex-wrap items-center gap-1 text-[12px]"
          >
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedStatus(tab.id)}
                className={`px-2 py-0.5 border transition-colors cursor-pointer ${
                  selectedStatus === tab.id
                    ? "border-[var(--accent)] text-[var(--accent)] font-bold"
                    : "border-transparent text-[var(--dim)] hover:text-[var(--fg)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {collections.length > 0 && (
        <section
          aria-label="Coleções"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
        >
          <button
            type="button"
            onClick={() => setSelectedCollection(null)}
            className={`p-3.5 text-left border transition-colors cursor-pointer space-y-1 ${
              selectedCollection === null
                ? "border-[var(--accent)] bg-[var(--bg-raised)]"
                : "border-[var(--line)] bg-[var(--bg)] hover:bg-[var(--bg-raised)]"
            }`}
          >
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-bold text-[var(--fg)]">
                todas as coleções
              </span>
              <span className="text-[var(--accent)] tabular-nums">
                {items.length}
              </span>
            </div>
            <div className="text-[12px] text-[var(--dim)]">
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
                className={`p-3.5 text-left border transition-colors cursor-pointer space-y-1.5 ${
                  active
                    ? "border-[var(--accent)] bg-[var(--bg-raised)]"
                    : "border-[var(--line)] bg-[var(--bg)] hover:bg-[var(--bg-raised)]"
                }`}
              >
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-bold text-[var(--fg)] truncate">
                    #{col.name}
                  </span>
                  <span className="text-[var(--accent)] tabular-nums">
                    {col.done}/{col.total}
                  </span>
                </div>
                <AsciiBar
                  value={col.done}
                  max={col.total}
                  blocks={10}
                  showPercent={false}
                />
              </button>
            );
          })}
        </section>
      )}

      {filtered.length === 0 ? (
        <div className="tui-panel p-8 text-center text-[12px] text-[var(--dim)] space-y-2">
          <div>nenhum item encontrado na estante</div>
          <p>
            salve materiais do radar ou cole um veredito de ia para organizá-los aqui.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const st = statusLabel(item.status);
            return (
              <article
                key={item.id}
                className="tui-panel p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:border-[var(--accent-dim)] transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[12px]">
                    <span className={st.cls}>{st.label}</span>
                    <span className="text-[var(--dim)]">·</span>
                    <span className="text-[var(--fg)]">#{item.collection}</span>
                    <span className="text-[var(--dim)]">·</span>
                    <span className="text-[var(--dim)]">
                      {item.card.sourceLabel} · {item.card.language} ·{" "}
                      {item.card.estimatedLabel}
                    </span>
                    <span className="text-[var(--accent)] font-bold tabular-nums">
                      {item.card.score}/100
                    </span>
                    {item.aiVerdict && (
                      <span className="text-[var(--accent)]">[ia]</span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenItem(item)}
                    className="block text-left text-[13px] font-bold text-[var(--fg)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                  >
                    {item.card.title}
                  </button>

                  {item.notes && (
                    <p className="text-[12px] text-[var(--dim)] line-clamp-1">
                      nota: {item.notes}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 text-[12px]">
                  <select
                    aria-label={`Status de ${item.card.title}`}
                    value={item.status}
                    onChange={(e) =>
                      onStatusChange(item.id, e.target.value as ShelfStatus)
                    }
                    className="bg-[var(--bg)] border border-[var(--line)] px-2 py-1 text-[12px] text-[var(--fg)] focus:border-[var(--accent)] focus:outline-none cursor-pointer"
                  >
                    <option value="toStudy" className="bg-[var(--bg)]">
                      Para estudar
                    </option>
                    <option value="studying" className="bg-[var(--bg)]">
                      Estudando
                    </option>
                    <option value="done" className="bg-[var(--bg)]">
                      Concluído
                    </option>
                  </select>

                  <button
                    type="button"
                    onClick={() => onOpenItem(item)}
                    className="px-1.5 py-0.5 text-[var(--fg)] hover:bg-[var(--accent)] hover:text-[var(--bg)] transition-colors cursor-pointer"
                  >
                    [raio-x]
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenExternal(item.url)}
                    className="px-1.5 py-0.5 text-[var(--dim)] hover:bg-[var(--accent)] hover:text-[var(--bg)] transition-colors cursor-pointer"
                  >
                    [abrir ↗]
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
