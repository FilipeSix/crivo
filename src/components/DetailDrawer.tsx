import {
  BookmarkPlus,
  Copy,
  ExternalLink,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type {
  AiAnalysisMode,
  AiAnalysisResult,
  AiPromptBundle,
  AiProvider,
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
  onSaveToShelf: (
    card: MaterialCard,
    collection: string
  ) => Promise<void> | void;
  onUpdateShelfItem: (
    id: string,
    status: ShelfStatus | null,
    collection: string | null,
    notes: string | null
  ) => Promise<void> | void;
  onDeleteShelfItem: (id: string) => Promise<void> | void;
  onCopyAiPrompt: (
    goal: string,
    cards: MaterialCard[],
    mode?: AiAnalysisMode
  ) => Promise<AiPromptBundle>;
  onSaveVerdict: (cards: MaterialCard[], verdict: string) => Promise<void>;
  aiProvider?: AiProvider;
  onAnalyzeWithAi?: (
    goal: string,
    cards: MaterialCard[],
    mode: AiAnalysisMode
  ) => Promise<AiAnalysisResult>;
  onOpenSettings?: () => void;
}

const STATUS_OPTIONS: { id: ShelfStatus; label: string }[] = [
  { id: "toStudy", label: "Para estudar" },
  { id: "studying", label: "Estudando" },
  { id: "done", label: "Concluído" },
];

const AI_MODE_OPTIONS: { id: AiAnalysisMode; label: string }[] = [
  { id: "verdict", label: "Veredito" },
  { id: "summary", label: "Resumo" },
  { id: "studyPlan", label: "Roteiro" },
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
  aiProvider = "none",
  onAnalyzeWithAi,
  onOpenSettings,
}: DetailDrawerProps) {
  const isCompareMode = (compareCards?.length ?? 0) >= 2;
  const targetCards = isCompareMode ? compareCards! : card ? [card] : [];

  const [collectionInput, setCollectionInput] = useState(
    shelfItem?.collection || "Gerais"
  );
  const [notes, setNotes] = useState(shelfItem?.notes || "");
  const [verdictText, setVerdictText] = useState(shelfItem?.aiVerdict || "");
  const [aiMode, setAiMode] = useState<AiAnalysisMode>("verdict");
  const [analyzing, setAnalyzing] = useState(false);
  const [directAiInfo, setDirectAiInfo] = useState<string | null>(null);
  const [promptFeedback, setPromptFeedback] = useState<string | null>(null);
  const [verdictSavedMsg, setVerdictSavedMsg] = useState<string | null>(null);
  const [notesSavedMsg, setNotesSavedMsg] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const analyzeReqIdRef = useRef(0);

  useEffect(() => {
    analyzeReqIdRef.current += 1;
    setAnalyzing(false);
    setPromptFeedback(null);
    setVerdictSavedMsg(null);
    setNotesSavedMsg(null);
    setAiError(null);
    setDirectAiInfo(null);
    setAiMode("verdict");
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
      const bundle =
        aiMode === "verdict"
          ? await onCopyAiPrompt(goal, targetCards)
          : await onCopyAiPrompt(goal, targetCards, aiMode);
      setPromptFeedback(
        `Prompt copiado (${bundle.charCount} chars · ${bundle.itemCount} ${
          bundle.itemCount === 1 ? "material" : "materiais"
        }). Cole no Gemini, ChatGPT ou Claude gratuito.`
      );
    } catch (err) {
      setAiError(`Falha ao gerar ou copiar prompt: ${String(err)}`);
    }
  }

  async function handleAnalyzeDirect() {
    if (!onAnalyzeWithAi) return;
    const reqId = ++analyzeReqIdRef.current;
    setAnalyzing(true);
    setAiError(null);
    setDirectAiInfo(null);
    setVerdictSavedMsg(null);
    try {
      const res = await onAnalyzeWithAi(goal, targetCards, aiMode);
      if (analyzeReqIdRef.current !== reqId) return;
      setVerdictText(res.content);
      const secs = (res.elapsedMs / 1000).toFixed(1);
      if (res.savedToShelf) {
        setDirectAiInfo(
          `Salvo automaticamente na Estante · ${res.model} (${secs}s)`
        );
      } else {
        setDirectAiInfo(
          `Análise concluída (${res.model} · ${secs}s) — este material ainda não está na Estante; clique em "Salvar veredito" para guardar.`
        );
      }
    } catch (err) {
      if (analyzeReqIdRef.current !== reqId) return;
      setAiError(`Falha na análise direta com IA: ${String(err)}`);
    } finally {
      if (analyzeReqIdRef.current === reqId) {
        setAnalyzing(false);
      }
    }
  }

  async function handleSaveVerdict() {
    if (!verdictText.trim()) return;
    setAiError(null);
    try {
      await onSaveVerdict(targetCards, verdictText.trim());
      setVerdictSavedMsg(
        isCompareMode
          ? "Veredito salvo e anexado aos materiais comparados na Estante"
          : "Veredito salvo na Estante"
      );
    } catch (err) {
      setAiError(`Falha ao salvar veredito: ${String(err)}`);
    }
  }

  async function handleSaveNotes() {
    if (!shelfItem) return;
    await onUpdateShelfItem(shelfItem.id, null, collectionInput, notes);
    setNotesSavedMsg("Anotações salvas");
  }

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={isCompareMode ? "Comparativo com IA" : "Raio-X do material"}
    >
      <div className="animate-drawer-in w-full max-w-2xl h-full bg-[var(--bg)] border-l border-[var(--line)] flex flex-col shadow-[0_0_48px_rgba(0,0,0,0.6)]">
        {/* Drawer Header */}
        <div className="flex items-center justify-between px-6 h-14 border-b border-[var(--line)] bg-[var(--bg-deep)]">
          <div className="flex items-center gap-2.5">
            <span className="font-mono-tui text-[12px] text-[var(--accent)]">
              {isCompareMode ? "~/comparativo" : "~/raio-x"}
            </span>
            {isCompareMode && (
              <span className="font-mono-tui text-[12px] text-[var(--muted)] tabular-nums">
                ({targetCards.length} materiais)
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost h-8 px-2.5 text-[12px]"
          >
            <kbd className="keycap">esc</kbd>
            <X size={15} strokeWidth={1.5} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-[13px]">
          {isCompareMode ? (
            <div className="space-y-3">
              <p className="text-[13px] text-[var(--dim)]">
                Materiais selecionados para comparação lado a lado
              </p>
              {targetCards.map((c, idx) => (
                <div
                  key={c.id}
                  className="p-4 rounded-[12px] surface-panel flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="text-[14px] font-medium text-[var(--fg)]">
                      <span className="font-mono-tui text-[var(--accent)] mr-2">
                        #{idx + 1}
                      </span>
                      {c.title}
                    </div>
                    <div className="font-mono-tui text-[12px] text-[var(--muted)]">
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
                {/* Title & Primary External Action */}
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 space-y-2.5">
                    <h2 className="text-[19px] font-medium text-[var(--fg)] leading-snug tracking-[-0.01em]">
                      {card.title}
                    </h2>
                    <div className="font-mono-tui flex flex-wrap items-center gap-2 text-[12px] text-[var(--muted)]">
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
                        className="btn-secondary h-9 px-3.5 text-[13px]"
                      >
                        <ExternalLink size={15} strokeWidth={1.5} />
                        <span>Abrir material original</span>
                      </button>
                      {shelfItem && (
                        <span className="font-mono-tui text-[12px] text-[var(--accent)]">
                          em #{shelfItem.collection}
                        </span>
                      )}
                    </div>
                  </div>
                  <ScoreRing score={card.score} />
                </div>

                {/* 4-Criterion Breakdown */}
                <section className="p-5 rounded-[12px] surface-panel space-y-3">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-[var(--muted)] font-medium">
                      Critérios do Crivo
                    </span>
                    <span className="font-mono-tui font-medium text-[var(--accent)] tabular-nums">
                      {card.score}/100
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {card.breakdown.coverage !== null ? (
                      <div className="flex justify-between items-center gap-4 text-[13px]">
                        <span className="text-[var(--fg)]">
                          Cobertura real (40%)
                        </span>
                        <AsciiBar value={card.breakdown.coverage} blocks={10} />
                      </div>
                    ) : (
                      <div className="text-[12px] text-[var(--muted)]">
                        Modo link direto sem foco (densidade 45% · confiança 35%
                        · adequação 20%)
                      </div>
                    )}
                    <div className="flex justify-between items-center gap-4 text-[13px]">
                      <span className="text-[var(--fg)]">
                        Densidade e estrutura
                      </span>
                      <AsciiBar value={card.breakdown.density} blocks={10} />
                    </div>
                    <div className="flex justify-between items-center gap-4 text-[13px]">
                      <span className="text-[var(--fg)]">
                        Confiança e atualidade
                      </span>
                      <AsciiBar value={card.breakdown.trust} blocks={10} />
                    </div>
                    <div className="flex justify-between items-center gap-4 text-[13px]">
                      <span className="text-[var(--fg)]">
                        Adequação ao estudo
                      </span>
                      <AsciiBar value={card.breakdown.studyFit} blocks={10} />
                    </div>
                  </div>
                </section>

                {/* Real Excerpts */}
                {card.excerpts.length > 0 && (
                  <section className="space-y-3">
                    <h3 className="text-[12px] text-[var(--muted)] font-medium">
                      Trechos reais encontrados
                    </h3>
                    <div className="space-y-2.5">
                      {card.excerpts.map((ex, i) => (
                        <blockquote
                          key={i}
                          className="p-4 rounded-[10px] surface-panel border-l-2 border-l-[var(--accent)] text-[13px] text-[var(--fg)] space-y-1.5 leading-relaxed"
                        >
                          <div className="font-mono-tui text-[11px] text-[var(--muted)] flex items-center gap-2">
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
                <section className="p-5 rounded-[12px] surface-panel space-y-4">
                  <div className="flex items-center justify-between text-[12px]">
                    <h3 className="text-[var(--muted)] font-medium">
                      Estante pessoal
                    </h3>
                    {shelfItem && (
                      <button
                        type="button"
                        onClick={() => onDeleteShelfItem(shelfItem.id)}
                        className="btn-ghost px-2 py-1 text-[12px] text-[var(--err)]"
                      >
                        <Trash2 size={14} strokeWidth={1.5} />
                        <span>Remover</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 text-[13px]">
                    <label className="text-[var(--dim)]">Assunto</label>
                    <input
                      type="text"
                      list="crivo-collections-list"
                      value={collectionInput}
                      onChange={(e) => setCollectionInput(e.target.value)}
                      className="flex-1 min-w-[160px] h-9 rounded-[8px] bg-[var(--bg-deep)] border border-[var(--line)] px-3 text-[13px] text-[var(--fg)] focus:border-[rgba(212,175,99,0.5)] focus:outline-none"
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
                        className="btn-primary h-9 px-3.5 text-[13px]"
                      >
                        <BookmarkPlus size={15} strokeWidth={1.6} />
                        <span>Salvar na estante</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSaveNotes}
                        className="btn-secondary h-9 px-3.5 text-[13px]"
                      >
                        Atualizar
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
                            className={`px-3 py-1 rounded-[6px] text-[12px] transition-colors cursor-pointer ${
                              shelfItem.status === st.id
                                ? "bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                                : "text-[var(--dim)] hover:text-[var(--fg)] hover:bg-[rgba(242,239,233,0.05)]"
                            }`}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>

                      <div className="space-y-2">
                        <label className="text-[12px] text-[var(--dim)]">
                          Anotações de estudo
                        </label>
                        <textarea
                          rows={3}
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="Anote insights, timestamps importantes ou dúvidas"
                          className="w-full rounded-[8px] bg-[var(--bg-deep)] border border-[var(--line)] p-3 text-[13px] text-[var(--fg)] leading-relaxed focus:border-[rgba(212,175,99,0.5)] focus:outline-none"
                        />
                        <div className="flex items-center justify-between text-[12px]">
                          <span className="text-[var(--ok)]">
                            {notesSavedMsg ?? ""}
                          </span>
                          <button
                            type="button"
                            onClick={handleSaveNotes}
                            className="btn-secondary h-8 px-3 text-[12px]"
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

          {/* AI Study Bridge (Direct AI + 1-Click Free Prompt) */}
          <section className="p-5 rounded-[12px] surface-panel space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-[14px] font-medium text-[var(--fg)]">
                  {aiProvider !== "none"
                    ? "Ponte de estudo com IA"
                    : "Ponte 1-clique para IA gratuita"}
                </h3>
                <p className="text-[13px] text-[var(--dim)] leading-relaxed">
                  {aiProvider !== "none"
                    ? "Analise direto no Crivo ou copie o prompt estruturado para qualquer IA web."
                    : "Copia seu objetivo e o conteúdo limpo pronto para colar no Gemini, ChatGPT ou Claude web."}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {aiProvider !== "none" && onAnalyzeWithAi ? (
                  <>
                    <button
                      type="button"
                      onClick={handleAnalyzeDirect}
                      disabled={analyzing}
                      className="btn-primary h-9 px-3.5 text-[13px] disabled:opacity-50"
                    >
                      <Sparkles size={14} strokeWidth={1.6} />
                      <span>{analyzing ? "Analisando..." : "Analisar agora"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyPrompt}
                      className="btn-secondary h-9 px-3 text-[12px]"
                    >
                      <Copy size={13} strokeWidth={1.6} />
                      <span>Copiar prompt</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleCopyPrompt}
                    className="btn-primary h-9 px-3.5 text-[13px] shrink-0"
                  >
                    <Sparkles size={14} strokeWidth={1.6} />
                    <span>Aprofundar com IA</span>
                  </button>
                )}
              </div>
            </div>

            {/* Analysis Mode Selector + Quick Settings Link */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--line)]">
              <div
                role="group"
                aria-label="Modo de análise"
                className="flex items-center gap-1"
              >
                <span className="font-mono-tui text-[11px] text-[var(--muted)] mr-1">
                  modo
                </span>
                {AI_MODE_OPTIONS.map((opt) => {
                  const active = aiMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setAiMode(opt.id)}
                      className={`px-2.5 py-1 rounded-[6px] text-[12px] transition-colors cursor-pointer ${
                        active
                          ? "bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                          : "text-[var(--dim)] hover:text-[var(--fg)] hover:bg-[rgba(242,239,233,0.05)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {aiProvider === "none" && onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1.5 text-[12px] text-[var(--muted)] hover:text-[var(--accent)] cursor-pointer transition-colors"
                >
                  <SlidersHorizontal size={12} strokeWidth={1.6} />
                  <span>Configurar IA direta</span>
                </button>
              )}
            </div>

            {directAiInfo && (
              <div className="p-3 rounded-[8px] bg-[var(--accent-soft)] border border-[rgba(212,175,99,0.25)] text-[12px] text-[var(--accent)]">
                {directAiInfo}
              </div>
            )}

            {promptFeedback && (
              <div className="p-3 rounded-[8px] bg-[var(--accent-soft)] border border-[rgba(212,175,99,0.25)] text-[12px] text-[var(--accent)]">
                {promptFeedback}
              </div>
            )}

            {aiError && (
              <div className="p-3 rounded-[8px] bg-[rgba(229,72,77,0.08)] border border-[rgba(229,72,77,0.3)] text-[12px] text-[var(--err)]">
                {aiError}
              </div>
            )}

            <div className="space-y-2">
              <label className="text-[12px] text-[var(--dim)]">
                Guardar resposta da IA na estante
              </label>
              <textarea
                rows={4}
                value={verdictText}
                onChange={(e) => setVerdictText(e.target.value)}
                placeholder="Cole aqui o veredito da IA para guardar junto ao material"
                className="w-full rounded-[8px] bg-[var(--bg-deep)] border border-[var(--line)] p-3 text-[13px] text-[var(--fg)] leading-relaxed focus:border-[rgba(212,175,99,0.5)] focus:outline-none"
              />
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-[var(--ok)]">
                  {verdictSavedMsg ?? ""}
                </span>
                <button
                  type="button"
                  onClick={handleSaveVerdict}
                  disabled={!verdictText.trim()}
                  className="btn-secondary h-8 px-3 text-[12px]"
                >
                  Salvar veredito
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
