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
  "banco de dados vetorial na prática",
  "rust async tokio fundamentos",
  "redes neurais transformers explicação",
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

  function handleToggleCompare(card: MaterialCardModel) {
    setSelectedCompare((prev) => {
      const exists = prev.some((c) => c.id === card.id);
      if (exists) return prev.filter((c) => c.id !== card.id);
      if (prev.length >= 3) return prev;
      return [...prev, card];
    });
  }

  return (
    <div className="space-y-5 pb-20">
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

      <TelemetryConsole events={events} active={loading} />

      {error && (
        <div className="p-3.5 border border-[#FB7185]/50 bg-[#FB7185]/10 text-xs text-[#FB7185]">
          [ERRO] {error}
        </div>
      )}

      {response && response.warnings.length > 0 && (
        <div className="p-3 border border-[#F59E0B]/40 bg-[#F59E0B]/10 text-xs text-[#F59E0B] space-y-1">
          {response.warnings.map((w, i) => (
            <div key={i}>⚠ {w}</div>
          ))}
        </div>
      )}

      {/* Empty Welcome Screen */}
      {!loading && !response && !error && (
        <div className="tui-panel p-6 text-center space-y-4">
          <pre className="inline-block text-left text-[11px] leading-snug text-[#34D399]/80">
{`┌─────────────────────────────────────────────────────────┐
│  [RADAR PRONTO]                                         │
│  • Busca paralela em YouTube, arXiv, OpenAlex, GitHub,  │
│    Hacker News, Wikipedia e dev.to (PT + EN)            │
│  • Inspeção real de conteúdo, transcrições e PDFs       │
│  • Zero API paga · Estante local em SQLite              │
└─────────────────────────────────────────────────────────┘`}
          </pre>
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
            <span className="text-[#6E7681]">Experimente:</span>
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
                className="px-2.5 py-1 border border-[#242B35] bg-[#0A0C0E] text-[#C9D1D9] hover:border-[#34D399] hover:text-[#34D399] cursor-pointer transition-colors"
              >
                &gt; {topic}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Results Header & Approved Grid */}
      {response && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8B949E] border-b border-[#1D232C] pb-2">
            <div className="flex items-center gap-2">
              <span className="text-[#34D399] font-bold">
                {response.approved.length} APROVADOS
              </span>
              <span>·</span>
              <span>{response.discarded.length} descartados</span>
              <span>·</span>
              <span>{(response.elapsedMs / 1000).toFixed(1)}s</span>
            </div>
            {response.expandedQueries.length > 1 && (
              <div className="text-[11px] text-[#6E7681]">
                PT↔EN: {response.expandedQueries.join(" | ")}
              </div>
            )}
          </div>

          {response.approved.length === 0 ? (
            <div className="tui-panel p-6 text-center text-xs text-[#8B949E] space-y-2">
              <div className="text-[#F59E0B] font-bold">
                [NENHUM MATERIAL PASSOU NO CRIVO]
              </div>
              <p>
                Tente simplificar o termo de busca, ativar PT+EN ou conferir os itens descartados abaixo.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {response.approved.map((card, index) => (
                <MaterialCard
                  key={card.id}
                  card={card}
                  index={index}
                  isSaved={
                    savedUrls.has(card.url) ||
                    savedUrls.has(canonicalizeUrl(card.url))
                  }
                  isSelectedForCompare={selectedCompare.some((c) => c.id === card.id)}
                  compareDisabled={selectedCompare.length >= 3}
                  onToggleCompare={handleToggleCompare}
                  onOpenDetail={onOpenCard}
                  onSave={onSaveCard}
                  onOpenExternal={onOpenExternal}
                />
              ))}
            </div>
          )}

          {/* Discarded Section */}
          {response.discarded.length > 0 && (
            <div className="tui-panel">
              <button
                type="button"
                onClick={() => setShowDiscarded((s) => !s)}
                className="w-full flex items-center justify-between px-4 py-2.5 text-xs text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer"
              >
                <span>
                  {showDiscarded ? "▾" : "▸"} Descartados pelo filtro ({response.discarded.length})
                </span>
                <span className="text-[11px] text-[#6E7681]">
                  transparência do crivo
                </span>
              </button>
              {showDiscarded && (
                <div className="border-t border-[#1E252F] divide-y divide-[#1A2029]">
                  {response.discarded.map((d, i) => (
                    <div
                      key={`${d.url}-${i}`}
                      className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="text-[#8B949E] truncate">{d.title}</div>
                        <div className="text-[11px] text-[#F59E0B]/85">
                          motivo: {d.reason}
                        </div>
                      </div>
                      <span className="shrink-0 text-[#6E7681] font-bold">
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
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 bg-[#0D1117] border border-[#34D399] shadow-2xl flex items-center gap-4 text-xs">
          <span className="text-[#C9D1D9]">
            {selectedCompare.length} materiais selecionados
          </span>
          <button
            type="button"
            onClick={() => onCompareWithAi(selectedCompare)}
            className="px-3 py-1 font-bold bg-[#34D399] text-[#0A0C0E] hover:bg-[#10B981] cursor-pointer"
          >
            ⚡ COMPARAR COM IA ({selectedCompare.length})
          </button>
          <button
            type="button"
            onClick={() => setSelectedCompare([])}
            className="text-[#8B949E] hover:text-[#E6EDF3] cursor-pointer"
          >
            [limpar]
          </button>
        </div>
      )}
    </div>
  );
}
