import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import type {
  CollectionSummary,
  ShelfItem,
  ShelfStatus,
} from "../types/crivo";
import { AsciiBar } from "./AsciiBar";
import { BoxFrame } from "./BoxFrame";

interface EstanteViewProps {
  items: ShelfItem[];
  collections: CollectionSummary[];
  drawerOpen?: boolean;
  onOpenItem: (item: ShelfItem) => void;
  onStatusChange: (id: string, status: ShelfStatus) => void;
  onOpenExternal: (url: string) => void;
}

const STATUS_TABS: { id: ShelfStatus | "all"; label: string }[] = [
  { id: "all", label: "todos" },
  { id: "toStudy", label: "para estudar" },
  { id: "studying", label: "estudando" },
  { id: "done", label: "concluído" },
];

const ITEM_STATUS_OPTIONS: { id: ShelfStatus; label: string }[] = [
  { id: "toStudy", label: "para estudar" },
  { id: "studying", label: "estudando" },
  { id: "done", label: "concluído" },
];

function statusShort(status: ShelfStatus): { label: string; cls: string } {
  switch (status) {
    case "done":
      return { label: "concluído", cls: "text-[var(--ok)]" };
    case "studying":
      return { label: "estudando", cls: "text-[var(--warn)]" };
    default:
      return { label: "p/ estudar", cls: "text-[var(--dim)]" };
  }
}

const EMPTY_SHELF_ART = [
  " ┌─────────┐               ",
  " │  ·   ·  │    /\\_/\\   z ",
  " ├─────────┤   ( -.- )   Z",
  " │         │    > ^ <     ",
  " └─────────┘              ",
].join("\n");

