import { useEffect, useState } from "react";
import type {
  AiPromptBundle,
  MaterialCard,
  ShelfItem,
  ShelfStatus,
} from "../types/crivo";
import { AsciiBar } from "./AsciiBar";

interface DetailDrawerProps {
  card: MaterialCard | null;
  compareCards?: MaterialCard[];
  shelfItem: ShelfItem | null;
  collections: string[];
  goal: string;
  onClose: () => void;
  onOpenExternal: (url: string) => void;
  onSaveToShelf: (card: MaterialCard, collection: string) => Promise<void> | void;
  onUpdateShelfItem: (
    id: string,
    status: ShelfStatus | null,
    collection: string | null,
    notes: string | null
  ) => Promise<void> | void;
  onDeleteShelfItem: (id: string) => Promise<void> | void;
  onCopyAiPrompt: (goal: string, cards: MaterialCard[]) => Promise<AiPromptBundle>;
  onSaveVerdict: (cards: MaterialCard[], verdict: string) => Promise<void>;
}

const STATUS_OPTIONS: { id: ShelfStatus; label: string }[] = [
  { id: "toStudy", label: "PARA ESTUDAR" },
  { id: "studying", label: "ESTUDANDO" },
  { id: "done", label: "CONCLUÍDO" },
];

export function DetailDrawer({
  card,
  compareCards,
  shelfItem,
  collections,
  goal,
  onClose,
  onOpenExternal,
  onSaveToShelf,
  onUpdateShelfItem,
  onDeleteShelfItem,
  onCopyAiPrompt,
  onSaveVerdict,
}: DetailDrawerProps) {
  const isCompareMode = (compareCards?.length ?? 0) >= 2;
  const targetCards = isCompareMode ? compareCards! : card ? [card] : [];

  const [collectionInput, setCollectionInput] = useState(
    shelfItem?.collection || "Gerais"
  );
  const [notes, setNotes] = useState(shelfItem?.notes || "");
  const [verdictText, setVerdictText] = useState(shelfItem?.aiVerdict || "");
  const [promptFeedback, setPromptFeedback] = useState<string | null>(null);
  const [verdictSavedMsg, setVerdictSavedMsg] = useState<string | null>(null);
  const [notesSavedMsg, setNotesSavedMsg] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  // Reset transient feedback only when viewing a different URL or switching compare mode
  useEffect(() => {
    setPromptFeedback(null);
    setVerdictSavedMsg(null);
    setNotesSavedMsg(null);
    setAiError(null);
    setCollectionInput(shelfItem?.collection || "Gerais");
    setNotes(shelfItem?.notes || "");
    setVerdictText(shelfItem?.aiVerdict || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card?.url, isCompareMode]);

  useEffect(() => {
    if (shelfItem) {
      setCollectionInput(shelfItem.collection);
      setNotes(shelfItem.notes);
      if (shelfItem.aiVerdict !== null) {
        setVerdictText(shelfItem.aiVerdict);
      }
    }
  }, [shelfItem]);

  if (!card && !isCompareMode) return null;

  async function handleCopyPrompt() {
    setAiError(null);
    try {
      const bundle = await onCopyAiPrompt(goal, targetCards);
      setPromptFeedback(
        `Prompt copiado (${bundle.charCount} chars · ${bundle.itemCount} ${
          bundle.itemCount === 1 ? "material" : "materiais"
        }). Cole no Gemini, ChatGPT ou Claude gratuito!`
      );
    } catch (err) {
      setAiError(`Falha ao gerar/copiar prompt: ${String(err)}`);
    }
  }

  async function handleSaveVerdict() {
    if (!verdictText.trim()) return;
    setAiError(null);
    try {
      await onSaveVerdict(targetCards, verdictText.trim());
      setVerdictSavedMsg(
        isCompareMode
          ? "Veredito salvo e anexado a todos os materiais comparados na Estante!"
          : "Veredito salvo na Estante!"
      );
    } catch (err) {
      setAiError(`Falha ao salvar veredito: ${String(err)}`);
    }
  }

  async function handleSaveNotes() {
    if (!shelfItem) return;
    await onUpdateShelfItem(shelfItem.id, null, collectionInput, notes);
    setNotesSavedMsg("Anotações salvas.");
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={isCompareMode ? "Comparativo com IA" : "Raio-X do material"}
    >
      <div className="w-full max-w-2xl h-full bg-[#0C0F13] border-l border-[#34D399]/40 flex flex-col shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-[#242B35] bg-[#0A0C0E] text-xs">
          <div className="flex items-center gap-2">
            <span className="text-[#34D399]">┌─</span>
            <span className="font-bold text-[#E6EDF3]">
              {isCompareMode
                ? `COMPARATIVO IA (${targetCards.length} MATERIAIS)`
                : "RAIO-X COMPLETO"}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-0.5 border border-[#242B35] text-[#8B949E] hover:text-[#E6EDF3] hover:border-[#34D399] cursor-pointer"
          >
            [ESC] FECHAR
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {isCompareMode ? (
            <div className="space-y-3">
              <p className="text-xs text-[#8B949E]">
                Materiais selecionados para comparação lado a lado:
              </p>
              {targetCards.map((c, idx) => (
                <div
                  key={c.id}
                  className="p-3 bg-[#111418] border border-[#242B35] flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-xs font-semibold text-[#E6EDF3]">
                      #{idx + 1} · {c.title}
                    </div>
                    <div className="text-[11px] text-[#6E7681]">
                      {c.sourceLabel} · {c.language} · {c.estimatedLabel}
                    </div>
                  </div>
                  <span className="text-sm font-bold text-[#34D399]">{c.score}/100</span>
                </div>
              ))}
            </div>
          ) : (
            card && (
              <>
                {/* Title & External Link */}
                <div className="space-y-2">
                  <h2 className="text-base font-bold text-[#E6EDF3] leading-snug">
                    {card.title}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#8B949E]">
                    <span>{card.sourceLabel}</span>
                    {card.authorOrChannel && <span>· {card.authorOrChannel}</span>}
                    {card.publishedYear && <span>· {card.publishedYear}</span>}
                    <span>· {card.language}</span>
                    <span>· {card.estimatedLabel}</span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenExternal(card.url)}
                      className="px-3 py-1.5 text-xs font-bold border border-[#38BDF8] bg-[#38BDF8]/15 text-[#38BDF8] hover:bg-[#38BDF8] hover:text-[#0A0C0E] cursor-pointer transition-colors"
                    >
                      ABRIR MATERIAL ORIGINAL ↗
                    </button>
                  </div>
                </div>

                {/* Detailed Breakdown */}
                <section className="p-4 bg-[#111418] border border-[#242B35] space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#8B949E] uppercase tracking-wider">
                      CRITÉRIOS DO CRIVO
                    </span>
                    <span className="text-base font-bold text-[#34D399]">
                      {card.score}/100
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {card.breakdown.coverage !== null ? (
                      <div className="flex justify-between items-center">
                        <span className="text-xs text-[#C9D1D9]">
                          Cobertura real (40%)
                        </span>
                        <AsciiBar value={card.breakdown.coverage} blocks={12} />
                      </div>
                    ) : (
                      <div className="text-xs text-[#38BDF8]">
                        Modo Link Direto sem foco (pesos: Densidade 45% · Confiança 35% · Adequação 20%)
                      </div>
                    )}
                    <div className="flex justify-between items-center">
                      <span className="text-xs text-[#C9D1D9]">
                        Densidade & Estrutura
                      </span>
                      <AsciiBar value={card.breakdown.density} blocks={12} />
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-xs text-[#C9D1D9]">
                        Confiança & Atualidade
                      </span>
                      <AsciiBar value={card.breakdown.trust} blocks={12} />
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-xs text-[#C9D1D9]">
                        Adequação ao Estudo
                      </span>
                      <AsciiBar value={card.breakdown.studyFit} blocks={12} />
                    </div>
                  </div>
                </section>

                {/* Excerpts */}
                {card.excerpts.length > 0 && (
                  <section className="space-y-2">
                    <h3 className="text-xs uppercase tracking-wider text-[#8B949E]">
                      TRECHOS REAIS ENCONTRADOS
                    </h3>
                    <div className="space-y-2">
                      {card.excerpts.map((ex, i) => (
                        <blockquote
                          key={i}
                          className="p-3 bg-[#0A0C0E] border-l-2 border-[#34D399] text-xs text-[#C9D1D9] font-prose space-y-1"
                        >
                          <div className="font-mono-tui text-[10px] text-[#34D399] flex items-center gap-2">
                            <span>conceito: {ex.concept}</span>
                            {ex.timestamp && (
                              <span className="px-1.5 py-0.5 bg-[#34D399]/10 border border-[#34D399]/40">
                                @{ex.timestamp}
                              </span>
                            )}
                          </div>
                          <p>“{ex.text}”</p>
                        </blockquote>
                      ))}
                    </div>
                  </section>
                )}

                {/* Shelf & Notes Controls */}
                <section className="p-4 bg-[#111418] border border-[#242B35] space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs uppercase tracking-wider text-[#8B949E]">
                      ESTANTE PESSOAL
                    </h3>
                    {shelfItem && (
                      <button
                        type="button"
                        onClick={() => onDeleteShelfItem(shelfItem.id)}
                        className="text-[11px] text-[#FB7185] hover:underline cursor-pointer"
                      >
                        [remover]
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-xs text-[#8B949E]">Assunto:</label>
                    <input
                      type="text"
                      list="crivo-collections-list"
                      value={collectionInput}
                      onChange={(e) => setCollectionInput(e.target.value)}
                      className="flex-1 min-w-[140px] bg-[#0A0C0E] border border-[#242B35] px-2.5 py-1 text-xs text-[#E6EDF3] focus:border-[#34D399] focus:outline-none"
                    />
                    <datalist id="crivo-collections-list">
                      {Array.from(new Set(["Gerais", ...collections])).map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                    {!shelfItem ? (
                      <button
                        type="button"
                        onClick={() => onSaveToShelf(card, collectionInput || "Gerais")}
                        className="px-3 py-1 text-xs font-bold border border-[#34D399] bg-[#34D399]/15 text-[#34D399] hover:bg-[#34D399] hover:text-[#0A0C0E] cursor-pointer"
                      >
                        + SALVAR NA ESTANTE
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSaveNotes}
                        className="px-3 py-1 text-xs border border-[#242B35] text-[#C9D1D9] hover:border-[#34D399] hover:text-[#34D399] cursor-pointer"
                      >
                        ATUALIZAR
                      </button>
                    )}
                  </div>

                  {shelfItem && (
                    <>
                      <div className="flex flex-wrap gap-1.5">
                        {STATUS_OPTIONS.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() =>
                              onUpdateShelfItem(shelfItem.id, st.id, null, null)
                            }
                            className={`px-2.5 py-1 text-[11px] border cursor-pointer transition-colors ${
                              shelfItem.status === st.id
                                ? "border-[#34D399] bg-[#34D399]/15 text-[#34D399] font-bold"
                                : "border-[#242B35] text-[#8B949E] hover:text-[#E6EDF3]"
                            }`}
                          >
                            [{st.label}]
                          </button>
                        ))}
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[11px] text-[#8B949E]">
                          Anotações de estudo:
                        </label>
                        <textarea
                          rows={3}
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="Anote insights, timestamps importantes ou dúvidas..."
                          className="w-full bg-[#0A0C0E] border border-[#242B35] p-2.5 text-xs text-[#E6EDF3] font-prose focus:border-[#34D399] focus:outline-none"
                        />
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-[#34D399]">
                            {notesSavedMsg ?? ""}
                          </span>
                          <button
                            type="button"
                            onClick={handleSaveNotes}
                            className="px-2.5 py-1 text-[11px] border border-[#242B35] text-[#C9D1D9] hover:border-[#34D399] hover:text-[#34D399] cursor-pointer"
                          >
                            Salvar anotações
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </section>
              </>
            )
          )}

          {/* 1-Click Free AI Bridge */}
          <section className="p-4 bg-[#10161B] border border-[#34D399]/35 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-[#34D399] uppercase tracking-wider">
                  ⚡ PONTE 1-CLIQUE PARA IA GRATUITA
                </h3>
                <p className="text-[11px] text-[#8B949E] mt-0.5">
                  Copia o objetivo + conteúdo limpo pronto para colar no Gemini, ChatGPT ou Claude web.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyPrompt}
                className="shrink-0 px-3 py-1.5 text-xs font-bold border border-[#34D399] bg-[#34D399]/15 text-[#34D399] hover:bg-[#34D399] hover:text-[#0A0C0E] cursor-pointer transition-colors"
              >
                APROFUNDAR COM IA
              </button>
            </div>

            {promptFeedback && (
              <div className="p-2.5 bg-[#34D399]/10 border border-[#34D399]/40 text-xs text-[#34D399]">
                ✓ {promptFeedback}
              </div>
            )}

            {aiError && (
              <div className="p-2.5 bg-[#FB7185]/10 border border-[#FB7185]/40 text-xs text-[#FB7185]">
                [ERRO] {aiError}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[11px] text-[#8B949E]">
                Guardar resposta da IA na Estante (salva o item automaticamente se ainda não estiver salvo):
              </label>
              <textarea
                rows={4}
                value={verdictText}
                onChange={(e) => setVerdictText(e.target.value)}
                placeholder="Cole aqui o veredito da IA para guardar junto ao material..."
                className="w-full bg-[#0A0C0E] border border-[#242B35] p-2.5 text-xs text-[#E6EDF3] font-prose focus:border-[#34D399] focus:outline-none"
              />
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[#34D399]">
                  {verdictSavedMsg ?? ""}
                </span>
                <button
                  type="button"
                  onClick={handleSaveVerdict}
                  disabled={!verdictText.trim()}
                  className="px-3 py-1 text-xs font-bold border border-[#34D399]/70 text-[#34D399] hover:bg-[#34D399] hover:text-[#0A0C0E] disabled:opacity-40 cursor-pointer"
                >
                  SALVAR VEREDITO
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
