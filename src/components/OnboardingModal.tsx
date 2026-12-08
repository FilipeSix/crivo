import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  Compass,
  Radio,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ComponentType } from "react";

export interface OnboardingModalProps {
  open: boolean;
  onClose: () => void;
  onOpenGuia: () => void;
}

interface TourStep {
  badge: string;
  title: string;
  subtitle: string;
  bullets: string[];
  tip: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
}

const TOUR_STEPS: TourStep[] = [
  {
    badge: "~/radar · passo 1",
    title: "Descubra sem ruído",
    subtitle:
      "Busque um tema, cole 1 link direto ou vários links de uma vez em Lote. O Crivo lê o conteúdo real e dá uma nota de 0 a 100.",
    bullets: [
      "Digite um assunto (ex.: \"rust async do zero\") para varrer YouTube, Docs, GitHub, HN e livros gratuitos.",
      "Cole uma URL direta na barra para tirar o Raio-X imediato dela.",
      "Use o modo Lote para filtrar dezenas de links, CSV ou favoritos do navegador de uma só vez.",
    ],
    tip: "Atalho rápido: pressione / a qualquer momento para focar a busca.",
    icon: Compass,
  },
  {
    badge: "~/raio-x · passo 2",
    title: "Raio-X, Comparativo e IA",
    subtitle:
      "Antes de perder horas num curso ou vídeo, abra o Raio-X para ver trechos reais e use IA para decidir em segundos.",
    bullets: [
      "Pressione x (ou clique em Raio-X) para ver a nota nos 4 critérios e trechos reais encontrados.",
      "Marque 2 ou 3 materiais com Espaço para comparar lado a lado.",
      "Use o fluxo gratuito Copiar prompt ou configure Ollama local / Gemini / OpenAI em Configurações para analisar direto no Crivo.",
    ],
    tip: "Você pode escolher entre 3 modos de análise: Veredito, Resumo ou Roteiro.",
    icon: Sparkles,
  },
  {
    badge: "~/estante · passo 3",
    title: "Estante, Trilha e Obsidian",
    subtitle:
      "Transforme bons links em um plano de estudo real, organizado no seu computador em SQLite local.",
    bullets: [
      "Pressione s em qualquer resultado para salvar na Estante e organize por #coleção.",
      "Clique em Montar trilha para ordenar seus materiais em 3 etapas: Fundamentos → Aprofundamento → Prática.",
      "Clique em Exportar Markdown para gerar notas prontas com YAML e [[wikilinks]] para o Obsidian.",
    ],
    tip: "Acompanhe seu progresso marcando cada item como Para estudar, Estudando ou Concluído.",
    icon: Bookmark,
  },
  {
    badge: "~/vigias · passo 4",
    title: "Radares Vigias",
    subtitle:
      "Deixe o Crivo garimpando temas novos em segundo plano sem repetir nada que você já viu ou salvou.",
    bullets: [
      "Após qualquer busca no Radar, clique em Vigiar tema para criar um vigia com 1 clique.",
      "O Crivo verifica periodicamente e destaca só novidades inéditas acima da sua nota mínima.",
      "Opcionalmente, salve automaticamente achados novos direto em uma coleção da Estante.",
    ],
    tip: "Sempre que quiser revisar tudo com calma, abra a aba Guia (atalho 4).",
    icon: Radio,
  },
];

