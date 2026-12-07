import { ExternalLink, ScanSearch } from "lucide-react";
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
import { ScoreRing } from "./AsciiRadar";
import { HarpySleepingIllustration } from "./HarpyIcons";

interface EstanteViewProps {
  items: ShelfItem[];
  collections: CollectionSummary[];
  drawerOpen?: boolean;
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

const ITEM_STATUS_OPTIONS: { id: ShelfStatus; label: string }[] = [
  { id: "toStudy", label: "Para estudar" },
  { id: "studying", label: "Estudando" },
  { id: "done", label: "Concluído" },
];

function statusShort(status: ShelfStatus): { label: string; cls: string } {
  switch (status) {
    case "done":
      return { label: "concluído", cls: "text-[var(--ok)]" };
    case "studying":
      return { label: "estudando", cls: "text-[var(--accent)]" };
    default:
      return { label: "p/ estudar", cls: "text-[var(--muted)]" };
  }
}

function pillClass(active: boolean): string {
  return active
    ? "cursor-pointer px-2.5 py-1 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent)] font-medium transition-colors"
    : "cursor-pointer px-2.5 py-1 rounded-[6px] text-[var(--dim)] hover:text-[var(--fg)] hover:bg-[rgba(242,239,233,0.05)] transition-colors";
}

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
    <div className="space-y-6 pb-20">
      {/* Page Header */}
      <header className="flex flex-wrap items-baseline justify-between gap-4">
        <div className="space-y-1">
          <div className="font-mono-tui text-[12px] text-[var(--muted)]">
            ~/estante
          </div>
          <h1 className="text-[26px] font-medium text-[var(--fg)] tracking-[-0.02em] leading-tight">
            Estante de estudos
          </h1>
        </div>
        <span className="font-mono-tui text-[12px] text-[var(--muted)] tabular-nums">
          SQLite local · {items.length}{" "}
          {items.length === 1 ? "material salvo" : "materiais salvos"}
        </span>
      </header>

