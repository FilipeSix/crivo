import {
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  FolderOutput,
  Route,
  ScanSearch,
  Sparkles,
  X,
} from "lucide-react";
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
  ExportMarkdownResult,
  ShelfItem,
  ShelfStatus,
  StudyTrail,
  TrailStage,
} from "../types/crivo";
import { AsciiBar } from "./AsciiBar";
import { ScoreRing } from "./AsciiRadar";
import { HarpySleepingIllustration } from "./HarpyIcons";

interface EstanteViewProps {
  items: ShelfItem[];
  collections: CollectionSummary[];
  drawerOpen?: boolean;
  aiConfigured?: boolean;
  studyTrail?: StudyTrail | null;
  loadingTrail?: boolean;
  exportResult?: ExportMarkdownResult | null;
  exporting?: boolean;
  onBuildStudyTrail?: (
    collection: string | null,
    useAi: boolean
  ) => Promise<void> | void;
  onClearStudyTrail?: () => void;
  onExportMarkdown?: (collection: string | null) => Promise<void> | void;
  onClearExportResult?: () => void;
  onOpenExportFolder?: (path: string) => Promise<void> | void;
  onOpenItem: (item: ShelfItem) => void;
  onStatusChange: (id: string, status: ShelfStatus) => void;
  onOpenExternal: (url: string) => void;
}

const TRAIL_STAGE_META: { id: TrailStage; label: string; sub: string }[] = [
  {
    id: "fundamentals",
    label: "1 · Fundamentos",
    sub: "Base rápida e introdutória",
  },
  {
    id: "deepening",
    label: "2 · Aprofundamento",
    sub: "Aulas, cursos e desenvolvimento",
  },
  {
    id: "practice",
    label: "3 · Prática & Referência",
    sub: "Leituras densas, PDFs e consulta",
  },
];

