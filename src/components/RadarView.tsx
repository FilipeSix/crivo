import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import type {
  DifficultyLevel,
  LanguageFilter,
  MaterialCard as MaterialCardModel,
  MaterialFormat,
  SearchRequest,
  SearchResponse,
  TelemetryEvent,
} from "../types/crivo";
import { AsciiBar } from "./AsciiBar";
import { BoxFrame } from "./BoxFrame";
import { EditorGutter } from "./EditorGutter";
import { SearchBar } from "./SearchBar";
import { TelemetryConsole } from "./TelemetryConsole";

interface RadarViewProps {
  loading: boolean;
  events: TelemetryEvent[];
  response: SearchResponse | null;
  error: string | null;
  savedUrls: Set<string>;
  drawerOpen?: boolean;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  onSearch: (req: SearchRequest) => void;
  onInspectUrl: (
    url: string,
    mustHave: string | null,
    language: LanguageFilter,
    level: DifficultyLevel
  ) => void;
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

function canonicalizeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = "";
    return u.toString().replace(/\/+$/, "").toLowerCase();
  } catch {
    return raw.trim().toLowerCase();
  }
}

function formatShort(format: MaterialFormat): string {
  switch (format) {
    case "video":
      return "video";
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
    .replace(/\s*min$/, "min")
    .replace(/\s*págs$/, "p")
    .replace(/h\s+(\d{2})m$/, "h$1");
}

function scoreTone(score: number): string {
  if (score >= 75) return "text-[var(--ok)]";
  if (score >= 55) return "text-[var(--warn)]";
  return "text-[var(--err)]";
}

export function RadarView({
  loading,
  events,
  response,
  error,
  savedUrls,
  drawerOpen = false,
  searchInputRef,
  onSearch,
  onInspectUrl,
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
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);

  const approved = response?.approved ?? [];
  const isIdleHero = !loading && !response && !error;

  useEffect(() => {
    setSelectedIndex(0);
    if (response) {
      setScanRunId((n) => n + 1);
    }
  }, [response]);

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

  function handleToggleCompare(card: MaterialCardModel) {
    setSelectedCompare((prev) => {
      const exists = prev.some((c) => c.id === card.id);
      if (exists) return prev.filter((c) => c.id !== card.id);
      if (prev.length >= 3) return prev;
      return [...prev, card];
    });
  }

  // fzf-style keyboard navigation: j/k, arrows, enter, x, s, space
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
        // Avoid double-triggering if focus is already on a button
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
          ? "min-h-[calc(100vh-48px)] max-w-[880px] mx-auto w-full flex flex-col justify-center -mt-[5vh] py-10 space-y-6"
          : "animate-header-settle pt-6 space-y-4 pb-20"
      }
    >
      {isIdleHero && <EditorGutter />}
      {isIdleHero && (
        <header data-protect-rect className="space-y-2">
          <h1
            style={{ "--hero-i": 0 } as CSSProperties}
            className="animate-hero-item text-[24px] font-bold text-[var(--fg)] leading-tight tracking-tight"
          >
            encontre material que realmente ensina.
          </h1>
          <p
            style={{ "--hero-i": 1 } as CSSProperties}
            className="animate-hero-item text-[14px] text-[var(--dim)] leading-relaxed"
          >
            digite um tema. o crivo descarta o que não presta e mostra só o que vale estudar.
          </p>
        </header>
      )}

      <div
        data-protect-rect
        style={isIdleHero ? ({ "--hero-i": 2 } as CSSProperties) : undefined}
        className={isIdleHero ? "animate-hero-item" : ""}
      >
        <SearchBar
          loading={loading}
          hero={isIdleHero}
          suggestions={SAMPLE_TOPICS}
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
        />
      </div>

      {isIdleHero && (
        <section
          aria-label="Sugestões de busca"
          style={{ "--hero-i": 3 } as CSSProperties}
          className="animate-hero-item space-y-1.5 text-[14px]"
        >
          <div className="text-[13px] text-[var(--dim)]">tente:</div>
          <div className="space-y-0.5">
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
                className="suggest-row w-full flex items-center gap-2.5 px-2.5 py-1.5 text-left text-[var(--fg)] hover:bg-[var(--bg-raised)] focus-visible:bg-[var(--bg-raised)] focus-visible:outline-none transition-colors cursor-pointer"
              >
                <span className="text-[var(--accent)] font-bold tabular-nums shrink-0">
                  {idx + 1}
                </span>
                <span
                  aria-hidden="true"
                  className="suggest-arrow text-[var(--dim)] shrink-0"
                >
                  ▸
                </span>
                <span>{topic}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {isIdleHero && (
        <p
          style={{ "--hero-i": 4 } as CSSProperties}
          className="animate-hero-item pt-2 text-center text-[13px] text-[var(--dim)]"
        >
          <span className="text-[var(--accent)]">1</span> digite um tema
          {"  "}→{"  "}
          <span className="text-[var(--accent)]">2</span> o crivo busca e filtra
          {"  "}→{"  "}
          <span className="text-[var(--accent)]">3</span> você estuda só o que ensina
        </p>
      )}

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
        <div className="p-3 border border-[var(--err)] bg-[var(--bg-raised)] text-[12px] text-[var(--err)]">
          [erro] {error}
        </div>
      )}

      {response && response.warnings.length > 0 && (
        <div className="p-2.5 border border-[var(--warn)] bg-[var(--bg-raised)] text-[12px] text-[var(--warn)] space-y-1">
          {response.warnings.map((w, i) => (
            <div key={i}>! {w}</div>
          ))}
        </div>
      )}

      {response && (
        <div className="space-y-4">
          {scanRunId === 1 && response.discarded.length > 0 && (
            <div className="text-[13px] text-[var(--dim)]">
              descartados: sem conteúdo suficiente, spam, duplicados
            </div>
          )}

          {response.expandedQueries.length > 0 && (
            <div className="text-[13px] text-[var(--dim)] truncate">
              {response.expandedQueries.join(" · ")}
            </div>
          )}

          {approved.length === 0 ? (
            <BoxFrame title="resultados" raised>
              <div className="py-5 text-center text-[13px] text-[var(--dim)] space-y-1.5">
                <div className="text-[var(--warn)] font-bold text-[14px]">
                  nenhum material passou no crivo
                </div>
                <p>
                  tente simplificar o termo de busca, ativar pt+en ou conferir os itens descartados abaixo.
                </p>
              </div>
            </BoxFrame>
          ) : (
            <>
              {/* fzf-style dense aligned list */}
              <div data-protect-rect>
              <BoxFrame
                title={`resultados (${approved.length})`}
                typewriterTitle
                right={
                  <span className="text-[13px] text-[var(--dim)]">
                    j/k navegar · espaço comparar · x raio-x
                  </span>
                }
              >
                <div
                  role="listbox"
                  aria-label="Resultados filtrados"
                  className="relative overflow-hidden divide-y divide-[var(--line)]/50 -mx-4 -my-1"
                >
                  {/* One-shot horizontal scanline sweep when search completes */}
                  {scanRunId > 0 && (
                    <div
                      key={`scan-${scanRunId}`}
                      aria-hidden="true"
                      className="animate-list-scan pointer-events-none absolute inset-0 z-10 border-t-2 border-[var(--accent)]"
                    />
                  )}

                  {/* Smoothly gliding ▌ selection indicator (GPU transform only) */}
                  {safeIndex >= 0 && (
                    <span
                      aria-hidden="true"
                      style={{ transform: `translateY(${railOffsetY}px)` }}
                      className="selection-rail-indicator pointer-events-none absolute left-3 top-0 z-10 text-[14px] leading-[22px] font-bold text-[var(--accent)]"
                    >
                      ▌
                    </span>
                  )}

                  {approved.map((card, index) => {
                    const isSelected = index === safeIndex;
                    const isCmp = selectedCompare.some((c) => c.id === card.id);
                    const cmpDisabled = !isCmp && selectedCompare.length >= 3;
                    const saved = isCardSaved(card);
                    const staggerIdx = Math.min(index, 14);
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
                        className={`animate-row-enter grid grid-cols-[14px_32px_28px_90px_50px_60px_28px_1fr] items-center gap-2 px-3 py-2 text-[14px] cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-[var(--bg-raised)]"
                            : "hover:bg-[var(--bg-raised)]/60"
                        }`}
                      >
                        <span aria-hidden="true" className="text-transparent">
                          ▌
                        </span>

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
                          className={`text-left text-[13px] cursor-pointer disabled:opacity-35 ${
                            isCmp
                              ? "text-[var(--accent)] font-bold"
                              : "text-[var(--dim)] hover:text-[var(--fg)]"
                          }`}
                        >
                          {isCmp ? "[x]" : "[ ]"}
                        </button>

                        <span
                          className={`text-right font-bold tabular-nums ${scoreTone(card.score)}`}
                        >
                          {String(card.score).padStart(2, "0")}
                        </span>

                        <AsciiBar
                          value={card.score}
                          blocks={10}
                          showPercent={false}
                          delayMs={staggerIdx * 28 + 60}
                        />

                        <span className="text-[13px] text-[var(--dim)]">
                          {formatShort(card.format)}
                        </span>

                        <span className="text-[13px] text-[var(--dim)] text-right tabular-nums">
                          {compactDuration(card.estimatedLabel)}
                        </span>

                        <span className="text-[13px] text-[var(--dim)]">
                          {card.language}
                        </span>

                        <span
                          className={`truncate ${
                            isSelected
                              ? "text-[var(--fg)] font-bold"
                              : "text-[var(--fg)]"
                          }`}
                        >
                          {saved && (
                            <span
                              title="Salvo na estante"
                              className="text-[var(--accent)] mr-1.5"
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
              </BoxFrame>
              </div>

              {/* Details panel ONLY for selected item */}
              {selectedCard && (
                <BoxFrame
                  title="detalhes"
                  raised
                  active
                  right={
                    <span className="text-[13px] text-[var(--dim)] tabular-nums">
                      {safeIndex + 1}/{approved.length}
                    </span>
                  }
                >
                  <div className="space-y-3 text-[13px]">
                    <div className="space-y-1">
                      <div className="text-[15px] font-bold text-[var(--fg)] leading-snug">
                        {selectedCard.title}
                      </div>
                      <div className="text-[var(--dim)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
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
                          · {selectedCard.isFree ? "gratuito" : "parcial"}
                        </span>
                      </div>
                    </div>

                    {selectedCard.delivers.length > 0 && (
                      <div className="space-y-1 text-[var(--fg)] text-[14px]">
                        {selectedCard.delivers.slice(0, 2).map((line, i) => (
                          <div key={i} className="leading-relaxed">
                            {line}
                          </div>
                        ))}
                      </div>
                    )}

                    {selectedCard.warnings.length > 0 && (
                      <div className="space-y-0.5 text-[var(--warn)]">
                        {selectedCard.warnings.slice(0, 2).map((warn, i) => (
                          <div key={i}>{warn}</div>
                        ))}
                      </div>
                    )}

                    <div className="pt-2.5 border-t border-[var(--line)] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-3 text-[13px]">
                        <button
                          type="button"
                          onClick={() =>
                            isCardSaved(selectedCard)
                              ? onOpenCard(selectedCard)
                              : onSaveCard(selectedCard)
                          }
                          className={`tui-action ${
                            isCardSaved(selectedCard)
                              ? "text-[var(--accent)] font-bold"
                              : ""
                          }`}
                        >
                          {isCardSaved(selectedCard)
                            ? "[✓ estante]"
                            : "[+ estante]"}
                        </button>

                        <button
                          type="button"
                          onClick={() => onOpenCard(selectedCard)}
                          className="tui-action font-bold text-[var(--accent)]"
                        >
                          [raio-x]
                        </button>

                        <button
                          type="button"
                          onClick={() => onOpenExternal(selectedCard.url)}
                          className="tui-action-dim"
                        >
                          [abrir ↗]
                        </button>
                      </div>

                      <span className="text-[13px] text-[var(--dim)]">
                        s estante · x raio-x · espaço comparar
                      </span>
                    </div>
                  </div>
                </BoxFrame>
              )}
            </>
          )}

          {response.discarded.length > 0 && (
            <BoxFrame
              title={`descartados (${response.discarded.length})`}
              raised
              right={
                <button
                  type="button"
                  onClick={() => setShowDiscarded((s) => !s)}
                  className="tui-action-dim text-[13px]"
                >
                  {showDiscarded
                    ? "▾ ocultar"
                    : `▸ Descartados pelo filtro (${response.discarded.length})`}
                </button>
              }
            >
              {showDiscarded ? (
                <div className="divide-y divide-[var(--line)]">
                  {response.discarded.map((d, i) => (
                    <div
                      key={`${d.url}-${i}`}
                      className="py-2 flex items-center justify-between gap-4 text-[13px]"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-[var(--fg)] truncate">{d.title}</div>
                        <div className="text-[var(--warn)]">
                          motivo: {d.reason}
                        </div>
                      </div>
                      <span className="shrink-0 text-[var(--dim)] tabular-nums">
                        {d.score}/100
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[13px] text-[var(--dim)]">
                  itens filtrados fora do crivo mínimo · clique acima para inspecionar motivos
                </div>
              )}
            </BoxFrame>
          )}
        </div>
      )}

      {selectedCompare.length >= 2 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 bg-[var(--bg-raised)] border border-[var(--accent)] flex items-center gap-4 text-[13px]">
          <span className="text-[var(--fg)]">
            {selectedCompare.length} selecionados
          </span>
          <button
            type="button"
            onClick={() => onCompareWithAi(selectedCompare)}
            className="tui-action font-bold text-[var(--accent)]"
          >
            [comparar com ia ({selectedCompare.length})]
          </button>
          <button
            type="button"
            onClick={() => setSelectedCompare([])}
            className="tui-action-dim"
          >
            [limpar]
          </button>
        </div>
      )}
    </div>
  );
}
