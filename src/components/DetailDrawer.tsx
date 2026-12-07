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
        }). Cole no Gemini, ChatGPT ou Claude gratuito.`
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
      className="fixed inset-0 z-50 flex justify-end bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-label={isCompareMode ? "Comparativo com IA" : "Raio-X do material"}
    >
      <div className="animate-drawer-in w-full max-w-2xl h-full bg-[var(--bg)] border-l border-[var(--line)] flex flex-col">
        {/* Drawer Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--line)] bg-[var(--bg-raised)] text-[13px]">
          <span className="font-bold text-[var(--fg)]">
            {isCompareMode
              ? `~/comparativo (${targetCards.length} materiais)`
              : "~/raio-x"}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-0.5 text-[var(--dim)] hover:bg-[var(--accent)] hover:text-[var(--bg)] transition-colors cursor-pointer"
          >
            [esc] fechar
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-[13px]">
          {isCompareMode ? (
            <div className="space-y-3">
              <p className="text-[13px] text-[var(--dim)]">
                materiais selecionados para comparação lado a lado:
              </p>
              {targetCards.map((c, idx) => (
                <div
                  key={c.id}
                  className="p-3.5 bg-[var(--bg-raised)] border border-[var(--line)] flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="text-[14px] font-bold text-[var(--fg)]">
                      #{idx + 1} · {c.title}
                    </div>
                    <div className="text-[13px] text-[var(--dim)]">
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
                    <h2 className="text-[16px] font-bold text-[var(--fg)] leading-snug">
                      {card.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--dim)]">
                      <span>{card.sourceLabel}</span>
                      {card.authorOrChannel && (
                        <span>· {card.authorOrChannel}</span>
                      )}
                      {card.publishedYear && <span>· {card.publishedYear}</span>}
                      <span>· {card.language}</span>
                      <span>· {card.estimatedLabel}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => onOpenExternal(card.url)}
                        className="px-2.5 py-1 text-[13px] font-bold border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--bg)] cursor-pointer transition-colors"
                      >
                        [abrir material original ↗]
                      </button>
                      {shelfItem && (
                        <span className="text-[13px] text-[var(--accent)]">
                          em #{shelfItem.collection}
                        </span>
                      )}
                    </div>
                  </div>
                  <ScoreRing score={card.score} />
                </div>

                {/* Detailed 4-Criterion Breakdown */}
                <section className="p-4 bg-[var(--bg-raised)] border border-[var(--line)] space-y-2.5">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-[var(--dim)]">critérios do crivo</span>
                    <span className="font-bold text-[var(--accent)] tabular-nums">
                      {card.score}/100
                    </span>
                  </div>
                  <div className="space-y-2">
                    {card.breakdown.coverage !== null ? (
                      <div className="flex justify-between items-center gap-3 text-[13px]">
                        <span className="text-[var(--fg)]">
                          cobertura real (40%)
                        </span>
                        <AsciiBar value={card.breakdown.coverage} blocks={10} />
                      </div>
                    ) : (
                      <div className="text-[13px] text-[var(--dim)]">
                        modo link direto sem foco (densidade 45% · confiança 35% · adequação 20%)
                      </div>
                    )}
                    <div className="flex justify-between items-center gap-3 text-[13px]">
                      <span className="text-[var(--fg)]">
                        densidade &amp; estrutura
                      </span>
                      <AsciiBar value={card.breakdown.density} blocks={10} />
                    </div>
                    <div className="flex justify-between items-center gap-3 text-[13px]">
                      <span className="text-[var(--fg)]">
                        confiança &amp; atualidade
                      </span>
                      <AsciiBar value={card.breakdown.trust} blocks={10} />
                    </div>
                    <div className="flex justify-between items-center gap-3 text-[13px]">
                      <span className="text-[var(--fg)]">
                        adequação ao estudo
                      </span>
                      <AsciiBar value={card.breakdown.studyFit} blocks={10} />
                    </div>
                  </div>
                </section>

                {/* Excerpts */}
                {card.excerpts.length > 0 && (
                  <section className="space-y-2">
                    <h3 className="text-[12px] text-[var(--dim)]">
                      trechos reais encontrados
                    </h3>
                    <div className="space-y-2">
                      {card.excerpts.map((ex, i) => (
                        <blockquote
                          key={i}
                          className="p-3 bg-[var(--bg-raised)] border-l-2 border-[var(--accent)] text-[12px] text-[var(--fg)] space-y-1 leading-relaxed"
                        >
                          <div className="text-[11px] text-[var(--dim)] flex items-center gap-2">
                            <span>conceito: {ex.concept}</span>
                            {ex.timestamp && (
                              <span className="text-[var(--accent)]">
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
                <section className="p-4 bg-[var(--bg-raised)] border border-[var(--line)] space-y-3">
                  <div className="flex items-center justify-between text-[12px]">
                    <h3 className="text-[var(--dim)]">estante pessoal</h3>
                    {shelfItem && (
                      <button
                        type="button"
                        onClick={() => onDeleteShelfItem(shelfItem.id)}
                        className="text-[var(--err)] hover:underline cursor-pointer"
                      >
                        [remover]
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[12px]">
                    <label className="text-[var(--dim)]">assunto:</label>
                    <input
                      type="text"
                      list="crivo-collections-list"
                      value={collectionInput}
                      onChange={(e) => setCollectionInput(e.target.value)}
                      className="flex-1 min-w-[140px] bg-[var(--bg)] border border-[var(--line)] px-2.5 py-1 text-[12px] text-[var(--fg)] focus:border-[var(--accent)] focus:outline-none"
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
                        className="px-2.5 py-1 font-bold border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--bg)] transition-colors cursor-pointer"
                      >
                        [+ salvar na estante]
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSaveNotes}
                        className="px-2.5 py-1 border border-[var(--line)] bg-[var(--bg)] text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                      >
                        [atualizar]
                      </button>
                    )}
                  </div>

                  {shelfItem && (
                    <>
                      <div className="inline-flex flex-wrap gap-1">
                        {STATUS_OPTIONS.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() =>
                              onUpdateShelfItem(shelfItem.id, st.id, null, null)
                            }
                            className={`px-2 py-0.5 text-[12px] border transition-colors cursor-pointer ${
                              shelfItem.status === st.id
                                ? "border-[var(--accent)] text-[var(--accent)] font-bold"
                                : "border-[var(--line)] text-[var(--dim)] hover:text-[var(--fg)]"
                            }`}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[12px] text-[var(--dim)]">
                          anotações de estudo:
                        </label>
                        <textarea
                          rows={3}
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="anote insights, timestamps importantes ou dúvidas..."
                          className="w-full bg-[var(--bg)] border border-[var(--line)] p-2.5 text-[12px] text-[var(--fg)] leading-relaxed focus:border-[var(--accent)] focus:outline-none"
                        />
                        <div className="flex items-center justify-between text-[12px]">
                          <span className="text-[var(--accent)]">
                            {notesSavedMsg ?? ""}
                          </span>
                          <button
                            type="button"
                            onClick={handleSaveNotes}
                            className="px-2.5 py-0.5 border border-[var(--line)] bg-[var(--bg)] text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                          >
                            [salvar anotações]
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
          <section className="p-4 bg-[var(--bg-raised)] border border-[var(--line)] space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[12px] font-bold text-[var(--accent)]">
                  ponte 1-clique para ia gratuita
                </h3>
                <p className="text-[12px] text-[var(--dim)] mt-0.5 leading-relaxed">
                  copia objetivo + conteúdo limpo pronto para colar no gemini, chatgpt ou claude web.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyPrompt}
                className="shrink-0 px-3 py-1.5 text-[12px] font-bold border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--bg)] cursor-pointer transition-colors"
              >
                [aprofundar com ia]
              </button>
            </div>

            {promptFeedback && (
              <div className="p-2.5 bg-[var(--bg)] border border-[var(--accent)] text-[12px] text-[var(--accent)]">
                ● {promptFeedback}
              </div>
            )}

            {aiError && (
              <div className="p-2.5 bg-[var(--bg)] border border-[var(--err)] text-[12px] text-[var(--err)]">
                [erro] {aiError}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[12px] text-[var(--dim)]">
                guardar resposta da ia na estante (salva o item automaticamente se ainda não estiver salvo):
              </label>
              <textarea
                rows={4}
                value={verdictText}
                onChange={(e) => setVerdictText(e.target.value)}
                placeholder="cole aqui o veredito da ia para guardar junto ao material..."
                className="w-full bg-[var(--bg)] border border-[var(--line)] p-2.5 text-[12px] text-[var(--fg)] leading-relaxed focus:border-[var(--accent)] focus:outline-none"
              />
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-[var(--accent)]">
                  {verdictSavedMsg ?? ""}
                </span>
                <button
                  type="button"
                  onClick={handleSaveVerdict}
                  disabled={!verdictText.trim()}
                  className="px-2.5 py-1 font-bold border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--bg)] disabled:opacity-40 transition-colors cursor-pointer"
                >
                  [salvar veredito]
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
