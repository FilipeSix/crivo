import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Layers,
  Radio,
  ScanSearch,
  Sparkles,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { canonicalizeUrl } from "../lib/batchUrls";
import type {
  BatchInspectRequest,
  BatchSummaryMeta,
  DifficultyLevel,
  LanguageFilter,
  MaterialCard as MaterialCardModel,
  MaterialFormat,
  RadarWatch,
  SearchRequest,
  SearchResponse,
  TelemetryEvent,
} from "../types/crivo";
import { AsciiBar } from "./AsciiBar";
import { ScoreRing } from "./AsciiRadar";
import { BoxFrame } from "./BoxFrame";
import { isDirectUrl, SearchBar } from "./SearchBar";
import { TelemetryConsole } from "./TelemetryConsole";

interface RadarViewProps {
  loading: boolean;
  events: TelemetryEvent[];
  response: SearchResponse | null;
  error: string | null;
  savedUrls: Set<string>;
  batchMeta?: BatchSummaryMeta | null;
  collections?: string[];
  lastSearchRequest?: SearchRequest | null;
  existingWatches?: RadarWatch[];
  drawerOpen?: boolean;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  onSearch: (req: SearchRequest) => void;
  onInspectUrl: (
    url: string,
    mustHave: string | null,
    language: LanguageFilter,
    level: DifficultyLevel
  ) => void;
  onInspectBatch?: (req: BatchInspectRequest) => void;
  onSaveBatch?: (
    cards: MaterialCardModel[],
    collection: string
  ) => Promise<void> | void;
  onCreateWatchFromSearch?: (
    req: SearchRequest,
    seedUrls: string[]
  ) => Promise<void> | void;
  onOpenCard: (card: MaterialCardModel) => void;
  onSaveCard: (card: MaterialCardModel) => void;
  onCompareWithAi: (cards: MaterialCardModel[]) => void;
  onOpenExternal: (url: string) => void;
}

const SAMPLE_TOPICS = [
  "matemática para programação",
  "banco de dados vetorial na prática",
  "rust async tokio fundamentos",
];

function formatShort(format: MaterialFormat): string {
  switch (format) {
    case "video":
      return "vídeo";
    case "pdf":
      return "pdf";
    case "course":
      return "curso";
    default:
      return "guia";
  }
}

function compactDuration(raw: string): string {
  return raw
    .replace(/^~/, "")
    .replace(/\s*min$/, "m")
    .replace(/\s*págs$/, "p")
    .replace(/h\s+(\d{2})m$/, "h$1");
}

function scoreTone(score: number): string {
  if (score >= 75) return "text-[var(--accent)]";
  if (score >= 55) return "text-[var(--fg)]";
  return "text-[var(--err)]";
}