export function OnboardingModal({
  open,
  onClose,
  onOpenGuia,
}: OnboardingModalProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const dialogCardRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const backdropPressRef = useRef(false);

  useEffect(() => {
    if (!open) {
      setStepIndex(0);
      backdropPressRef.current = false;
      return;
    }
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dialogCardRef.current?.focus();

    return () => {
      previousFocusRef.current?.focus?.();
      previousFocusRef.current = null;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setStepIndex((i) => Math.min(i + 1, TOUR_STEPS.length - 1));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setStepIndex((i) => Math.max(i - 1, 0));
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const step = TOUR_STEPS[stepIndex];
  const Icon = step.icon;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TOUR_STEPS.length - 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bem-vindo ao Crivo"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4"
      onMouseDown={(e) => {
        backdropPressRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const startedOnBackdrop = backdropPressRef.current;
        backdropPressRef.current = false;
        if (startedOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogCardRef}
        tabIndex={-1}
        className="w-full max-w-[580px] max-h-[90vh] flex flex-col rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-deep)] text-[var(--fg)] shadow-2xl overflow-hidden focus:outline-none"
      >
        {/* Top bar */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--line)]">
          <div className="flex items-center gap-2.5">
            <span className="font-mono-tui text-[12px] text-[var(--accent)]">
              Bem-vindo ao Crivo
            </span>
            <span className="font-mono-tui text-[11px] text-[var(--muted)] tabular-nums">
              {stepIndex + 1}/{TOUR_STEPS.length}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-7 px-2.5 rounded-[6px] text-[12px] text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--bg-raised)] cursor-pointer transition-colors"
            >
              Pular
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar tutorial"
              className="h-7 w-7 rounded-[6px] flex items-center justify-center text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--bg-raised)] cursor-pointer transition-colors"
            >
              <X size={15} strokeWidth={1.6} />
            </button>
          </div>
        </div>

        {/* Segmented Progress Bar */}
        <div className="grid grid-cols-4 gap-1.5 px-6 pt-3">
          {TOUR_STEPS.map((s, idx) => (
            <button
              key={s.badge}
              type="button"
              aria-label={`Ir para passo ${idx + 1}: ${s.title}`}
              aria-current={idx === stepIndex ? "step" : undefined}
              onClick={() => setStepIndex(idx)}
              className="h-5 flex items-center cursor-pointer group"
            >
              <span
                className={`block w-full h-1 rounded-full transition-colors ${
                  idx <= stepIndex
                    ? "bg-[var(--accent)]"
                    : "bg-[var(--line-strong)] group-hover:bg-[var(--muted)]"
                }`}
              />
            </button>
          ))}
        </div>

        {/* Step Content */}
        <div className="px-6 py-4 space-y-4 overflow-y-auto">
          <div className="flex items-start gap-3.5">
            <div className="h-10 w-10 shrink-0 rounded-[10px] border border-[var(--line-strong)] bg-[var(--bg-card)] flex items-center justify-center text-[var(--accent)]">
              <Icon size={18} strokeWidth={1.6} />
            </div>
            <div className="space-y-1">
              <div className="font-mono-tui text-[11px] text-[var(--muted)]">
                {step.badge}
              </div>
              <h2 className="text-[18px] font-semibold tracking-[-0.01em] text-[var(--fg)]">
                {step.title}
              </h2>
              <p className="text-[13px] text-[var(--dim)] leading-relaxed">
                {step.subtitle}
              </p>
            </div>
          </div>

          <ul className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-card)] p-4 space-y-2.5 text-[13px] text-[var(--fg)]/90">
            {step.bullets.map((bullet) => (
              <li key={bullet} className="flex items-start gap-2.5 leading-relaxed">
                <span
                  aria-hidden="true"
                  className="font-mono-tui text-[var(--accent)] mt-0.5 shrink-0"
                >
                  ›
                </span>
                <span>{bullet}</span>
              </li>
            ))}
          </ul>

          <div className="rounded-[8px] border border-[rgba(212,175,99,0.22)] bg-[var(--accent-soft)] px-3.5 py-2.5 text-[12px] text-[var(--accent)]">
            {step.tip}
          </div>
        </div>

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-3.5 border-t border-[var(--line)] bg-[var(--bg-card)]">
          <button
            type="button"
            disabled={isFirst}
            onClick={() => setStepIndex((i) => Math.max(i - 1, 0))}
            className="h-9 px-3 rounded-[8px] border border-[var(--line)] text-[13px] text-[var(--dim)] hover:text-[var(--fg)] hover:bg-[var(--bg-raised)] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <ArrowLeft size={14} strokeWidth={1.6} />
            <span>Anterior</span>
          </button>

          <div className="flex items-center gap-2">
            {isLast ? (
              <>
                <button
                  type="button"
                  onClick={onOpenGuia}
                  className="h-9 px-3.5 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-raised)] text-[13px] text-[var(--fg)] hover:border-[var(--accent)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <BookOpen size={14} strokeWidth={1.6} className="text-[var(--accent)]" />
                  <span>Abrir Guia completo</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-4 rounded-[8px] bg-[var(--accent)] text-[var(--bg-deep)] text-[13px] font-semibold hover:opacity-90 cursor-pointer transition-opacity"
                >
                  Começar no Radar
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setStepIndex((i) => Math.min(i + 1, TOUR_STEPS.length - 1))
                }
                className="h-9 px-4 rounded-[8px] bg-[var(--accent)] text-[var(--bg-deep)] text-[13px] font-semibold hover:opacity-90 inline-flex items-center gap-1.5 cursor-pointer transition-opacity"
              >
                <span>Próximo</span>
                <ArrowRight size={14} strokeWidth={1.8} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