export function EstanteView({
  items,
  collections,
  drawerOpen = false,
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
  const [filterFocused, setFilterFocused] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [railOffsetY, setRailOffsetY] = useState(0);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);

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

  useEffect(() => {
    setSelectedIndex(0);
  }, [selectedCollection, selectedStatus, localQuery]);

  const safeIndex =
    filtered.length > 0 ? Math.min(selectedIndex, filtered.length - 1) : -1;
  const selectedItem = safeIndex >= 0 ? filtered[safeIndex] : null;

  useLayoutEffect(() => {
    const el = safeIndex >= 0 ? rowRefs.current[safeIndex] : null;
    if (el) {
      setRailOffsetY(el.offsetTop + Math.max(0, (el.offsetHeight - 20) / 2));
    } else {
      setRailOffsetY(0);
    }
  }, [safeIndex, filtered.length]);

  useEffect(() => {
    if (drawerOpen || filtered.length === 0) return;

    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;
      if (isTyping) return;

      const current = filtered[Math.min(selectedIndex, filtered.length - 1)];

      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((idx) => Math.min(idx + 1, filtered.length - 1));
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((idx) => Math.max(idx - 1, 0));
      } else if ((e.key === "x" || e.key === "Enter") && current) {
        if (e.key === "Enter" && target?.tagName === "BUTTON") return;
        e.preventDefault();
        onOpenItem(current);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [drawerOpen, filtered, selectedIndex, onOpenItem]);

  return (
    <div className="space-y-3.5 pb-16">
      <BoxFrame
        title="~/estante"
        typewriterTitle
        active={filterFocused}
        right={
          <span className="text-[var(--dim)]">
            sqlite local · {items.length}{" "}
            {items.length === 1 ? "salvo" : "salvos"}
          </span>
        }
      >
        <div className="space-y-2.5">
          {/* Prompt filter */}
          <div className="flex items-center gap-2.5 py-1 text-[14px]">
            <span className="text-[var(--accent)] font-bold">❯</span>
            <div className="relative flex-1 flex items-center min-w-0">
              <input
                type="text"
                value={localQuery}
                onFocus={() => setFilterFocused(true)}
                onBlur={() => setFilterFocused(false)}
                onChange={(e) => setLocalQuery(e.target.value)}
                placeholder="filtrar na estante por título, assunto, anotação ou veredito..."
                className={`w-full bg-transparent text-[14px] text-[var(--fg)] placeholder-[var(--dim)] focus:outline-none ${
                  !localQuery && filterFocused
                    ? "caret-transparent"
                    : "caret-[var(--accent)]"
                }`}
              />
              {!localQuery && filterFocused && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 text-[var(--accent)] animate-cursor"
                >
                  █
                </span>
              )}
            </div>
          </div>

          {/* Labeled Status & Collection Filters */}
          <div className="pt-2.5 border-t border-[var(--line)] space-y-2 text-[13px]">
            <div
              role="group"
              aria-label="Filtrar por status"
              className="flex flex-wrap items-center gap-x-3.5 gap-y-1"
            >
              <span className="w-[9ch] text-[var(--dim)] select-none shrink-0">
                status
              </span>
              {STATUS_TABS.map((tab) => {
                const active = selectedStatus === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedStatus(tab.id)}
                    className={`cursor-pointer transition-colors ${
                      active
                        ? "text-[var(--accent)] underline decoration-2 underline-offset-4 font-bold"
                        : "text-[var(--fg)]/70 hover:text-[var(--fg)] hover:underline hover:decoration-1 hover:underline-offset-4"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {collections.length > 0 && (
              <div
                role="group"
                aria-label="Coleções"
                className="flex flex-wrap items-center gap-x-3.5 gap-y-1"
              >
                <span className="w-[9ch] text-[var(--dim)] select-none shrink-0">
                  coleção
                </span>
                <button
                  type="button"
                  aria-pressed={selectedCollection === null}
                  onClick={() => setSelectedCollection(null)}
                  className={`cursor-pointer transition-colors ${
                    selectedCollection === null
                      ? "text-[var(--accent)] underline decoration-2 underline-offset-4 font-bold"
                      : "text-[var(--fg)]/70 hover:text-[var(--fg)] hover:underline hover:decoration-1 hover:underline-offset-4"
                  }`}
                >
                  todas
                </button>
                {collections.map((col) => {
                  const active = selectedCollection === col.name;
                  return (
                    <button
                      key={col.name}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setSelectedCollection(active ? null : col.name)
                      }
                      className={`inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        active
                          ? "text-[var(--accent)] underline decoration-2 underline-offset-4 font-bold"
                          : "text-[var(--fg)]/70 hover:text-[var(--fg)] hover:underline hover:decoration-1 hover:underline-offset-4"
                      }`}
                    >
                      <span>#{col.name}</span>
                      <span className="tabular-nums text-[var(--dim)]">
                        {col.done}/{col.total}
                      </span>
                      <AsciiBar
                        value={col.done}
                        max={col.total}
                        blocks={5}
                        showPercent={false}
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </BoxFrame>

      {filtered.length === 0 ? (
        <BoxFrame title="itens" raised>
          <div className="py-8 flex flex-col items-center justify-center text-center space-y-3">
            <pre
              aria-hidden="true"
              data-testid="estante-empty-cat"
              className="m-0 text-[12px] leading-[1.2] text-[var(--dim)] select-none whitespace-pre"
            >
              {EMPTY_SHELF_ART}
            </pre>
            <div className="space-y-1 text-[12px]">
              <div className="text-[var(--fg)]">
                sua estante está vazia por enquanto.
              </div>
              <p className="text-[var(--dim)]">
                salve materiais do radar para acompanhar seus estudos aqui.
              </p>
            </div>
          </div>
        </BoxFrame>
      ) : (
        <>
          {/* fzf-style dense shelf list */}
          <BoxFrame
            title={`itens (${filtered.length})`}
            typewriterTitle
            right={
              <span className="text-[13px] text-[var(--dim)]">
                j/k navegar · enter/x raio-x
              </span>
            }
          >
            <div
              role="listbox"
              aria-label="Itens da estante"
              className="relative overflow-hidden divide-y divide-[var(--line)]/50 -mx-4 -my-1"
            >
              {safeIndex >= 0 && (
                <span
                  aria-hidden="true"
                  style={{ transform: `translateY(${railOffsetY}px)` }}
                  className="selection-rail-indicator pointer-events-none absolute left-3 top-0 z-10 text-[14px] leading-[22px] font-bold text-[var(--accent)]"
                >
                  ▌
                </span>
              )}
              {filtered.map((item, index) => {
                const isSelected = index === safeIndex;
                const st = statusShort(item.status);
                const staggerIdx = Math.min(index, 14);
                const rowStyle = { "--i": staggerIdx } as CSSProperties;
                return (
                  <div
                    key={item.id}
                    ref={(el) => {
                      rowRefs.current[index] = el;
                    }}
                    role="option"
                    aria-selected={isSelected}
                    style={rowStyle}
                    onClick={() => setSelectedIndex(index)}
                    onDoubleClick={() => onOpenItem(item)}
                    className={`animate-row-enter grid grid-cols-[14px_28px_90px_88px_98px_28px_1fr] items-center gap-2 px-3 py-2 text-[14px] cursor-pointer transition-colors ${
                      isSelected
                        ? "bg-[var(--bg-raised)]"
                        : "hover:bg-[var(--bg-raised)]/60"
                    }`}
                  >
                    <span aria-hidden="true" className="text-transparent">
                      ▌
                    </span>
                    <span className="text-right font-bold tabular-nums text-[var(--ok)]">
                      {String(item.card.score).padStart(2, "0")}
                    </span>
                    <AsciiBar
                      value={item.card.score}
                      blocks={10}
                      showPercent={false}
                      delayMs={staggerIdx * 28 + 60}
                    />
                    <span className={`text-[13px] truncate ${st.cls}`}>
                      {st.label}
                    </span>
                    <span className="text-[13px] text-[var(--dim)] truncate">
                      #{item.collection}
                    </span>
                    <span className="text-[13px] text-[var(--dim)]">
                      {item.card.language}
                    </span>
                    <span
                      className={`truncate ${
                        isSelected
                          ? "text-[var(--fg)] font-bold"
                          : "text-[var(--fg)]"
                      }`}
                    >
                      {item.aiVerdict && (
                        <span className="text-[var(--accent)] mr-1.5">[ia]</span>
                      )}
                      {item.card.title}
                    </span>
                  </div>
                );
              })}
            </div>
          </BoxFrame>

          {/* Selected Shelf Item Details */}
          {selectedItem && (
            <BoxFrame
              title="detalhes"
              raised
              active
              right={
                <span className="text-[13px] text-[var(--dim)] tabular-nums">
                  {safeIndex + 1}/{filtered.length}
                </span>
              }
            >
              <div className="space-y-3 text-[13px]">
                <div className="space-y-1">
                  <div className="text-[15px] font-bold text-[var(--fg)]">
                    {selectedItem.card.title}
                  </div>
                  <div className="text-[var(--dim)] flex flex-wrap items-center gap-x-2">
                    <span>#{selectedItem.collection}</span>
                    <span>· {selectedItem.card.sourceLabel}</span>
                    <span>· {selectedItem.card.language}</span>
                    <span>· {selectedItem.card.estimatedLabel}</span>
                    {selectedItem.aiVerdict && (
                      <span className="text-[var(--accent)]">
                        · veredito de ia salvo
                      </span>
                    )}
                  </div>
                </div>

                {selectedItem.notes && (
                  <div className="text-[var(--fg)] text-[14px]">
                    nota: {selectedItem.notes}
                  </div>
                )}

                <div className="pt-2.5 border-t border-[var(--line)] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-[var(--dim)]">status:</span>
                    {ITEM_STATUS_OPTIONS.map((opt) => {
                      const active = selectedItem.status === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onStatusChange(selectedItem.id, opt.id)}
                          className={`cursor-pointer transition-colors ${
                            active
                              ? "text-[var(--accent)] underline decoration-2 underline-offset-4 font-bold"
                              : "text-[var(--fg)]/70 hover:text-[var(--fg)] hover:underline hover:decoration-1 hover:underline-offset-4"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenItem(selectedItem)}
                      className="tui-action font-bold text-[var(--accent)]"
                    >
                      [raio-x]
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenExternal(selectedItem.url)}
                      className="tui-action-dim"
                    >
                      [abrir ↗]
                    </button>
                  </div>
                </div>
              </div>
            </BoxFrame>
          )}
        </>
      )}
    </div>
  );
}
