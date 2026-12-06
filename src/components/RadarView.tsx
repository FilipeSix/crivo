import { useState, type RefObject } from "react";
import type {
  DifficultyLevel,
  LanguageFilter,
  MaterialCard as MaterialCardModel,
  SearchRequest,
  SearchResponse,
  TelemetryEvent,
} from "../types/crivo";
import { MaterialCard } from "./MaterialCard";
import { SearchBar } from "./SearchBar";
import { TelemetryConsole } from "./TelemetryConsole";

interface RadarViewProps {
  loading: boolean;
  events: TelemetryEvent[];
  response: SearchResponse | null;
  error: string | null;
  savedUrls: Set<string>;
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

export function RadarView({
  loading,
  events,
  response,
  error,
  savedUrls,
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

  const isIdleHero = !loading && !response && !error;

  function handleToggleCompare(card: MaterialCardModel) {
    setSelectedCompare((prev) => {
      const exists = prev.some((c) => c.id === card.id);
      if (exists) return prev.filter((c) => c.id !== card.id);
      if (prev.length >= 3) return prev;
      return [...prev, card];
    });
  }

  return (
    <div
      className={
        isIdleHero
          ? "max-w-3xl mx-auto pt-10 md:pt-14 pb-16 space-y-6"
          : "space-y-4 pb-20"
      }
    >
      {isIdleHero && (
        <header className="space-y-2">
          <div className="text-[12px] text-[var(--dim)]">~/radar</div>
          <h1 className="text-[16px] font-bold text-[var(--fg)]">
            encontre material que realmente ensina.
          </h1>
          <p className="text-[13px] text-[var(--dim)] leading-relaxed">
            varredura paralela em cursos, vídeos, livros e guias — sem api paga e sem ruído.
          </p>
        </header>
      )}

      <SearchBar
        loading={loading}
        inputRef={searchInputRef}
        onSearch={(req) => {
          setSelectedCompare([]);
          setShowDiscarded(false);
          onSearch(req);
        }}
        onInspectUrl={(url, mh, lang, lvl) => {
          setSelectedCompare([]);
          setShowDiscarded(false);
          onInspectUrl(url, mh, lang, lvl);
        }}
      />

      {isIdleHero && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <span className="text-[var(--dim)]">experimente:</span>
            {SAMPLE_TOPICS.map((topic) => (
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
                className="px-2.5 py-1 border border-[var(--line)] bg-[var(--bg-raised)] text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer transition-colors"
              >
                ❯ {topic}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3.5 bg-[var(--bg-raised)] border border-[var(--line)] space-y-1">
              <div className="text-[12px] text-[var(--accent)] font-bold">
                01 varredura paralela
              </div>
              <p className="text-[12px] text-[var(--dim)] leading-relaxed">
                youtube, web educacional, github, open library e hacker news em pt e en.
              </p>
            </div>
            <div className="p-3.5 bg-[var(--bg-raised)] border border-[var(--line)] space-y-1">
              <div className="text-[12px] text-[var(--accent)] font-bold">
                02 inspeção real
              </div>
              <p className="text-[12px] text-[var(--dim)] leading-relaxed">
                lê transcrições, pdfs e estrutura real do conteúdo antes de pontuar.
              </p>
            </div>
            <div className="p-3.5 bg-[var(--bg-raised)] border border-[var(--line)] space-y-1">
              <div className="text-[12px] text-[var(--accent)] font-bold">
                03 estante &amp; ia 1-clique
              </div>
              <p className="text-[12px] text-[var(--dim)] leading-relaxed">
                salve localmente em sqlite e leve o material limpo para qualquer ia gratuita.
              </p>
            </div>
          </div>
        </div>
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
        <div className="p-3 border border-[var(--warn)] bg-[var(--bg-raised)] text-[12px] text-[var(--warn)] space-y-1">
          {response.warnings.map((w, i) => (
            <div key={i}>! {w}</div>
          ))}
        </div>
      )}

      {response && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--dim)] pb-1 border-b border-[var(--line)]">
            <div className="flex items-center gap-2">
              <span className="text-[var(--accent)] font-bold">
                {response.approved.length} aprovados
              </span>
              <span>·</span>
              <span>{response.discarded.length} descartados</span>
              <span>·</span>
              <span className="tabular-nums">
                {(response.elapsedMs / 1000).toFixed(1)}s
              </span>
            </div>
            {response.expandedQueries.length > 0 && (
              <div className="text-[12px] text-[var(--dim)] truncate">
                {response.expandedQueries.join(" | ")}
              </div>
            )}
          </div>

          {response.approved.length === 0 ? (
            <div className="tui-panel p-6 text-center text-[12px] text-[var(--dim)] space-y-2">
              <div className="text-[var(--warn)] font-bold">
                nenhum material passou no crivo
              </div>
              <p>
                tente simplificar o termo de busca, ativar pt+en ou conferir os itens descartados abaixo.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {response.approved.map((card, index) => (
                <MaterialCard
                  key={card.id}
                  card={card}
                  index={index}
                  isSaved={
                    savedUrls.has(card.url) ||
                    savedUrls.has(canonicalizeUrl(card.url))
                  }
                  isSelectedForCompare={selectedCompare.some(
                    (c) => c.id === card.id
                  )}
                  compareDisabled={selectedCompare.length >= 3}
                  onToggleCompare={handleToggleCompare}
                  onOpenDetail={onOpenCard}
                  onSave={onSaveCard}
                  onOpenExternal={onOpenExternal}
                />
              ))}
            </div>
          )}

          {response.discarded.length > 0 && (
            <div className="tui-panel overflow-hidden">
              <button
                type="button"
                onClick={() => setShowDiscarded((s) => !s)}
                className="w-full flex items-center justify-between px-4 py-2.5 text-[12px] text-[var(--dim)] hover:text-[var(--fg)] transition-colors cursor-pointer"
              >
                <span>
                  {showDiscarded ? "▾" : "▸"} Descartados pelo filtro (
                  {response.discarded.length})
                </span>
                <span>transparência do crivo</span>
              </button>
              {showDiscarded && (
                <div className="border-t border-[var(--line)] divide-y divide-[var(--line)]">
                  {response.discarded.map((d, i) => (
                    <div
                      key={`${d.url}-${i}`}
                      className="px-4 py-2.5 flex items-center justify-between gap-4 text-[12px]"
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
              )}
            </div>
          )}
        </div>
      )}

      {selectedCompare.length >= 2 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 px-4 py-2 bg-[var(--bg-raised)] border border-[var(--accent)] flex items-center gap-4 text-[12px]">
          <span className="text-[var(--fg)]">
            {selectedCompare.length} materiais selecionados
          </span>
          <button
            type="button"
            onClick={() => onCompareWithAi(selectedCompare)}
            className="px-2.5 py-1 font-bold bg-[var(--accent)] text-[var(--bg)] hover:opacity-90 transition-opacity cursor-pointer"
          >
            comparar com ia ({selectedCompare.length})
          </button>
          <button
            type="button"
            onClick={() => setSelectedCompare([])}
            className="text-[var(--dim)] hover:text-[var(--fg)] cursor-pointer"
          >
            [limpar]
          </button>
        </div>
      )}
    </div>
  );
}
