import { useEffect, useState } from "react";
import type {
  AiPromptBundle,
  MaterialCard,
  ShelfItem,
  ShelfStatus,
} from "../types/crivo";
import { AsciiBar } from "./AsciiBar";
import { ScoreRing } from "./AsciiRadar";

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
  { id: "toStudy", label: "Para estudar" },
  { id: "studying", label: "Estudando" },
  { id: "done", label: "Concluído" },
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
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-[3px]"
      role="dialog"
      aria-modal="true"
      aria-label={isCompareMode ? "Comparativo com IA" : "Raio-X do material"}
    >
      <div className="animate-drawer-in w-full max-w-2xl h-full bg-[#0B0E13] border-l border-white/[0.1] flex flex-col shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between px-6 py-3.5 border-b border-white/[0.07] bg-[#080A0D] text-xs">
          <div className="flex items-center gap-2 font-mono-tui">
            <span className="text-[#34D399]">◈</span>
            <span className="font-semibold text-[#EEF2F6] tracking-wide">
              {isCompareMode
                ? `COMPARATIVO IA · ${targetCards.length} MATERIAIS`
                : "RAIO-X DO MATERIAL"}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-md border border-white/[0.09] bg-white/[0.03] font-mono-tui text-[11px] text-[#9BA3B0] hover:text-[#EEF2F6] hover:border-[#34D399]/40 transition-colors cursor-pointer"
          >
            [ESC] FECHAR
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {isCompareMode ? (
            <div className="space-y-3">
              <p className="text-xs text-[#9BA3B0] font-prose">
                Materiais selecionados para comparação lado a lado:
              </p>
              {targetCards.map((c, idx) => (
                <div
                  key={c.id}
                  className="p-4 rounded-xl bg-[#10141B] border border-white/[0.07] flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="text-sm font-semibold text-[#EEF2F6] font-prose">
                      #{idx + 1} · {c.title}
                    </div>
                    <div className="text-xs text-[#9BA3B0] font-prose">
                      {c.sourceLabel} · {c.language} · {c.estimatedLabel}
                    </div>
                  </div>
                  <ScoreRing score={c.score} size="sm" />
                </div>
              ))}
            </div>
          ) : (
            card && (
              <>
                {/* Title & External Link */}
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 space-y-2">
                    <h2 className="text-lg font-semibold text-[#EEF2F6] leading-snug font-prose">
                      {card.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#9BA3B0] font-prose">
                      <span>{card.sourceLabel}</span>
                      {card.authorOrChannel && (
                        <span>· {card.authorOrChannel}</span>
                      )}
                      {card.publishedYear && <span>· {card.publishedYear}</span>}
                      <span>· {card.language}</span>
                      <span>· {card.estimatedLabel}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenExternal(card.url)}
                        className="px-3.5 py-1.5 rounded-lg text-xs font-mono-tui font-semibold bg-[#38BDF8]/15 border border-[#38BDF8]/40 text-[#38BDF8] hover:bg-[#38BDF8] hover:text-[#080A0D] cursor-pointer transition-colors"
                      >
                        ABRIR MATERIAL ORIGINAL ↗
                      </button>
                      {shelfItem && (
                        <span className="px-2.5 py-1 rounded-md text-[11px] font-mono-tui bg-[#34D399]/10 border border-[#34D399]/30 text-[#34D399]">
                          ✓ Em #{shelfItem.collection}
                        </span>
                      )}
                    </div>
                  </div>
                  <ScoreRing score={card.score} />
                </div>

                {/* Detailed 4-Criterion Breakdown */}
                <section className="p-4 rounded-xl bg-[#10141B] border border-white/[0.07] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono-tui text-[11px] text-[#9BA3B0] uppercase tracking-wider">
                      Critérios do Crivo
                    </span>
                    <span className="font-mono-tui text-sm font-semibold text-[#34D399] tabular-nums">
                      {card.score}/100
                    </span>
                  </div>
                  <div className="space-y-2">
                    {card.breakdown.coverage !== null ? (
                      <div className="flex justify-between items-center gap-3">
                        <span className="text-xs text-[#C8D0DC] font-prose">
                          Cobertura real (40%)
                        </span>
                        <AsciiBar value={card.breakdown.coverage} blocks={12} />
                      </div>
                    ) : (
                      <div className="text-xs text-[#38BDF8] font-prose">
                        Modo Link Direto sem foco (pesos: Densidade 45% · Confiança 35% · Adequação 20%)
                      </div>
                    )}
                    <div className="flex justify-between items-center gap-3">
                      <span className="text-xs text-[#C8D0DC] font-prose">
                        Densidade &amp; Estrutura
                      </span>
                      <AsciiBar value={card.breakdown.density} blocks={12} />
                    </div>
                    <div className="flex justify-between items-center gap-3">
                      <span className="text-xs text-[#C8D0DC] font-prose">
                        Confiança &amp; Atualidade
                      </span>
                      <AsciiBar value={card.breakdown.trust} blocks={12} />
                    </div>
                    <div className="flex justify-between items-center gap-3">
                      <span className="text-xs text-[#C8D0DC] font-prose">
                        Adequação ao Estudo
                      </span>
                      <AsciiBar value={card.breakdown.studyFit} blocks={12} />
                    </div>
                  </div>
                </section>

                {/* Excerpts */}
                {card.excerpts.length > 0 && (
                  <section className="space-y-2.5">
                    <h3 className="font-mono-tui text-[11px] uppercase tracking-wider text-[#9BA3B0]">
                      Trechos reais encontrados
                    </h3>
                    <div className="space-y-2.5">
                      {card.excerpts.map((ex, i) => (
                        <blockquote
                          key={i}
                          className="p-3.5 rounded-r-lg bg-[#0E1217] border-l-2 border-[#34D399] text-xs text-[#C8D0DC] font-prose space-y-1.5 leading-relaxed"
                        >
                          <div className="font-mono-tui text-[10px] text-[#34D399] flex items-center gap-2">
                            <span>conceito: {ex.concept}</span>
                            {ex.timestamp && (
                              <span className="px-1.5 py-0.5 rounded bg-[#34D399]/10 border border-[#34D399]/35">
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
                <section className="p-4 rounded-xl bg-[#10141B] border border-white/[0.07] space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h3 className="font-mono-tui text-[11px] uppercase tracking-wider text-[#9BA3B0]">
                      Estante Pessoal
                    </h3>
                    {shelfItem && (
                      <button
                        type="button"
                        onClick={() => onDeleteShelfItem(shelfItem.id)}
                        className="text-[11px] font-mono-tui text-[#FB7185] hover:underline cursor-pointer"
                      >
                        [remover]
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-xs text-[#9BA3B0] font-prose">
                      Assunto:
                    </label>
                    <input
                      type="text"
                      list="crivo-collections-list"
                      value={collectionInput}
                      onChange={(e) => setCollectionInput(e.target.value)}
                      className="flex-1 min-w-[140px] rounded-lg bg-[#080A0D] border border-white/[0.08] px-3 py-1.5 text-xs text-[#EEF2F6] focus:border-[#34D399]/50 focus:outline-none"
                    />
                    <datalist id="crivo-collections-list">
                      {Array.from(new Set(["Gerais", ...collections])).map(
                        (c) => (
                          <option key={c} value={c} />
                        )
                      )}
                    </datalist>
                    {!shelfItem ? (
                      <button
                        type="button"
                        onClick={() =>
                          onSaveToShelf(card, collectionInput || "Gerais")
                        }
                        className="px-3.5 py-1.5 rounded-lg text-xs font-mono-tui font-semibold bg-[#34D399] text-[#080A0D] hover:bg-[#4ADE80] transition-colors cursor-pointer"
                      >
                        + SALVAR NA ESTANTE
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSaveNotes}
                        className="px-3 py-1.5 rounded-lg text-xs font-mono-tui border border-white/[0.1] bg-white/[0.03] text-[#EEF2F6] hover:border-[#34D399]/40 hover:text-[#34D399] transition-colors cursor-pointer"
                      >
                        ATUALIZAR
                      </button>
                    )}
                  </div>

                  {shelfItem && (
                    <>
                      <div className="inline-flex flex-wrap gap-1 p-1 rounded-lg bg-[#080A0D] border border-white/[0.06]">
                        {STATUS_OPTIONS.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() =>
                              onUpdateShelfItem(shelfItem.id, st.id, null, null)
                            }
                            className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                              shelfItem.status === st.id
                                ? "bg-[#171E28] text-[#34D399]"
                                : "text-[#9BA3B0] hover:text-[#EEF2F6]"
                            }`}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>

                      <div className="space-y-2">
                        <label className="text-[11px] text-[#9BA3B0] font-prose">
                          Anotações de estudo:
                        </label>
                        <textarea
                          rows={3}
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="Anote insights, timestamps importantes ou dúvidas..."
                          className="w-full rounded-lg bg-[#080A0D] border border-white/[0.08] p-3 text-xs text-[#EEF2F6] font-prose leading-relaxed focus:border-[#34D399]/50 focus:outline-none"
                        />
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-[#34D399] font-prose">
                            {notesSavedMsg ?? ""}
                          </span>
                          <button
                            type="button"
                            onClick={handleSaveNotes}
                            className="px-3 py-1 rounded-lg text-[11px] border border-white/[0.1] bg-white/[0.03] text-[#EEF2F6] hover:border-[#34D399]/40 hover:text-[#34D399] transition-colors cursor-pointer"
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
          <section className="p-5 rounded-xl bg-[#0E1519] border border-[#34D399]/25 space-y-3.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-mono-tui text-xs font-semibold text-[#34D399] uppercase tracking-wider">
                  ⚡ Ponte 1-Clique para IA gratuita
                </h3>
                <p className="text-xs text-[#9BA3B0] font-prose mt-1 leading-relaxed">
                  Copia objetivo + conteúdo limpo pronto para colar no Gemini, ChatGPT ou Claude web.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyPrompt}
                className="shrink-0 px-3.5 py-2 rounded-lg font-mono-tui text-xs font-semibold bg-[#34D399] text-[#080A0D] hover:bg-[#4ADE80] cursor-pointer transition-colors"
              >
                APROFUNDAR COM IA
              </button>
            </div>

            {promptFeedback && (
              <div className="p-3 rounded-lg bg-[#34D399]/10 border border-[#34D399]/30 text-xs text-[#34D399] font-prose">
                ✓ {promptFeedback}
              </div>
            )}

            {aiError && (
              <div className="p-3 rounded-lg bg-[#FB7185]/10 border border-[#FB7185]/35 text-xs text-[#FB7185] font-mono-tui">
                [ERRO] {aiError}
              </div>
            )}

            <div className="space-y-2">
              <label className="text-[11px] text-[#9BA3B0] font-prose">
                Guardar resposta da IA na Estante (salva o item automaticamente se ainda não estiver salvo):
              </label>
              <textarea
                rows={4}
                value={verdictText}
                onChange={(e) => setVerdictText(e.target.value)}
                placeholder="Cole aqui o veredito da IA para guardar junto ao material..."
                className="w-full rounded-lg bg-[#080A0D] border border-white/[0.08] p-3 text-xs text-[#EEF2F6] font-prose leading-relaxed focus:border-[#34D399]/50 focus:outline-none"
              />
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[#34D399] font-prose">
                  {verdictSavedMsg ?? ""}
                </span>
                <button
                  type="button"
                  onClick={handleSaveVerdict}
                  disabled={!verdictText.trim()}
                  className="px-3.5 py-1.5 rounded-lg font-mono-tui text-xs font-semibold border border-[#34D399]/50 bg-[#34D399]/12 text-[#34D399] hover:bg-[#34D399] hover:text-[#080A0D] disabled:opacity-40 transition-colors cursor-pointer"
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