export function RadarView({
  loading,
  events,
  response,
  error,
  savedUrls,
  batchMeta = null,
  collections = [],
  lastSearchRequest = null,
  existingWatches = [],
  drawerOpen = false,
  searchInputRef,
  onSearch,
  onInspectUrl,
  onInspectBatch,
  onSaveBatch,
  onCreateWatchFromSearch,
  onOpenCard,
  onSaveCard,
  onCompareWithAi,
  onOpenExternal,
}: RadarViewProps) {
  const [showDiscarded, setShowDiscarded] = useState(false);
  const [selectedCompare, setSelectedCompare] = useState<MaterialCardModel[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [scanRunId, setScanRunId] = useState(0);
  const [railOffsetY, setRailOffsetY] = useState(0);
  const [bulkCollection, setBulkCollection] = useState("Gerais");
  const [savingBulk, setSavingBulk] = useState(false);
  const [creatingWatch, setCreatingWatch] = useState(false);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);

  const approved = response?.approved ?? [];
  const isIdleHero = !loading && !response && !error;

  useEffect(() => {
    setSelectedIndex(0);
    if (response) {
      setScanRunId((n) => n + 1);
    }
  }, [response]);

  useEffect(() => {
    setBulkCollection(batchMeta?.suggestedCollection || "Gerais");
  }, [batchMeta]);

  const safeIndex =
    approved.length > 0 ? Math.min(selectedIndex, approved.length - 1) : -1;
  const selectedCard = safeIndex >= 0 ? approved[safeIndex] : null;

  useLayoutEffect(() => {
    const el = safeIndex >= 0 ? rowRefs.current[safeIndex] : null;
    if (el) {
      setRailOffsetY(el.offsetTop + Math.max(0, (el.offsetHeight - 20) / 2));
    } else {
      setRailOffsetY(0);
    }
  }, [safeIndex, approved.length, scanRunId]);

  function isCardSaved(card: MaterialCardModel): boolean {
    return savedUrls.has(card.url) || savedUrls.has(canonicalizeUrl(card.url));
  }

  const unsavedApproved = approved.filter((c) => !isCardSaved(c));

  const canWatchCurrentSearch =
    Boolean(response) &&
    Boolean(lastSearchRequest) &&
    Boolean(onCreateWatchFromSearch) &&
    !batchMeta &&
    !isDirectUrl(response?.query ?? "");

  const isAlreadyWatched =
    canWatchCurrentSearch && lastSearchRequest
      ? existingWatches.some(
          (w) =>
            w.query.trim().toLowerCase() ===
              lastSearchRequest.query.trim().toLowerCase() &&
            (w.mustHave?.trim().toLowerCase() ?? "") ===
              (lastSearchRequest.mustHave?.trim().toLowerCase() ?? "") &&
            [...w.formats].sort().join(",") ===
              [...lastSearchRequest.formats].sort().join(",") &&
            w.language === lastSearchRequest.language &&
            w.level === lastSearchRequest.level
        )
      : false;

  async function handleCreateWatchClick() {
    if (
      !canWatchCurrentSearch ||
      !lastSearchRequest ||
      !onCreateWatchFromSearch ||
      !response ||
      isAlreadyWatched ||
      creatingWatch
    ) {
      return;
    }
    setCreatingWatch(true);
    try {
      const seedUrls = [
        ...response.approved.map((c) => c.url),
        ...response.discarded.map((d) => d.url),
      ];
      await onCreateWatchFromSearch(lastSearchRequest, seedUrls);
    } finally {
      setCreatingWatch(false);
    }
  }

  async function handleBulkSave() {
    if (!onSaveBatch || savingBulk || unsavedApproved.length === 0) return;
    setSavingBulk(true);
    try {
      await onSaveBatch(unsavedApproved, bulkCollection.trim() || "Gerais");
    } finally {
      setSavingBulk(false);
    }
  }

  function handleToggleCompare(card: MaterialCardModel) {
    setSelectedCompare((prev) => {
      const exists = prev.some((c) => c.id === card.id);
      if (exists) return prev.filter((c) => c.id !== card.id);
      if (prev.length >= 3) return prev;
      return [...prev, card];
    });
  }

  // Keyboard navigation: j/k, arrows, enter, x, s, space
  useEffect(() => {
    if (drawerOpen || approved.length === 0) return;

    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;
      if (isTyping) return;

      const current = approved[Math.min(selectedIndex, approved.length - 1)];

      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((idx) => Math.min(idx + 1, approved.length - 1));
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((idx) => Math.max(idx - 1, 0));
      } else if (e.key === " " && current) {
        e.preventDefault();
        handleToggleCompare(current);
      } else if ((e.key === "x" || e.key === "Enter") && current) {
        if (e.key === "Enter" && target?.tagName === "BUTTON") return;
        e.preventDefault();
        onOpenCard(current);
      } else if (e.key === "s" && current) {
        e.preventDefault();
        if (isCardSaved(current)) {
          onOpenCard(current);
        } else {
          onSaveCard(current);
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawerOpen, approved, selectedIndex, savedUrls]);

  return (
    <div
      className={
        isIdleHero
          ? "min-h-[calc(100vh-56px)] max-w-[1000px] mx-auto w-full flex flex-col justify-center py-8 space-y-8"
          : "animate-header-settle space-y-6 pb-24"
      }
    >
      {/* Editorial Left-Aligned Hero Header (unslop: clean Sentence case, weight 500, no trailing period) */}
      {isIdleHero && (
        <header data-protect-rect className="space-y-3 max-w-[42rem]">
          <div className="animate-hero-item font-mono-tui text-[12px] text-[var(--muted)] flex items-center gap-2" style={{ "--hero-i": 0 } as CSSProperties}>
            <span className="text-[var(--accent)]">~/radar</span>
            <span>·</span>
            <span>Curadoria local sem API paga</span>
          </div>
          <h1
            style={{ "--hero-i": 1 } as CSSProperties}
            className="animate-hero-item text-[32px] md:text-[36px] font-medium text-[var(--fg)] leading-[1.15] tracking-[-0.02em]"
          >
            Encontre material que realmente ensina
          </h1>
          <p
            style={{ "--hero-i": 2 } as CSSProperties}
            className="animate-hero-item text-[15px] text-[var(--dim)] leading-[1.6]"
          >
            Digite um tema ou cole uma URL. O Crivo inspeciona o conteúdo real
            em seis fontes gratuitas, descarta ruído e ordena só o que vale
            estudar.
          </p>
        </header>
      )}

      {/* Primary Command Bar */}
      <div
        data-protect-rect
        style={isIdleHero ? ({ "--hero-i": 3 } as CSSProperties) : undefined}
        className={isIdleHero ? "animate-hero-item" : ""}
      >
        <SearchBar
          loading={loading}
          hero={isIdleHero}
          suggestions={SAMPLE_TOPICS}
          savedUrls={savedUrls}
          collections={collections}
          inputRef={searchInputRef}
          onSearch={(req) => {
            setSelectedCompare([]);
            setShowDiscarded(false);
            setSelectedIndex(0);
            onSearch(req);
          }}
          onInspectUrl={(url, mh, lang, lvl) => {
            setSelectedCompare([]);
            setShowDiscarded(false);
            setSelectedIndex(0);
            onInspectUrl(url, mh, lang, lvl);
          }}
          onInspectBatch={
            onInspectBatch
              ? (req) => {
                  setSelectedCompare([]);
                  setShowDiscarded(false);
                  setSelectedIndex(0);
                  onInspectBatch(req);
                }
              : undefined
          }
        />
      </div>

      {/* Balanced 2-Column Workspace Below Hero (eliminates dead empty void while leaving calm room for Harpy) */}
      {isIdleHero && (
        <div
          style={{ "--hero-i": 4 } as CSSProperties}
          className="animate-hero-item grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-6 items-start"
        >
          {/* Quick-Start Topics */}
          <section
            data-protect-rect
            aria-label="Sugestões de busca"
            className="surface-panel rounded-[12px] p-5 space-y-3"
          >
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-[var(--muted)] font-medium">
                Sugestões rápidas
              </span>
              <span className="font-mono-tui text-[11px] text-[var(--muted)]">
                teclas 1–3
              </span>
            </div>

            <div className="space-y-1">
              {SAMPLE_TOPICS.map((topic, idx) => (
                <button
                  key={topic}
                  type="button"
                  onClick={() =>
                    onSearch({
                      query: topic,
                      mustHave: null,
                      formats: [],
                      language: "both",
                      level: "any",
                    })
                  }
                  className="suggest-row w-full h-10 flex items-center justify-between gap-3 px-3 rounded-[8px] text-left text-[14px] text-[var(--fg)] hover:bg-[var(--bg-raised)] focus-visible:bg-[var(--bg-raised)] focus-visible:outline-none transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <kbd className="keycap shrink-0">{idx + 1}</kbd>
                    <span className="truncate">{topic}</span>
                  </span>
                  <ArrowRight
                    size={15}
                    strokeWidth={1.5}
                    aria-hidden="true"
                    className="suggest-arrow text-[var(--muted)] shrink-0"
                  />
                </button>
              ))}
            </div>
          </section>

          {/* How Crivo Works (concrete, quiet, zero hype) */}
          <section
            data-protect-rect
            aria-label="Como funciona"
            className="surface-panel rounded-[12px] p-5 space-y-3"
          >
            <div className="text-[12px] text-[var(--muted)] font-medium">
              Como o Crivo filtra
            </div>
            <ol className="space-y-2.5 text-[13px] text-[var(--dim)]">
              <li className="flex items-start gap-3">
                <span className="font-mono-tui text-[12px] text-[var(--accent)] tabular-nums shrink-0 mt-0.5">
                  01
                </span>
                <span>
                  Busca paralela em YouTube, GitHub, arXiv, Open Library, HN e
                  web aberta
                </span>
              </li>
              <li className="flex items-start gap-3">
                <span className="font-mono-tui text-[12px] text-[var(--accent)] tabular-nums shrink-0 mt-0.5">
                  02
                </span>
                <span>
                  Lê transcrições, READMEs e capítulos reais para descartar
                  clickbait
                </span>
              </li>
              <li className="flex items-start gap-3">
                <span className="font-mono-tui text-[12px] text-[var(--accent)] tabular-nums shrink-0 mt-0.5">
                  03
                </span>
                <span>
                  Salva na sua Estante SQLite e gera prompt pronto para IA
                  gratuita
                </span>
              </li>
            </ol>
          </section>
        </div>
      )}

      {/* Live Telemetry Console / Compact Summary Ribbon */}
      <TelemetryConsole
        events={events}
        active={loading}
        summary={
          response
            ? {
                approvedCount: response.approved.length,
                discardedCount: response.discarded.length,
                elapsedMs: response.elapsedMs,
              }
            : null
        }
      />

      {error && (
        <div className="p-4 rounded-[12px] border border-[rgba(229,72,77,0.35)] bg-[var(--bg-card)] text-[13px] text-[var(--err)] flex items-center gap-2.5">
          <AlertTriangle size={16} strokeWidth={1.5} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {response && response.warnings.length > 0 && (
        <div className="p-4 rounded-[12px] border border-[rgba(212,155,84,0.3)] bg-[var(--bg-card)] text-[13px] text-[var(--warn)] space-y-1">
          {response.warnings.map((w, i) => (
            <div key={i} className="flex items-center gap-2">
              <AlertTriangle size={15} strokeWidth={1.5} className="shrink-0" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* Results Area: Side-by-Side Master-Detail Split */}
      {response && (
        <div className="space-y-6">
          {/* Batch Triage Summary Banner + Inline 1-Click Bulk Save */}
          {(batchMeta ||
            (approved.length >= 2 &&
              unsavedApproved.length > 0 &&
              onSaveBatch)) && (
            <div className="surface-panel rounded-[12px] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[13px]">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[var(--dim)]">
                {batchMeta ? (
                  <>
                    <Layers
                      size={14}
                      strokeWidth={1.5}
                      className="text-[var(--accent)] shrink-0"
                    />
                    <span className="font-mono-tui text-[12px] text-[var(--fg)] tabular-nums">
                      Lote: {batchMeta.inspectedCount}{" "}
                      {batchMeta.inspectedCount === 1
                        ? "inspecionado"
                        : "inspecionados"}
                    </span>
                    <span className="font-mono-tui text-[12px] tabular-nums">
                      · {approved.length}{" "}
                      {approved.length === 1 ? "aprovado" : "aprovados"} (≥{" "}
                      {batchMeta.minScore})
                    </span>
                    {batchMeta.skippedAlreadySaved > 0 && (
                      <span className="font-mono-tui text-[12px] tabular-nums text-[var(--muted)]">
                        · {batchMeta.skippedAlreadySaved} já na Estante
                      </span>
                    )}
                    {batchMeta.autoSavedCount > 0 &&
                      batchMeta.autoSaveCollection && (
                        <span className="inline-flex items-center gap-1 font-mono-tui text-[12px] text-[var(--ok)]">
                          <CheckCheck size={13} strokeWidth={1.5} />
                          <span>
                            {batchMeta.autoSavedCount}{" "}
                            {batchMeta.autoSavedCount === 1
                              ? "aprovado salvo"
                              : "aprovados salvos"}{" "}
                            automaticamente em #{batchMeta.autoSaveCollection}
                          </span>
                        </span>
                      )}
                  </>
                ) : (
                  <span className="text-[12px] text-[var(--dim)]">
                    Salvar os aprovados desta busca de uma vez na Estante
                  </span>
                )}
              </div>

              {unsavedApproved.length > 0 && onSaveBatch && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    aria-label="Coleção para salvamento em massa"
                    list="crivo-bulk-collections"
                    value={bulkCollection}
                    onChange={(e) => setBulkCollection(e.target.value)}
                    placeholder="Coleção destino"
                    className="h-8 w-36 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-deep)] px-2.5 text-[12px] text-[var(--fg)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--accent-dim)]"
                  />
                  <datalist id="crivo-bulk-collections">
                    {collections.map((col) => (
                      <option key={col} value={col} />
                    ))}
                  </datalist>
                  <button
                    type="button"
                    disabled={savingBulk}
                    onClick={() => void handleBulkSave()}
                    className="btn-primary h-8 px-3 text-[12px]"
                  >
                    <Bookmark size={13} strokeWidth={1.5} />
                    <span>
                      {savingBulk
                        ? "Salvando..."
                        : `Salvar ${unsavedApproved.length} ${
                            unsavedApproved.length === 1
                              ? "aprovado"
                              : "aprovados"
                          }`}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}

          {!batchMeta &&
          ((scanRunId === 1 && response.discarded.length > 0) ||
            response.expandedQueries.length > 0) ? (
            <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-[12px] text-[var(--muted)]">
              {response.expandedQueries.length > 0 && (
                <div className="font-mono-tui truncate">
                  {response.expandedQueries.join(" · ")}
                </div>
              )}
              {scanRunId === 1 && response.discarded.length > 0 && (
                <div className="shrink-0">
                  Descartados: sem conteúdo suficiente, spam ou duplicados
                </div>
              )}
            </div>
          ) : null}

          {approved.length === 0 ? (
            <BoxFrame title="~/resultados" raised>
              <div className="py-8 text-center space-y-2">
                <div className="text-[15px] font-medium text-[var(--fg)]">
                  Nenhum material passou no crivo
                </div>
                <p className="text-[13px] text-[var(--dim)] max-w-md mx-auto">
                  Simplifique o termo de busca, ative PT + EN ou confira os
                  itens descartados abaixo.
                </p>
              </div>
            </BoxFrame>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-6 items-start">
              {/* LEFT: Ranked fzf-style List */}
              <div data-protect-rect className="min-w-0">
                <div className="surface-panel rounded-[12px] overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-[var(--line)] bg-[rgba(255,255,255,0.015)]">
                    <div className="flex items-center gap-3">
                      <span className="font-mono-tui text-[12px] text-[var(--dim)] tabular-nums">
                        ~/resultados ({approved.length})
                      </span>
                      {canWatchCurrentSearch && (
                        <button
                          type="button"
                          disabled={isAlreadyWatched || creatingWatch}
                          onClick={() => void handleCreateWatchClick()}
                          className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[6px] text-[12px] transition-colors ${
                            isAlreadyWatched
                              ? "bg-[var(--accent-soft)] text-[var(--accent)] cursor-default"
                              : "btn-secondary"
                          }`}
                        >
                          <Radio size={13} strokeWidth={1.5} />
                          <span>
                            {isAlreadyWatched
                              ? "✓ Vigiado"
                              : creatingWatch
                                ? "Criando..."
                                : "Vigiar tema"}
                          </span>
                        </button>
                      )}
                    </div>
                    <span className="hidden sm:inline-flex items-center gap-3 text-[12px] text-[var(--muted)]">
                      <span className="inline-flex items-center gap-1">
                        <kbd className="keycap">j</kbd>
                        <kbd className="keycap">k</kbd>
                        <span>mover</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <kbd className="keycap">espaço</kbd>
                        <span>comparar</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <kbd className="keycap">x</kbd>
                        <span>raio-x</span>
                      </span>
                    </span>
                  </div>

                  <div
                    role="listbox"
                    aria-label="Resultados filtrados"
                    className="relative overflow-hidden divide-y divide-[var(--line)]"
                  >
                    {/* Subtle single scanline sweep when a new search completes */}
                    {scanRunId > 0 && (
                      <div
                        key={`scan-${scanRunId}`}
                        aria-hidden="true"
                        className="animate-list-scan pointer-events-none absolute inset-0 z-10 border-t border-[var(--accent)]"
                      />
                    )}

                    {/* Smooth gliding champagne selection rail */}
                    {safeIndex >= 0 && (
                      <span
                        aria-hidden="true"
                        style={{ transform: `translateY(${railOffsetY}px)` }}
                        className="selection-rail-indicator pointer-events-none absolute left-0 top-0 z-10 w-[2px] h-5 rounded-full bg-[var(--accent)]"
                      />
                    )}

                    {approved.map((card, index) => {
                      const isSelected = index === safeIndex;
                      const isCmp = selectedCompare.some(
                        (c) => c.id === card.id
                      );
                      const cmpDisabled =
                        !isCmp && selectedCompare.length >= 3;
                      const saved = isCardSaved(card);
                      const staggerIdx = Math.min(index, 6);
                      const rowStyle = { "--i": staggerIdx } as CSSProperties;

                      return (
                        <div
                          key={`${scanRunId}-${card.id}`}
                          ref={(el) => {
                            rowRefs.current[index] = el;
                          }}
                          role="option"
                          aria-selected={isSelected}
                          style={rowStyle}
                          onClick={() => setSelectedIndex(index)}
                          onDoubleClick={() => onOpenCard(card)}
                          className={`animate-row-enter grid grid-cols-[28px_30px_84px_48px_52px_28px_1fr] items-center gap-3 px-4 h-11 text-[14px] cursor-pointer transition-colors ${
                            isSelected
                              ? "bg-[var(--bg-raised)] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
                              : "hover:bg-[rgba(242,239,233,0.03)]"
                          }`}
                        >
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={isCmp}
                            aria-label={`Comparar ${card.title}`}
                            disabled={cmpDisabled}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleCompare(card);
                            }}
                            className={`font-mono-tui text-left text-[12px] cursor-pointer disabled:opacity-35 transition-colors ${
                              isCmp
                                ? "text-[var(--accent)] font-medium"
                                : "text-[var(--muted)] hover:text-[var(--fg)]"
                            }`}
                          >
                            {isCmp ? "[x]" : "[ ]"}
                          </button>

                          <span
                            className={`font-mono-tui text-right text-[13px] font-medium tabular-nums ${scoreTone(
                              card.score
                            )}`}
                          >
                            {String(card.score).padStart(2, "0")}
                          </span>

                          <AsciiBar
                            value={card.score}
                            blocks={10}
                            showPercent={false}
                            delayMs={staggerIdx * 40 + 50}
                          />

                          <span className="font-mono-tui text-[12px] text-[var(--muted)]">
                            {formatShort(card.format)}
                          </span>

                          <span className="font-mono-tui text-[12px] text-[var(--muted)] text-right tabular-nums">
                            {compactDuration(card.estimatedLabel)}
                          </span>

                          <span className="font-mono-tui text-[12px] text-[var(--muted)]">
                            {card.language}
                          </span>

                          <span
                            className={`truncate ${
                              isSelected
                                ? "text-[var(--fg)] font-medium"
                                : "text-[var(--fg)]/90"
                            }`}
                          >
                            {saved && (
                              <span
                                title="Salvo na estante"
                                className="font-mono-tui text-[var(--accent)] mr-1.5"
                              >
                                *
                              </span>
                            )}
                            {card.title}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* RIGHT: Sticky Inspection Panel for Selected Material */}
              {selectedCard && (
                <aside
                  data-protect-rect
                  className="lg:sticky lg:top-6 min-w-0"
                >
                  <div
                    key={selectedCard.id}
                    className="animate-detail-swap surface-panel rounded-[12px] overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-[var(--line)] bg-[rgba(255,255,255,0.015)]">
                      <span className="font-mono-tui text-[12px] text-[var(--dim)]">
                        Inspeção rápida
                      </span>
                      <span className="font-mono-tui text-[12px] text-[var(--muted)] tabular-nums">
                        {safeIndex + 1}/{approved.length}
                      </span>
                    </div>

                    <div className="p-5 space-y-5">
                      {/* Title, Meta & Score */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-2">
                          <h2 className="text-[16px] font-medium text-[var(--fg)] leading-snug">
                            {selectedCard.title}
                          </h2>
                          <div className="font-mono-tui text-[12px] text-[var(--muted)] flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span>{selectedCard.sourceLabel}</span>
                            {selectedCard.authorOrChannel && (
                              <span>· {selectedCard.authorOrChannel}</span>
                            )}
                            {selectedCard.publishedYear && (
                              <span>· {selectedCard.publishedYear}</span>
                            )}
                            <span>· {selectedCard.language}</span>
                            <span>· {selectedCard.estimatedLabel}</span>
                            <span>
                              · {selectedCard.isFree ? "Gratuito" : "Parcial"}
                            </span>
                          </div>
                        </div>
                        <ScoreRing score={selectedCard.score} size="sm" />
                      </div>

                      {/* What it delivers */}
                      {selectedCard.delivers.length > 0 && (
                        <div className="space-y-2 text-[13px] text-[var(--dim)]">
                          <div className="font-mono-tui text-[11px] text-[var(--muted)]">
                            O que entrega
                          </div>
                          <ul className="space-y-1.5">
                            {selectedCard.delivers.slice(0, 3).map((line, i) => (
                              <li
                                key={i}
                                className="leading-relaxed text-[var(--fg)]/90"
                              >
                                {line}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Warnings */}
                      {selectedCard.warnings.length > 0 && (
                        <div className="p-3 rounded-[8px] bg-[rgba(212,155,84,0.07)] border border-[rgba(212,155,84,0.22)] space-y-1 text-[12px] text-[var(--warn)]">
                          {selectedCard.warnings.slice(0, 2).map((warn, i) => (
                            <div key={i} className="flex items-start gap-2">
                              <AlertTriangle
                                size={14}
                                strokeWidth={1.5}
                                className="shrink-0 mt-0.5"
                              />
                              <span>{warn}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Actions */}
                      <div className="pt-4 border-t border-[var(--line)] space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenCard(selectedCard)}
                            className="btn-primary h-9 px-3.5 text-[13px] flex-1"
                          >
                            <ScanSearch size={15} strokeWidth={1.6} />
                            <span>Raio-X</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              isCardSaved(selectedCard)
                                ? onOpenCard(selectedCard)
                                : onSaveCard(selectedCard)
                            }
                            className={`btn-secondary h-9 px-3 text-[13px] ${
                              isCardSaved(selectedCard)
                                ? "text-[var(--accent)] border-[rgba(212,175,99,0.3)]"
                                : ""
                            }`}
                          >
                            {isCardSaved(selectedCard) ? (
                              <>
                                <BookmarkCheck size={15} strokeWidth={1.5} />
                                <span>✓ Estante</span>
                              </>
                            ) : (
                              <>
                                <Bookmark size={15} strokeWidth={1.5} />
                                <span>+ Estante</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => onOpenExternal(selectedCard.url)}
                            aria-label="Abrir material original"
                            className="btn-ghost h-9 px-2.5 text-[13px]"
                          >
                            <ExternalLink size={15} strokeWidth={1.5} />
                            <span>Abrir</span>
                          </button>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                          <span className="inline-flex items-center gap-1.5">
                            <kbd className="keycap">s</kbd> salvar
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <kbd className="keycap">x</kbd> abrir raio-x
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <kbd className="keycap">espaço</kbd> comparar
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </aside>
              )}
            </div>
          )}

          {/* Collapsible Discarded Items */}
          {response.discarded.length > 0 && (
            <div className="surface-panel rounded-[12px] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowDiscarded((s) => !s)}
                className="w-full flex items-center justify-between gap-4 px-5 py-3.5 text-left text-[13px] text-[var(--dim)] hover:text-[var(--fg)] hover:bg-[rgba(242,239,233,0.02)] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  {showDiscarded ? (
                    <ChevronDown size={15} strokeWidth={1.5} />
                  ) : (
                    <ChevronRight size={15} strokeWidth={1.5} />
                  )}
                  <span>
                    Descartados pelo filtro ({response.discarded.length})
                  </span>
                </span>
                <span className="font-mono-tui text-[12px] text-[var(--muted)]">
                  {showDiscarded ? "Ocultar" : "Inspecionar motivos"}
                </span>
              </button>

              {showDiscarded && (
                <div className="border-t border-[var(--line)] divide-y divide-[var(--line)] px-5">
                  {response.discarded.map((d, i) => (
                    <div
                      key={`${d.url}-${i}`}
                      className="py-3 flex items-center justify-between gap-4 text-[13px]"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-[var(--fg)] truncate">
                          {d.title}
                        </div>
                        <div className="text-[12px] text-[var(--warn)]">
                          Motivo: {d.reason}
                        </div>
                      </div>
                      <span className="font-mono-tui shrink-0 text-[12px] text-[var(--muted)] tabular-nums">
                        {d.score}/100
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Floating Compare Bar */}
      {selectedCompare.length >= 2 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-[12px] surface-raised border-[rgba(212,175,99,0.35)] shadow-[0_16px_40px_rgba(0,0,0,0.55)] flex items-center gap-4 text-[13px]">
          <span className="font-mono-tui text-[var(--dim)] tabular-nums">
            {selectedCompare.length} selecionados
          </span>
          <button
            type="button"
            onClick={() => onCompareWithAi(selectedCompare)}
            className="btn-primary h-8 px-3.5 text-[13px]"
          >
            <Sparkles size={14} strokeWidth={1.6} />
            <span>Comparar com IA ({selectedCompare.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSelectedCompare([])}
            className="btn-ghost h-8 px-2.5 text-[12px]"
          >
            Limpar
          </button>
        </div>
      )}
    </div>
  );
}