      {/* Filter & Collections Bar */}
      <div className="surface-command rounded-[12px] overflow-hidden">
        <div className="flex items-center gap-3 px-5 min-h-[52px] py-2.5">
          <span
            aria-hidden="true"
            className="font-mono-tui text-[16px] text-[var(--accent)] font-medium select-none shrink-0"
          >
            ❯
          </span>
          <div className="relative flex-1 flex items-center min-w-0">
            <input
              type="text"
              value={localQuery}
              onFocus={() => setFilterFocused(true)}
              onBlur={() => setFilterFocused(false)}
              onChange={(e) => setLocalQuery(e.target.value)}
              placeholder="Filtrar na estante por título, assunto, anotação ou veredito"
              className={`w-full bg-transparent text-[15px] text-[var(--fg)] placeholder-[var(--muted)] focus:outline-none ${
                !localQuery && filterFocused
                  ? "caret-transparent"
                  : "caret-[var(--accent)]"
              }`}
            />
            {!localQuery && filterFocused && (
              <span
                aria-hidden="true"
                className="font-mono-tui pointer-events-none absolute left-0 text-[var(--accent)] animate-cursor"
              >
                █
              </span>
            )}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[var(--line)] bg-[rgba(255,255,255,0.015)] space-y-2.5 text-[13px]">
          <div
            role="group"
            aria-label="Filtrar por status"
            className="flex flex-wrap items-center gap-1.5"
          >
            <span className="font-mono-tui text-[11px] text-[var(--muted)] w-[7.5ch] select-none shrink-0">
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
                  className={pillClass(active)}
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
              className="flex flex-wrap items-center gap-2"
            >
              <span className="font-mono-tui text-[11px] text-[var(--muted)] w-[7.5ch] select-none shrink-0">
                coleção
              </span>
              <button
                type="button"
                aria-pressed={selectedCollection === null}
                onClick={() => setSelectedCollection(null)}
                className={pillClass(selectedCollection === null)}
              >
                Todas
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
                    className={`inline-flex items-center gap-2 ${pillClass(
                      active
                    )}`}
                  >
                    <span className="font-mono-tui text-[12px]">
                      #{col.name}
                    </span>
                    <span className="font-mono-tui text-[11px] tabular-nums text-[var(--muted)]">
                      {col.done}/{col.total}
                    </span>
                    <AsciiBar
                      value={col.done}
                      max={col.total}
                      blocks={5}
                      showPercent={false}
                      animate={false}
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Empty State or Master-Detail Split */}
      {filtered.length === 0 ? (
        <div className="surface-panel rounded-[12px] py-14 px-6 flex flex-col items-center justify-center text-center space-y-5">
          <HarpySleepingIllustration />
          <div className="space-y-1.5 max-w-sm">
            <div className="text-[16px] font-medium text-[var(--fg)]">
              Sua estante está vazia por enquanto
            </div>
            <p className="text-[13px] text-[var(--dim)] leading-relaxed">
              Salve materiais do Radar para acompanhar seu progresso e guardar
              anotações aqui.
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
          {/* LEFT: Shelf List */}
          <div className="surface-panel rounded-[12px] overflow-hidden min-w-0">
            <div className="flex items-center justify-between gap-4 px-5 py-3 border-b border-[var(--line)] bg-[rgba(255,255,255,0.015)]">
              <span className="font-mono-tui text-[12px] text-[var(--dim)] tabular-nums">
                ~/itens ({filtered.length})
              </span>
              <span className="hidden sm:inline-flex items-center gap-3 text-[12px] text-[var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <kbd className="keycap">j</kbd>
                  <kbd className="keycap">k</kbd>
                  <span>mover</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="keycap">x</kbd>
                  <span>raio-x</span>
                </span>
              </span>
            </div>

            <div
              role="listbox"
              aria-label="Itens da estante"
              className="relative overflow-hidden divide-y divide-[var(--line)]"
            >
              {safeIndex >= 0 && (
                <span
                  aria-hidden="true"
                  style={{ transform: `translateY(${railOffsetY}px)` }}
                  className="selection-rail-indicator pointer-events-none absolute left-0 top-0 z-10 w-[2px] h-5 rounded-full bg-[var(--accent)]"
                />
              )}

              {filtered.map((item, index) => {
                const isSelected = index === safeIndex;
                const st = statusShort(item.status);
                const staggerIdx = Math.min(index, 6);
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
                    className={`animate-row-enter grid grid-cols-[28px_84px_76px_92px_28px_1fr] items-center gap-3 px-4 h-11 text-[14px] cursor-pointer transition-colors ${
                      isSelected
                        ? "bg-[var(--bg-raised)] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
                        : "hover:bg-[rgba(242,239,233,0.03)]"
                    }`}
                  >
                    <span className="font-mono-tui text-right text-[13px] font-medium tabular-nums text-[var(--accent)]">
                      {String(item.card.score).padStart(2, "0")}
                    </span>
                    <AsciiBar
                      value={item.card.score}
                      blocks={10}
                      showPercent={false}
                      delayMs={staggerIdx * 40 + 50}
                    />
                    <span
                      className={`font-mono-tui text-[12px] truncate ${st.cls}`}
                    >
                      {st.label}
                    </span>
                    <span className="font-mono-tui text-[12px] text-[var(--muted)] truncate">
                      #{item.collection}
                    </span>
                    <span className="font-mono-tui text-[12px] text-[var(--muted)]">
                      {item.card.language}
                    </span>
                    <span
                      className={`truncate ${
                        isSelected
                          ? "text-[var(--fg)] font-medium"
                          : "text-[var(--fg)]/90"
                      }`}
                    >
                      {item.aiVerdict && (
                        <span className="font-mono-tui text-[11px] text-[var(--accent)] mr-1.5">
                          [ia]
                        </span>
                      )}
                      {item.card.title}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* RIGHT: Sticky Selected Shelf Item Details */}
          {selectedItem && (
            <aside className="lg:sticky lg:top-6 min-w-0">
              <div
                key={selectedItem.id}
                className="animate-detail-swap surface-panel rounded-[12px] overflow-hidden"
              >
                <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-[var(--line)] bg-[rgba(255,255,255,0.015)]">
                  <span className="font-mono-tui text-[12px] text-[var(--dim)]">
                    Detalhes do item
                  </span>
                  <span className="font-mono-tui text-[12px] text-[var(--muted)] tabular-nums">
                    {safeIndex + 1}/{filtered.length}
                  </span>
                </div>

                <div className="p-5 space-y-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-2">
                      <h2 className="text-[16px] font-medium text-[var(--fg)] leading-snug">
                        {selectedItem.card.title}
                      </h2>
                      <div className="font-mono-tui text-[12px] text-[var(--muted)] flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span>#{selectedItem.collection}</span>
                        <span>· {selectedItem.card.sourceLabel}</span>
                        <span>· {selectedItem.card.language}</span>
                        <span>· {selectedItem.card.estimatedLabel}</span>
                      </div>
                    </div>
                    <ScoreRing score={selectedItem.card.score} size="sm" />
                  </div>

                  {selectedItem.aiVerdict && (
                    <div className="p-3 rounded-[8px] bg-[var(--accent-soft)] border border-[rgba(212,175,99,0.22)] text-[12px] text-[var(--accent)]">
                      Veredito de IA salvo neste material
                    </div>
                  )}

                  {selectedItem.notes && (
                    <div className="space-y-1.5 text-[13px]">
                      <div className="font-mono-tui text-[11px] text-[var(--muted)]">
                        Anotação
                      </div>
                      <p className="text-[var(--fg)]/90 leading-relaxed">
                        {selectedItem.notes}
                      </p>
                    </div>
                  )}

                  {/* Quick Status Switch */}
                  <div className="space-y-2">
                    <div className="font-mono-tui text-[11px] text-[var(--muted)]">
                      Progresso
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[12px]">
                      {ITEM_STATUS_OPTIONS.map((opt) => {
                        const active = selectedItem.status === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              onStatusChange(selectedItem.id, opt.id)
                            }
                            className={pillClass(active)}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="pt-4 border-t border-[var(--line)] flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenItem(selectedItem)}
                      className="btn-primary h-9 px-3.5 text-[13px] flex-1"
                    >
                      <ScanSearch size={15} strokeWidth={1.6} />
                      <span>Raio-X</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenExternal(selectedItem.url)}
                      className="btn-secondary h-9 px-3 text-[13px]"
                    >
                      <ExternalLink size={15} strokeWidth={1.5} />
                      <span>Abrir</span>
                    </button>
                  </div>
                </div>
              </div>
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
