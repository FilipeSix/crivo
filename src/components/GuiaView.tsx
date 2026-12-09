import {
  ArrowRight,
  Bookmark,
  Compass,
  FolderOutput,
  Keyboard,
  Layers,
  Play,
  Radio,
  Route,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";

export interface GuiaViewProps {
  aiConfigured?: boolean;
  onStartTour: () => void;
  onGoToRadar: (focusSearch?: boolean) => void;
  onTrySampleSearch: (query: string) => void;
  onGoToEstante: () => void;
  onGoToVigias: () => void;
  onOpenSettings: () => void;
}

const FLOW_STEPS = [
  {
    num: "01",
    title: "Buscar ou colar Lote",
    desc: "Ache materiais reais ou filtre sua lista de links.",
  },
  {
    num: "02",
    title: "Raio-X & IA",
    desc: "Veja trechos reais, compare 2–3 opções ou peça veredito.",
  },
  {
    num: "03",
    title: "Estante & Trilha",
    desc: "Salve por #coleção, monte trilha e exporte pro Obsidian.",
  },
  {
    num: "04",
    title: "Vigiar tema",
    desc: "Deixe o Crivo buscar novidades sem repetir links.",
  },
];

const SHORTCUTS = [
  { keys: ["/"], desc: "Focar barra de busca no Radar" },
  {
    keys: ["1", "2", "3", "4", "5"],
    desc: "Alternar entre Radar, Estante, Vigias, Guia e Oficina",
  },
  { keys: ["j", "k"], desc: "Navegar para baixo / cima na lista" },
  { keys: ["Espaço"], desc: "Marcar ou desmarcar item para comparar" },
  { keys: ["s"], desc: "Salvar material selecionado na Estante" },
  { keys: ["x"], desc: "Abrir Raio-X detalhado do item" },
  { keys: ["Esc"], desc: "Fechar Raio-X, Configurações ou Tutorial" },
];

export function GuiaView({
  aiConfigured = false,
  onStartTour,
  onGoToRadar,
  onTrySampleSearch,
  onGoToEstante,
  onGoToVigias,
  onOpenSettings,
}: GuiaViewProps) {
  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="font-mono-tui text-[12px] text-[var(--muted)]">
            ~/guia
          </div>
          <h1 className="text-[26px] font-medium text-[var(--fg)] tracking-[-0.02em] leading-tight">
            Guia rápido do Crivo
          </h1>
          <p className="text-[13px] text-[var(--dim)]">
            Tudo o que o programa faz em 1 minuto — clique nos botões para testar na hora.
          </p>
        </div>

        <button
          type="button"
          onClick={onStartTour}
          className="btn-secondary h-9 px-3.5 text-[13px]"
        >
          <Play size={13} strokeWidth={1.8} className="text-[var(--accent)]" />
          <span>Rever tour inicial</span>
        </button>
      </header>

      {/* 4-Step Workflow Map */}
      <section
        aria-label="Fluxo recomendado"
        className="surface-panel rounded-[12px] p-5 space-y-3"
      >
        <div className="flex items-center justify-between text-[12px]">
          <span className="font-mono-tui text-[var(--accent)]">
            fluxo recomendado em 4 passos
          </span>
          <span className="font-mono-tui text-[var(--muted)]">
            do link solto até o estudo organizado
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {FLOW_STEPS.map((st) => (
            <div
              key={st.num}
              className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-deep)] p-3.5 space-y-1"
            >
              <div className="font-mono-tui text-[11px] text-[var(--accent)]">
                {st.num}
              </div>
              <div className="text-[14px] font-medium text-[var(--fg)]">
                {st.title}
              </div>
              <p className="text-[12px] text-[var(--dim)] leading-relaxed">
                {st.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 5 Practical Tool Cards */}
      <section aria-label="Como usar cada ferramenta" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 1. Radar */}
        <article className="surface-panel rounded-[12px] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Compass size={16} strokeWidth={1.6} className="text-[var(--accent)]" />
                <h2 className="text-[15px] font-medium text-[var(--fg)]">
                  1. Radar & Busca inteligente
                </h2>
              </div>
              <kbd className="keycap">1</kbd>
            </div>
            <ul className="space-y-1.5 text-[13px] text-[var(--dim)] leading-relaxed">
              <li>
                • Digite o que quer aprender (ex.: <span className="font-mono-tui text-[var(--fg)]">rust async do zero</span>) para varrer YouTube, Docs, GitHub, HN e livros gratuitos.
              </li>
              <li>
                • O Crivo lê o conteúdo real, descarta clickbait/ferramentas e mostra a nota de 0 a 100.
              </li>
              <li>
                • Use <span className="font-mono-tui text-[var(--fg)]">--foco</span> para exigir termos obrigatórios (ex.: exemplos práticos).
              </li>
            </ul>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--line)]">
            <button
              type="button"
              onClick={() => onGoToRadar(true)}
              className="btn-primary h-8 px-3 text-[12px]"
            >
              <span>Ir para o Radar</span>
              <ArrowRight size={13} strokeWidth={1.8} />
            </button>
            <button
              type="button"
              onClick={() => onTrySampleSearch("rust async tokio fundamentos")}
              className="btn-secondary h-8 px-3 text-[12px]"
            >
              <span>Testar busca exemplo</span>
            </button>
          </div>
        </article>

        {/* 2. Link Direto & Lote */}
        <article className="surface-panel rounded-[12px] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Layers size={16} strokeWidth={1.6} className="text-[var(--accent)]" />
                <h2 className="text-[15px] font-medium text-[var(--fg)]">
                  2. Link direto & Crivo em Lote
                </h2>
              </div>
              <span className="font-mono-tui text-[11px] text-[var(--muted)]">
                no Radar
              </span>
            </div>
            <ul className="space-y-1.5 text-[13px] text-[var(--dim)] leading-relaxed">
              <li>
                • <strong className="text-[var(--fg)] font-medium">1 link:</strong> cole qualquer URL na barra principal para inspecionar e pontuar direto.
              </li>
              <li>
                • <strong className="text-[var(--fg)] font-medium">Vários links (Lote):</strong> clique em <span className="font-mono-tui text-[var(--fg)]">Lote</span> ou cole 2+ URLs, CSV ou arquivo HTML de favoritos para filtrar até 30 links por vez.
              </li>
              <li>
                • Salve todos os aprovados em 1 clique escolhendo a coleção e nota mínima.
              </li>
            </ul>
          </div>

          <div className="flex items-center gap-2 pt-3 border-t border-[var(--line)]">
            <button
              type="button"
              onClick={() => onGoToRadar(false)}
              className="btn-secondary h-8 px-3 text-[12px]"
            >
              <span>Abrir Radar</span>
              <ArrowRight size={13} strokeWidth={1.6} />
            </button>
          </div>
        </article>

        {/* 3. Raio-X, Comparativo & IA */}
        <article className="surface-panel rounded-[12px] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Sparkles size={16} strokeWidth={1.6} className="text-[var(--accent)]" />
                <h2 className="text-[15px] font-medium text-[var(--fg)]">
                  3. Raio-X, Comparativo & IA
                </h2>
              </div>
              <kbd className="keycap">x</kbd>
            </div>
            <ul className="space-y-1.5 text-[13px] text-[var(--dim)] leading-relaxed">
              <li>
                • Pressione <kbd className="keycap">x</kbd> para ver os 4 critérios da nota e trechos reais extraídos.
              </li>
              <li>
                • Marque 2 ou 3 cards com <kbd className="keycap">Espaço</kbd> para comparar lado a lado.
              </li>
              <li>
                • Escolha <strong className="text-[var(--fg)] font-medium">Veredito</strong>, <strong className="text-[var(--fg)] font-medium">Resumo</strong> ou <strong className="text-[var(--fg)] font-medium">Roteiro</strong>: use grátis com <em>Copiar prompt</em> ou conecte Ollama / Gemini / OpenAI para <em>Analisar agora</em>.
              </li>
            </ul>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--line)]">
            <button
              type="button"
              onClick={onOpenSettings}
              className="btn-secondary h-8 px-3 text-[12px]"
            >
              <SlidersHorizontal size={13} strokeWidth={1.6} className="text-[var(--accent)]" />
              <span>Configurar IA / Exportação</span>
            </button>
            <span className="font-mono-tui text-[11px] text-[var(--muted)]">
              {aiConfigured ? "IA direta ativa" : "modo gratuito ativo"}
            </span>
          </div>
        </article>

        {/* 4. Estante, Trilha & Obsidian */}
        <article className="surface-panel rounded-[12px] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Bookmark size={16} strokeWidth={1.6} className="text-[var(--accent)]" />
                <h2 className="text-[15px] font-medium text-[var(--fg)]">
                  4. Estante, Trilha & Obsidian
                </h2>
              </div>
              <kbd className="keycap">2</kbd>
            </div>
            <ul className="space-y-1.5 text-[13px] text-[var(--dim)] leading-relaxed">
              <li>
                • Salve materiais com <kbd className="keycap">s</kbd>, organize por <span className="font-mono-tui text-[var(--fg)]">#coleção</span> e guarde suas anotações e vereditos.
              </li>
              <li className="flex items-start gap-1.5">
                <Route size={13} strokeWidth={1.6} className="text-[var(--accent)] mt-1 shrink-0" />
                <span>
                  <strong className="text-[var(--fg)] font-medium">Montar trilha:</strong> ordena sua coleção em <em>Fundamentos → Aprofundamento → Prática</em> (com enriquecimento opcional por IA).
                </span>
              </li>
              <li className="flex items-start gap-1.5">
                <FolderOutput size={13} strokeWidth={1.6} className="text-[var(--accent)] mt-1 shrink-0" />
                <span>
                  <strong className="text-[var(--fg)] font-medium">Exportar Markdown:</strong> gera notas com frontmatter YAML e <span className="font-mono-tui text-[var(--fg)]">[[wikilinks]]</span> prontas pro Obsidian.
                </span>
              </li>
            </ul>
          </div>

          <div className="flex items-center gap-2 pt-3 border-t border-[var(--line)]">
            <button
              type="button"
              onClick={onGoToEstante}
              className="btn-secondary h-8 px-3 text-[12px]"
            >
              <span>Ir para Estante</span>
              <ArrowRight size={13} strokeWidth={1.6} />
            </button>
          </div>
        </article>

        {/* 5. Radares Vigias (full width on desktop) */}
        <article className="surface-panel rounded-[12px] p-5 flex flex-col justify-between gap-4 lg:col-span-2">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Radio size={16} strokeWidth={1.6} className="text-[var(--accent)]" />
                <h2 className="text-[15px] font-medium text-[var(--fg)]">
                  5. Radares Vigias (monitoramento automático)
                </h2>
              </div>
              <kbd className="keycap">3</kbd>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[13px] text-[var(--dim)] leading-relaxed">
              <div className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-deep)] p-3">
                <strong className="text-[var(--fg)] font-medium block mb-1">
                  Criar em 1 clique
                </strong>
                Após qualquer busca no Radar, clique em <span className="font-mono-tui text-[var(--fg)]">Vigiar tema</span> (ou crie manualmente em <span className="font-mono-tui text-[var(--fg)]">+ Novo vigia</span>).
              </div>
              <div className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-deep)] p-3">
                <strong className="text-[var(--fg)] font-medium block mb-1">
                  Só novidades inéditas
                </strong>
                O Crivo lembra o que você já viu ou salvou na Estante e traz apenas achados novos acima da sua nota mínima.
              </div>
              <div className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-deep)] p-3">
                <strong className="text-[var(--fg)] font-medium block mb-1">
                  Auto-salvar opcional
                </strong>
                Configure uma coleção de destino para que achados excelentes já caiam direto na sua Estante.
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-3 border-t border-[var(--line)]">
            <button
              type="button"
              onClick={onGoToVigias}
              className="btn-secondary h-8 px-3 text-[12px]"
            >
              <span>Ir para Vigias</span>
              <ArrowRight size={13} strokeWidth={1.6} />
            </button>
          </div>
        </article>
      </section>

      {/* Keyboard Shortcuts Cheat Sheet */}
      <section
        aria-label="Atalhos de teclado"
        className="surface-panel rounded-[12px] p-5 space-y-3"
      >
        <div className="flex items-center gap-2 text-[14px] font-medium text-[var(--fg)]">
          <Keyboard size={15} strokeWidth={1.6} className="text-[var(--accent)]" />
          <h2>Atalhos de teclado</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-[12px]">
          {SHORTCUTS.map((sc) => (
            <div
              key={sc.desc}
              className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-deep)] px-3 py-2 flex items-center justify-between gap-3"
            >
              <span className="text-[var(--dim)]">{sc.desc}</span>
              <span className="flex items-center gap-1 shrink-0">
                {sc.keys.map((k) => (
                  <kbd key={k} className="keycap">
                    {k}
                  </kbd>
                ))}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
