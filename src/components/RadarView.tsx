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
          ? "max-w-3xl mx-auto pt-10 md:pt-16 pb-16 space-y-8"
          : "space-y-5 pb-20"
      }
    >
      {/* Hero Header when Idle */}
      {isIdleHero && (
        <header className="text-center space-y-3.5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#34D399]/10 border border-[#34D399]/20 font-mono-tui text-[11px] text-[#34D399]">
            <span aria-hidden="true">◈</span>
            <span>CRIVO // CURADORIA DETERMINÍSTICA</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#EEF2F6] font-prose">
            Encontre material que realmente ensina.
          </h1>
          <p className="text-sm text-[#9BA3B0] font-prose max-w-xl mx-auto leading-relaxed">
            Varredura paralela em vídeos, papers, repositórios e guias técnicos — sem API paga e sem ruído de SEO.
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

      {/* Quick-Start Chips & Minimal Architecture Strip when Idle */}
      {isIdleHero && (
        <div className="space-y-8">
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
            <span className="text-[#5C6573] font-prose mr-1">Experimente:</span>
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
                className="px-3 py-1.5 rounded-lg border border-white/[0.08] bg-[#0E1217] text-[#C8D0DC] hover:border-[#34D399]/45 hover:text-[#34D399] hover:bg-[#34D399]/6 font-mono-tui text-[11px] cursor-pointer transition-colors"
              >
                › {topic}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
            <div className="p-4 rounded-xl bg-[#0C1015]/80 border border-white/[0.06] space-y-1.5">
              <div className="font-mono-tui text-[11px] text-[#34D399]">
                [01] Varredura paralela
              </div>
              <p className="text-xs text-[#9BA3B0] font-prose leading-relaxed">
                YouTube, arXiv, OpenAlex, GitHub, Hacker News, Wikipedia e dev.to em PT e EN.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#0C1015]/80 border border-white/[0.06] space-y-1.5">
              <div className="font-mono-tui text-[11px] text-[#38BDF8]">
                [02] Inspeção real
              </div>
              <p className="text-xs text-[#9BA3B0] font-prose leading-relaxed">
                Lê transcrições, PDFs e estrutura real do conteúdo antes de pontuar de 0 a 100.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#0C1015]/80 border border-white/[0.06] space-y-1.5">
              <div className="font-mono-tui text-[11px] text-[#F59E0B]">
                [03] Estante &amp; IA 1-clique
              </div>
              <p className="text-xs text-[#9BA3B0] font-prose leading-relaxed">
                Salve localmente em SQLite e leve o material limpo para qualquer IA gratuita.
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
        <div className="p-4 rounded-xl border border-[#FB7185]/35 bg-[#FB7185]/8 text-xs text-[#FB7185] font-mono-tui">
          [ERRO] {error}
        </div>
      )}

      {response && response.warnings.length > 0 && (
        <div className="p-3.5 rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/8 text-xs text-[#F59E0B] space-y-1 font-prose">
          {response.warnings.map((w, i) => (
            <div key={i}>⚠ {w}</div>
          ))}
        </div>
      )}

      {/* Results Header & Approved Grid */}
      {response && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9BA3B0] pb-1">
            <div className="flex items-center gap-2 font-mono-tui text-[11px]">
              <span className="text-[#34D399] font-semibold">
                {response.approved.length} APROVADOS
              </span>
              <span className="text-[#5C6573]">·</span>
              <span>{response.discarded.length} descartados</span>
              <span className="text-[#5C6573]">·</span>
              <span className="tabular-nums">
                {(response.elapsedMs / 1000).toFixed(1)}s
              </span>
            </div>
            {response.expandedQueries.length > 1 && (
              <div className="font-mono-tui text-[11px] text-[#5C6573]">
                PT↔EN: {response.expandedQueries.join(" | ")}
              </div>
            )}
          </div>

          {response.approved.length === 0 ? (
            <div className="tui-panel p-8 text-center text-xs text-[#9BA3B0] space-y-2">
              <div className="font-mono-tui text-[#F59E0B] font-semibold">
                [NENHUM MATERIAL PASSOU NO CRIVO]
              </div>
              <p className="font-prose">
                Tente simplificar o termo de busca, ativar PT+EN ou conferir os itens descartados abaixo.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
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

          {/* Discarded Section */}
          {response.discarded.length > 0 && (
            <div className="tui-panel overflow-hidden">
              <button
                type="button"
                onClick={() => setShowDiscarded((s) => !s)}
                className="w-full flex items-center justify-between px-4 py-3 text-xs text-[#9BA3B0] hover:text-[#EEF2F6] transition-colors cursor-pointer"
              >
                <span className="font-prose font-medium">
                  {showDiscarded ? "▾" : "▸"} Descartados pelo filtro (
                  {response.discarded.length})
                </span>
                <span className="font-mono-tui text-[11px] text-[#5C6573]">
                  transparência do crivo
                </span>
              </button>
              {showDiscarded && (
                <div className="border-t border-white/[0.06] divide-y divide-white/[0.05]">
                  {response.discarded.map((d, i) => (
                    <div
                      key={`${d.url}-${i}`}
                      className="px-4 py-3 flex items-center justify-between gap-4 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-[#C8D0DC] truncate font-prose">
                          {d.title}
                        </div>
                        <div className="text-[11px] text-[#F59E0B]/85 font-prose">
                          motivo: {d.reason}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono-tui text-[#5C6573] font-semibold tabular-nums">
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
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-xl bg-[#0E1319]/95 backdrop-blur-md border border-[#34D399]/50 shadow-2xl flex items-center gap-4 text-xs">
          <span className="text-[#EEF2F6] font-prose">
            {selectedCompare.length} materiais selecionados
          </span>
          <button
            type="button"
            onClick={() => onCompareWithAi(selectedCompare)}
            className="px-3.5 py-1.5 rounded-lg font-mono-tui font-semibold bg-[#34D399] text-[#080A0D] hover:bg-[#4ADE80] transition-colors cursor-pointer"
          >
            ⚡ COMPARAR COM IA ({selectedCompare.length})
          </button>
          <button
            type="button"
            onClick={() => setSelectedCompare([])}
            className="text-[#9BA3B0] hover:text-[#EEF2F6] font-mono-tui cursor-pointer"
          >
            limpar
          </button>
        </div>
      )}
    </div>
  );
}
