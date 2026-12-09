import {
  AlertTriangle,
  Code2,
  Copy,
  ExternalLink,
  FolderOpen,
  FolderSearch,
  GitBranch,
  HardDrive,
  Sparkles,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type {
  AiAnalysisResult,
  AiPromptBundle,
  ReadingPhase,
  RepoDissection,
} from "../types/crivo";

export interface OficinaViewProps {
  aiConfigured?: boolean;
  drawerOpen?: boolean;
  onDissectRepository: (target: string) => Promise<RepoDissection>;
  onRevealRepoFile: (relativePath: string) => Promise<void>;
  onOpenExternal: (url: string) => void;
  onCopyText: (text: string) => Promise<void>;
  onCopyRepoAiPrompt: (dissection: RepoDissection) => Promise<AiPromptBundle>;
  onExplainRepoWithAi: (dissection: RepoDissection) => Promise<AiAnalysisResult>;
  onOpenSettings?: () => void;
}

type OficinaSubTab = "dissector" | "vault";

const EXAMPLE_REPOS = [
  {
    label: "BurntSushi/ripgrep",
    target: "https://github.com/BurntSushi/ripgrep",
  },
  {
    label: "tauri-apps/tauri",
    target: "https://github.com/tauri-apps/tauri",
  },
];

function phaseTone(phase: ReadingPhase): string {
  switch (phase) {
    case "entry":
      return "text-[var(--accent)] bg-[var(--accent-soft)] border-[rgba(212,175,99,0.28)]";
    case "data":
      return "text-[var(--ok)] bg-[rgba(76,195,138,0.09)] border-[rgba(76,195,138,0.26)]";
    case "core":
      return "text-[var(--fg)] bg-[var(--bg-raised)] border-[var(--line-strong)]";
    default:
      return "text-[var(--dim)] bg-[var(--bg-deep)] border-[var(--line)]";
  }
}

export function OficinaView({
  aiConfigured = false,
  drawerOpen = false,
  onDissectRepository,
  onRevealRepoFile,
  onOpenExternal,
  onCopyText,
  onCopyRepoAiPrompt,
  onExplainRepoWithAi,
  onOpenSettings,
}: OficinaViewProps) {
  const [subTab, setSubTab] = useState<OficinaSubTab>("dissector");
  const [targetInput, setTargetInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dissection, setDissection] = useState<RepoDissection | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiExplanation, setAiExplanation] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  const dissectReqIdRef = useRef(0);
  const aiReqIdRef = useRef(0);

  const steps = dissection?.readingOrder ?? [];
  const safeIndex =
    steps.length > 0 ? Math.min(selectedIndex, steps.length - 1) : -1;
  const selectedStep = safeIndex >= 0 ? steps[safeIndex] : null;

  useEffect(() => {
    if (drawerOpen || subTab !== "dissector" || steps.length === 0) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;
      if (isTyping || e.altKey || e.ctrlKey || e.metaKey) return;

      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((idx) => Math.min(idx + 1, steps.length - 1));
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((idx) => Math.max(idx - 1, 0));
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [drawerOpen, subTab, steps.length]);

  async function runDissect(rawTarget: string) {
    const trimmed = rawTarget.trim();
    if (!trimmed) {
      setError(
        "Informe o caminho de uma pasta local ou a URL de um repositório no GitHub."
      );
      return;
    }

    const reqId = ++dissectReqIdRef.current;
    aiReqIdRef.current += 1;
    setTargetInput(trimmed);
    setLoading(true);
    setError(null);
    setAiLoading(false);
    setAiExplanation(null);
    setAiError(null);
    setCopyFeedback(null);

    try {
      const res = await onDissectRepository(trimmed);
      if (dissectReqIdRef.current !== reqId) return;
      setDissection(res);
      setSelectedIndex(0);
    } catch (err) {
      if (dissectReqIdRef.current !== reqId) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (dissectReqIdRef.current === reqId) {
        setLoading(false);
      }
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await runDissect(targetInput);
  }

  async function handleCopyMap() {
    if (!dissection) return;
    setAiError(null);
    try {
      const bundle = await onCopyRepoAiPrompt(dissection);
      setCopyFeedback(
        `Mapa estrutural copiado (${bundle.charCount} chars · sem código-fonte bruto)`
      );
    } catch (err) {
      setAiError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleExplainAi() {
    if (!dissection) return;
    const reqId = ++aiReqIdRef.current;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await onExplainRepoWithAi(dissection);
      if (aiReqIdRef.current !== reqId) return;
      setAiExplanation(res.content);
    } catch (err) {
      if (aiReqIdRef.current !== reqId) return;
      setAiError(err instanceof Error ? err.message : String(err));
    } finally {
      if (aiReqIdRef.current === reqId) {
        setAiLoading(false);
      }
    }
  }

  function jumpToPathIfPresent(relPath: string) {
    const idx = steps.findIndex((s) => s.path === relPath);
    if (idx >= 0) {
      setSelectedIndex(idx);
    }
  }

  return (
    <div className="space-y-6 pb-20">
      {/* Header + Sub-tabs */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="font-mono-tui text-[12px] text-[var(--muted)]">
            ~/oficina
          </div>
          <h1 className="text-[26px] font-medium text-[var(--fg)] tracking-[-0.02em] leading-tight">
            Oficina local
          </h1>
          <p className="text-[13px] text-[var(--dim)]">
            Ferramentas determinísticas em Rust — 100% funcionais sem IA.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Ferramentas da Oficina"
          className="inline-flex items-center gap-1.5 p-1 rounded-[10px] border border-[var(--line)] bg-[var(--bg-deep)] text-[12px]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "dissector"}
            onClick={() => setSubTab("dissector")}
            className={`h-8 px-3 rounded-[7px] inline-flex items-center gap-2 transition-colors cursor-pointer ${
              subTab === "dissector"
                ? "bg-[var(--bg-raised)] text-[var(--fg)] font-medium"
                : "text-[var(--dim)] hover:text-[var(--fg)]"
            }`}
          >
            <Code2
              size={14}
              strokeWidth={1.6}
              className={
                subTab === "dissector"
                  ? "text-[var(--accent)]"
                  : "text-[var(--muted)]"
              }
            />
            <span>Dissecador de Código</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === "vault"}
            onClick={() => setSubTab("vault")}
            className={`h-8 px-3 rounded-[7px] inline-flex items-center gap-2 transition-colors cursor-pointer ${
              subTab === "vault"
                ? "bg-[var(--bg-raised)] text-[var(--fg)] font-medium"
                : "text-[var(--dim)] hover:text-[var(--fg)]"
            }`}
          >
            <FolderSearch
              size={14}
              strokeWidth={1.6}
              className={
                subTab === "vault"
                  ? "text-[var(--accent)]"
                  : "text-[var(--muted)]"
              }
            />
            <span>Raio-X de Pastas</span>
            <span className="font-mono-tui text-[10px] text-[var(--muted)]">
              Parte 2
            </span>
          </button>
        </div>
      </header>

      {subTab === "vault" ? (
        <section className="surface-panel rounded-[12px] p-8 text-center space-y-3">
          <FolderSearch
            size={28}
            strokeWidth={1.5}
            className="mx-auto text-[var(--accent)]"
          />
          <h2 className="text-[16px] font-medium text-[var(--fg)]">
            Raio-X Offline de Pastas & PDFs — Parte 2
          </h2>
          <p className="text-[13px] text-[var(--dim)] max-w-md mx-auto leading-relaxed">
            Em seguida vamos indexar suas pastas locais (Downloads, Livros,
            Faculdade) em SQLite para encontrar duplicados e buscar trechos com
            número exato de página sem subir nada para a nuvem.
          </p>
        </section>
      ) : (
        <>
          {/* Command Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="surface-command rounded-[12px] overflow-hidden"
          >
            <div className="flex items-center gap-3 px-5 min-h-[54px] py-2.5">
              <span
                aria-hidden="true"
                className="font-mono-tui text-[16px] text-[var(--accent)] font-medium select-none shrink-0"
              >
                ❯
              </span>
              <input
                type="text"
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
                placeholder="Cole o caminho de uma pasta local (ex.: D:\Projetos\app) ou URL pública do GitHub"
                className="w-full bg-transparent text-[14px] text-[var(--fg)] placeholder-[var(--muted)] focus:outline-none font-mono-tui"
              />
              <button
                type="submit"
                disabled={loading}
                className="btn-primary h-9 px-4 text-[13px] shrink-0 disabled:opacity-50"
              >
                {loading ? "Dissecando..." : "Dissecar"}
              </button>
            </div>

            <div className="px-5 py-2.5 border-t border-[var(--line)] bg-[rgba(255,255,255,0.015)] flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono-tui text-[11px] text-[var(--muted)]">
                  testar com GitHub:
                </span>
                {EXAMPLE_REPOS.map((ex) => (
                  <button
                    key={ex.target}
                    type="button"
                    onClick={() => void runDissect(ex.target)}
                    className="font-mono-tui text-[11px] px-2 py-0.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-card)] text-[var(--dim)] hover:text-[var(--fg)] hover:border-[var(--line-strong)] cursor-pointer transition-colors"
                  >
                    {ex.label}
                  </button>
                ))}
              </div>
              <span className="font-mono-tui text-[11px] text-[var(--muted)]">
                JS/TS · Rust · Python · Go · Java/C# · C/C++
              </span>
            </div>
          </form>

          {error && (
            <div
              role="alert"
              className="rounded-[10px] border border-[var(--err)]/40 bg-[var(--err)]/10 px-4 py-3 text-[13px] text-[var(--err)] flex items-start gap-2.5"
            >
              <AlertTriangle size={15} strokeWidth={1.7} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!dissection ? (
            <section className="surface-panel rounded-[12px] p-6 grid grid-cols-1 md:grid-cols-3 gap-4 text-[13px]">
              <div className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-deep)] p-4 space-y-1.5">
                <div className="font-mono-tui text-[11px] text-[var(--accent)]">
                  01 · Grafo de dependências
                </div>
                <div className="font-medium text-[var(--fg)]">
                  Lê imports reais sem IA
                </div>
                <p className="text-[12px] text-[var(--dim)] leading-relaxed">
                  Mapeia quem importa quem dentro do projeto e descarta{" "}
                  <span className="font-mono-tui">node_modules</span>,{" "}
                  <span className="font-mono-tui">target</span>, lockfiles e
                  testes.
                </p>
              </div>
              <div className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-deep)] p-4 space-y-1.5">
                <div className="font-mono-tui text-[11px] text-[var(--accent)]">
                  02 · Ordem em 4 fases
                </div>
                <div className="font-medium text-[var(--fg)]">
                  Entrada → Dados → Núcleo → Fluxos
                </div>
                <p className="text-[12px] text-[var(--dim)] leading-relaxed">
                  Seleciona de 6 a 12 arquivos cirúrgicos para você entender a
                  arquitetura inteira sem se perder em centenas de arquivos.
                </p>
              </div>
              <div className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-deep)] p-4 space-y-1.5">
                <div className="font-mono-tui text-[11px] text-[var(--accent)]">
                  03 · Privado e seguro
                </div>
                <div className="font-medium text-[var(--fg)]">
                  Local offline ou GitHub sem clone
                </div>
                <p className="text-[12px] text-[var(--dim)] leading-relaxed">
                  Pastas locais rodam 100% offline. O botão opcional de IA envia
                  apenas o mapa estrutural — nunca código-fonte bruto.
                </p>
              </div>
            </section>
          ) : (
            <div className="space-y-5">
              {/* Summary Banner */}
              <section className="surface-panel rounded-[12px] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono-tui text-[11px] px-2 py-0.5 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-deep)] text-[var(--accent)]">
                        {dissection.sourceKind === "github" ? (
                          <GitBranch size={12} strokeWidth={1.6} />
                        ) : (
                          <HardDrive size={12} strokeWidth={1.6} />
                        )}
                        <span>
                          {dissection.sourceKind === "github" ? "GitHub" : "Local"}
                        </span>
                      </span>
                      <h2 className="text-[18px] font-semibold text-[var(--fg)] tracking-[-0.01em]">
                        {dissection.name}
                      </h2>
                      <span className="font-mono-tui text-[11px] text-[var(--muted)] truncate">
                        {dissection.sourceLabel}
                      </span>
                    </div>

                    {dissection.description && (
                      <p className="text-[13px] text-[var(--dim)] leading-relaxed">
                        {dissection.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[12px]">
                      {dissection.stack.map((tech) => (
                        <span
                          key={tech}
                          className="font-mono-tui text-[11px] px-2 py-0.5 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent)]"
                        >
                          {tech}
                        </span>
                      ))}
                      <span className="font-mono-tui text-[11px] text-[var(--muted)] tabular-nums">
                        {dissection.totalSourceFiles} arqs-fonte ·{" "}
                        {dissection.isPartialAnalysis
                          ? `${dissection.totalLoc.toLocaleString("pt-BR")} linhas (amostra de ${dissection.analyzedFiles}/${dissection.totalSourceFiles})`
                          : `${dissection.totalLoc.toLocaleString("pt-BR")} linhas`}
                        {dissection.testFilesCount > 0
                          ? ` · ${dissection.testFilesCount} testes filtrados`
                          : ""}
                        {" · "}
                        {dissection.elapsedMs}ms
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyMap()}
                      className="btn-secondary h-8 px-3 text-[12px]"
                    >
                      <Copy size={13} strokeWidth={1.6} />
                      <span>Copiar mapa p/ IA</span>
                    </button>

                    {aiConfigured ? (
                      <button
                        type="button"
                        disabled={aiLoading}
                        onClick={() => void handleExplainAi()}
                        className="btn-primary h-8 px-3 text-[12px] disabled:opacity-50"
                      >
                        <Sparkles size={13} strokeWidth={1.6} />
                        <span>
                          {aiLoading
                            ? "Analisando..."
                            : "Explicar arquitetura com IA"}
                        </span>
                      </button>
                    ) : (
                      onOpenSettings && (
                        <button
                          type="button"
                          onClick={onOpenSettings}
                          className="btn-ghost h-8 px-2.5 text-[12px] text-[var(--muted)] hover:text-[var(--accent)]"
                        >
                          Configurar IA direta
                        </button>
                      )
                    )}
                  </div>
                </div>

                {dissection.warnings.length > 0 && (
                  <div className="space-y-1.5">
                    {dissection.warnings.map((w) => (
                      <div
                        key={w}
                        className="rounded-[8px] border border-[rgba(212,155,84,0.3)] bg-[rgba(212,155,84,0.08)] px-3 py-2 text-[12px] text-[var(--warn)]"
                      >
                        {w}
                      </div>
                    ))}
                  </div>
                )}

                {copyFeedback && (
                  <div className="rounded-[8px] border border-[rgba(212,175,99,0.25)] bg-[var(--accent-soft)] px-3 py-2 text-[12px] text-[var(--accent)]">
                    {copyFeedback}
                  </div>
                )}

                {aiError && (
                  <div className="rounded-[8px] border border-[var(--err)]/35 bg-[var(--err)]/10 px-3 py-2 text-[12px] text-[var(--err)]">
                    {aiError}
                  </div>
                )}

                {aiExplanation && (
                  <div className="rounded-[10px] border border-[rgba(212,175,99,0.28)] bg-[var(--accent-soft)] p-4 space-y-1.5">
                    <div className="font-mono-tui text-[11px] text-[var(--accent)]">
                      Explicação arquitetural (baseada apenas em metadados)
                    </div>
                    <p className="text-[13px] text-[var(--fg)] leading-relaxed whitespace-pre-wrap">
                      {aiExplanation}
                    </p>
                  </div>
                )}

                {/* Modules Strip */}
                {dissection.modules.length > 0 && (
                  <div className="pt-3 border-t border-[var(--line)] space-y-2">
                    <div className="font-mono-tui text-[11px] text-[var(--muted)]">
                      módulos principais
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {dissection.modules.map((m) => (
                        <div
                          key={m.path}
                          className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-deep)] px-3 py-1.5 text-[12px] flex items-center gap-2"
                        >
                          <span className="font-mono-tui text-[var(--fg)]">
                            {m.path}
                          </span>
                          <span className="font-mono-tui text-[11px] text-[var(--muted)] tabular-nums">
                            {m.fileCount} {m.fileCount === 1 ? "arq" : "arqs"}
                            {m.loc !== null ? ` · ${m.loc} linhas` : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* Master-Detail Split */}
              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_440px] gap-6 items-start">
                {/* LEFT: Ordered Reading List */}
                <div className="surface-panel rounded-[12px] overflow-hidden min-w-0">
                  <div className="flex items-center justify-between gap-4 px-5 py-3 border-b border-[var(--line)] bg-[rgba(255,255,255,0.015)]">
                    <span className="font-mono-tui text-[12px] text-[var(--dim)] tabular-nums">
                      ~/ordem-de-leitura ({steps.length})
                    </span>
                    <span className="hidden sm:inline-flex items-center gap-2 text-[12px] text-[var(--muted)]">
                      <kbd className="keycap">j</kbd>
                      <kbd className="keycap">k</kbd>
                      <span>navegar</span>
                    </span>
                  </div>

                  <div
                    role="listbox"
                    aria-label="Ordem de leitura sugerida"
                    className="divide-y divide-[var(--line)]"
                  >
                    {steps.map((step, idx) => {
                      const isSelected = idx === safeIndex;
                      return (
                        <div
                          key={step.path}
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => setSelectedIndex(idx)}
                          className={`px-4 py-3 flex items-center gap-3 cursor-pointer transition-colors ${
                            isSelected
                              ? "bg-[var(--bg-raised)] shadow-[inset_2px_0_0_var(--accent)]"
                              : "hover:bg-[rgba(242,239,233,0.03)]"
                          }`}
                        >
                          <span className="font-mono-tui text-[12px] text-[var(--accent)] w-6 shrink-0 tabular-nums">
                            #{step.order}
                          </span>
                          <span
                            className={`font-mono-tui text-[11px] px-2 py-0.5 rounded-[6px] border shrink-0 ${phaseTone(
                              step.phase
                            )}`}
                          >
                            {step.phaseLabel}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div
                              className={`font-mono-tui text-[13px] truncate ${
                                isSelected
                                  ? "text-[var(--fg)] font-medium"
                                  : "text-[var(--fg)]/90"
                              }`}
                            >
                              {step.path}
                            </div>
                            <div className="text-[11px] text-[var(--muted)] truncate">
                              {step.whyRead}
                            </div>
                          </div>
                          <div className="font-mono-tui text-[11px] text-[var(--muted)] text-right shrink-0 tabular-nums space-y-0.5">
                            <div className="text-[var(--dim)]">
                              {step.loc} lin
                            </div>
                            {step.inDegree > 0 && (
                              <div className="text-[var(--accent)]">
                                ← {step.inDegree}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* RIGHT: Sticky File Inspector */}
                {selectedStep && (
                  <aside className="lg:sticky lg:top-6 min-w-0">
                    <div className="surface-panel rounded-[12px] overflow-hidden">
                      <div className="flex items-center justify-between gap-2 px-5 py-3 border-b border-[var(--line)] bg-[rgba(255,255,255,0.015)]">
                        <span className="font-mono-tui text-[12px] text-[var(--accent)] truncate">
                          #{selectedStep.order} · {selectedStep.phaseLabel}
                        </span>
                        <span className="font-mono-tui text-[11px] text-[var(--muted)] tabular-nums shrink-0">
                          relevância {selectedStep.importanceScore}/100
                        </span>
                      </div>

                      <div className="p-5 space-y-4">
                        <div className="space-y-1.5">
                          <h3 className="font-mono-tui text-[14px] font-medium text-[var(--fg)] break-all">
                            {selectedStep.path}
                          </h3>
                          <p className="text-[13px] text-[var(--dim)] leading-relaxed">
                            {selectedStep.whyRead}
                          </p>
                        </div>

                        {/* Actions */}
                        <div className="flex flex-wrap items-center gap-2">
                          {selectedStep.sourceUrl ? (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenExternal(selectedStep.sourceUrl!)
                              }
                              className="btn-primary h-8 px-3 text-[12px]"
                            >
                              <ExternalLink size={13} strokeWidth={1.6} />
                              <span>Abrir no GitHub</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                void onRevealRepoFile(selectedStep.path)
                              }
                              className="btn-primary h-8 px-3 text-[12px]"
                            >
                              <FolderOpen size={13} strokeWidth={1.6} />
                              <span>Mostrar na pasta</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void onCopyText(selectedStep.path)}
                            className="btn-secondary h-8 px-3 text-[12px]"
                          >
                            <Copy size={13} strokeWidth={1.6} />
                            <span>Copiar caminho</span>
                          </button>
                        </div>

                        {/* Key Symbols */}
                        {selectedStep.keySymbols.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="font-mono-tui text-[11px] text-[var(--muted)]">
                              símbolos principais
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {selectedStep.keySymbols.map((sym) => (
                                <span
                                  key={sym}
                                  className="font-mono-tui text-[11px] px-2 py-0.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-deep)] text-[var(--fg)]"
                                >
                                  {sym}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Dependencies (clickable when in reading order) */}
                        {(selectedStep.importedBy.length > 0 ||
                          selectedStep.imports.length > 0) && (
                          <div className="space-y-2.5 pt-2 border-t border-[var(--line)]">
                            {selectedStep.importedBy.length > 0 && (
                              <div className="space-y-1">
                                <div className="font-mono-tui text-[11px] text-[var(--muted)]">
                                  importado por ({selectedStep.inDegree})
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {selectedStep.importedBy.map((dep) => {
                                    const inList = steps.some(
                                      (s) => s.path === dep
                                    );
                                    return inList ? (
                                      <button
                                        key={dep}
                                        type="button"
                                        onClick={() => jumpToPathIfPresent(dep)}
                                        className="font-mono-tui text-[11px] px-2 py-0.5 rounded-[6px] border border-[rgba(212,175,99,0.28)] bg-[var(--accent-soft)] text-[var(--accent)] hover:opacity-85 cursor-pointer"
                                      >
                                        {dep}
                                      </button>
                                    ) : (
                                      <span
                                        key={dep}
                                        className="font-mono-tui text-[11px] px-2 py-0.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-deep)] text-[var(--dim)]"
                                      >
                                        {dep}
                                      </span>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {selectedStep.imports.length > 0 && (
                              <div className="space-y-1">
                                <div className="font-mono-tui text-[11px] text-[var(--muted)]">
                                  importa ({selectedStep.outDegree})
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {selectedStep.imports.map((dep) => {
                                    const inList = steps.some(
                                      (s) => s.path === dep
                                    );
                                    return inList ? (
                                      <button
                                        key={dep}
                                        type="button"
                                        onClick={() => jumpToPathIfPresent(dep)}
                                        className="font-mono-tui text-[11px] px-2 py-0.5 rounded-[6px] border border-[rgba(212,175,99,0.28)] bg-[var(--accent-soft)] text-[var(--accent)] hover:opacity-85 cursor-pointer"
                                      >
                                        {dep}
                                      </button>
                                    ) : (
                                      <span
                                        key={dep}
                                        className="font-mono-tui text-[11px] px-2 py-0.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-deep)] text-[var(--dim)]"
                                      >
                                        {dep}
                                      </span>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Code Preview */}
                        {selectedStep.previewLines && (
                          <div className="space-y-1.5 pt-2 border-t border-[var(--line)]">
                            <div className="font-mono-tui text-[11px] text-[var(--muted)]">
                              prévia ({selectedStep.language} · {selectedStep.loc}{" "}
                              linhas)
                            </div>
                            <pre className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-deep)] p-3 font-mono-tui text-[11px] leading-relaxed text-[var(--fg)]/90 overflow-x-auto max-h-[260px] overflow-y-auto">
                              <code>{selectedStep.previewLines}</code>
                            </pre>
                          </div>
                        )}
                      </div>
                    </div>
                  </aside>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