function formatTotalMinutes(mins: number): string {
  if (mins <= 0) return "tempo não estimado";
  if (mins < 60) return `~${mins} min`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `~${h}h ${rem}m` : `~${h}h`;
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
  aiConfigured = false,
  studyTrail = null,
  loadingTrail = false,
  exportResult = null,
  exporting = false,
  onBuildStudyTrail,
  onClearStudyTrail,
  onExportMarkdown,
  onClearExportResult,
  onOpenExportFolder,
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

  const handleSelectCollection = (next: string | null) => {
    if (next !== selectedCollection) {
      setSelectedCollection(next);
      onClearStudyTrail?.();
      onClearExportResult?.();
    }
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Page Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="font-mono-tui text-[12px] text-[var(--muted)]">
            ~/estante
          </div>
          <h1 className="text-[26px] font-medium text-[var(--fg)] tracking-[-0.02em] leading-tight">
            Estante de estudos
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-mono-tui text-[12px] text-[var(--muted)] tabular-nums mr-1">
            SQLite local · {items.length}{" "}
            {items.length === 1 ? "material salvo" : "materiais salvos"}
          </span>
          {items.length > 0 && onBuildStudyTrail && (
            <button
              type="button"
              disabled={loadingTrail}
              onClick={() => void onBuildStudyTrail(selectedCollection, false)}
              className="btn-secondary h-8 px-3 text-[12px] disabled:opacity-50"
            >
              <Route size={14} strokeWidth={1.6} className="text-[var(--accent)]" />
              <span>{loadingTrail ? "Montando..." : "Montar trilha"}</span>
            </button>
          )}
          {items.length > 0 && onExportMarkdown && (
            <button
              type="button"
              disabled={exporting}
              onClick={() => void onExportMarkdown(selectedCollection)}
              className="btn-secondary h-8 px-3 text-[12px] disabled:opacity-50"
            >
              <FolderOutput
                size={14}
                strokeWidth={1.6}
                className="text-[var(--accent)]"
              />
              <span>{exporting ? "Exportando..." : "Exportar Markdown"}</span>
            </button>
          )}
        </div>
      </header>

      {/* Export Confirmation Bar */}
      {exportResult && (
        <div className="surface-panel rounded-[10px] border-[rgba(212,175,99,0.28)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[12px]">
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2
              size={15}
              strokeWidth={1.7}
              className="text-[var(--ok)] shrink-0"
            />
            <span className="text-[var(--fg)]">
              <strong className="font-medium">
                {exportResult.filesWritten}{" "}
                {exportResult.filesWritten === 1
                  ? "arquivo exportado"
                  : "arquivos exportados"}
              </strong>{" "}
              ({exportResult.style === "obsidian" ? "Obsidian" : "Markdown"}) em{" "}
              <span className="font-mono-tui text-[var(--dim)] break-all">
                {exportResult.exportPath}
              </span>
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenExportFolder && (
              <button
                type="button"
                onClick={() => void onOpenExportFolder(exportResult.exportPath)}
                className="btn-secondary h-7 px-2.5 text-[12px]"
              >
                <FolderOpen size={13} strokeWidth={1.6} />
                <span>Abrir pasta</span>
              </button>
            )}
            {onClearExportResult && (
              <button
                type="button"
                onClick={onClearExportResult}
                aria-label="Fechar aviso de exportação"
                className="btn-ghost h-7 w-7 p-0 flex items-center justify-center"
              >
                <X size={14} strokeWidth={1.6} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Collapsible Auto Study Trail Panel */}
      {studyTrail && (
        <section
          aria-label="Trilha de estudo sugerida"
          className="surface-panel rounded-[12px] overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-[var(--line)] bg-[rgba(255,255,255,0.015)]">
            <div className="flex flex-wrap items-center gap-2.5">
              <Route size={15} strokeWidth={1.6} className="text-[var(--accent)]" />
              <h2 className="text-[14px] font-medium text-[var(--fg)]">
                Trilha de estudo · {studyTrail.collection}
              </h2>
              <span className="font-mono-tui text-[11px] text-[var(--muted)] tabular-nums">
                {studyTrail.totalItems}{" "}
                {studyTrail.totalItems === 1 ? "etapa" : "etapas"} ·{" "}
                {formatTotalMinutes(studyTrail.totalEstimatedMinutes)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {onBuildStudyTrail && (
                <button
                  type="button"
                  disabled={loadingTrail}
                  onClick={() => void onBuildStudyTrail(selectedCollection, true)}
                  title={
                    aiConfigured
                      ? "Usar IA configurada para enriquecer o roteiro"
                      : "Configure um provedor em Configurações para enriquecer com IA"
                  }
                  className="btn-secondary h-7 px-2.5 text-[12px] disabled:opacity-50"
                >
                  <Sparkles
                    size={12}
                    strokeWidth={1.6}
                    className="text-[var(--accent)]"
                  />
                  <span>
                    {loadingTrail
                      ? "Enriquecendo..."
                      : "Enriquecer roteiro com IA"}
                  </span>
                </button>
              )}
              {onClearStudyTrail && (
                <button
                  type="button"
                  onClick={onClearStudyTrail}
                  aria-label="Fechar trilha"
                  className="btn-ghost h-7 w-7 p-0 flex items-center justify-center"
                >
                  <X size={14} strokeWidth={1.6} />
                </button>
              )}
            </div>
          </div>

          <div className="p-5 space-y-4">
            {studyTrail.aiWarning && (
              <div className="rounded-[8px] border border-[rgba(232,168,56,0.3)] bg-[rgba(232,168,56,0.08)] px-3.5 py-2.5 text-[12px] text-[var(--warn)]">
                {studyTrail.aiWarning}
              </div>
            )}

            {studyTrail.aiGuidance && (
              <div className="rounded-[10px] border border-[rgba(212,175,99,0.28)] bg-[var(--accent-soft)] p-4 space-y-1.5">
                <div className="font-mono-tui text-[11px] text-[var(--accent)]">
                  Roteiro enriquecido pela IA
                </div>
                <p className="text-[13px] text-[var(--fg)] leading-relaxed whitespace-pre-wrap">
                  {studyTrail.aiGuidance}
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {TRAIL_STAGE_META.map((stage) => {
                const stageSteps = studyTrail.steps.filter(
                  (s) => s.stage === stage.id
                );
                if (stageSteps.length === 0) return null;
                return (
                  <div
                    key={stage.id}
                    className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-deep)] p-3.5 space-y-2.5"
                  >
                    <div className="space-y-0.5 pb-2 border-b border-[var(--line)]">
                      <div className="font-mono-tui text-[12px] font-medium text-[var(--accent)]">
                        {stage.label}
                      </div>
                      <div className="text-[11px] text-[var(--muted)]">
                        {stage.sub}
                      </div>
                    </div>

                    <div className="space-y-2">
                      {stageSteps.map((step) => {
                        const matched = items.find(
                          (it) => it.id === step.shelfItemId
                        );
                        return (
                          <button
                            key={step.shelfItemId}
                            type="button"
                            onClick={() => {
                              if (matched) onOpenItem(matched);
                            }}
                            className="w-full text-left rounded-[8px] border border-[var(--line)] bg-[var(--bg-card)] hover:border-[var(--line-strong)] hover:bg-[var(--bg-raised)] px-3 py-2.5 space-y-1 transition-colors cursor-pointer"
                          >
                            <div className="flex items-start justify-between gap-2 text-[13px] text-[var(--fg)] font-medium leading-snug">
                              <span>
                                {step.order}. {step.title}
                              </span>
                              {step.status === "done" && (
                                <span className="font-mono-tui text-[11px] text-[var(--ok)] shrink-0">
                                  ✓
                                </span>
                              )}
                            </div>
                            <div className="font-mono-tui text-[11px] text-[var(--muted)] flex items-center gap-2">
                              <span>{step.score}/100</span>
                              <span>· {step.estimatedLabel}</span>
                              {matched?.card.language && (
                                <span>· {matched.card.language}</span>
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--dim)] leading-snug">
                              {step.rationale}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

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
                onClick={() => handleSelectCollection(null)}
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
                      handleSelectCollection(active ? null : col.name)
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
