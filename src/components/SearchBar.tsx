import {
  CornerDownLeft,
  Layers,
  Link2,
  SlidersHorizontal,
  Upload,
  X,
} from "lucide-react";
import {
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
import {
  extractBatchUrls,
  MAX_BATCH_FILE_BYTES,
  MAX_BATCH_URLS,
  summarizeBatchInput,
} from "../lib/batchUrls";
import type {
  BatchInspectRequest,
  DifficultyLevel,
  LanguageFilter,
  MaterialFormat,
  SearchRequest,
} from "../types/crivo";

interface SearchBarProps {
  loading: boolean;
  hero?: boolean;
  suggestions?: string[];
  savedUrls?: Set<string>;
  collections?: string[];
  inputRef?: RefObject<HTMLInputElement | null>;
  onSearch: (req: SearchRequest) => void;
  onInspectUrl: (
    url: string,
    mustHave: string | null,
    language: LanguageFilter,
    level: DifficultyLevel
  ) => void;
  onInspectBatch?: (req: BatchInspectRequest) => void;
}

const FORMAT_OPTIONS: { id: MaterialFormat; label: string }[] = [
  { id: "video", label: "Vídeos" },
  { id: "pdf", label: "PDFs" },
  { id: "guide", label: "Guias" },
  { id: "course", label: "Cursos" },
];

const LANG_OPTIONS: { id: LanguageFilter; label: string }[] = [
  { id: "both", label: "PT + EN" },
  { id: "pt", label: "PT" },
  { id: "en", label: "EN" },
];

const LEVEL_OPTIONS: { id: DifficultyLevel; label: string }[] = [
  { id: "any", label: "Qualquer" },
  { id: "beginner", label: "Iniciante" },
  { id: "intermediate", label: "Intermediário" },
  { id: "advanced", label: "Avançado" },
];

const BATCH_SCORE_PRESETS = [50, 60, 75] as const;
const EMPTY_SAVED_URLS = new Set<string>();

export function isDirectUrl(value: string): boolean {
  const trimmed = value.trim();
  return /^https?:\/\/\S+$/i.test(trimmed);
}

function handleGroupArrowNav(e: ReactKeyboardEvent<HTMLDivElement>) {
  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
  const buttons = Array.from(
    e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")
  );
  if (buttons.length <= 1) return;
  const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (idx === -1) return;
  e.preventDefault();
  const next =
    e.key === "ArrowRight"
      ? (idx + 1) % buttons.length
      : (idx - 1 + buttons.length) % buttons.length;
  buttons[next]?.focus();
}

function filterOptionClass(active: boolean): string {
  return active
    ? "cursor-pointer px-2 py-0.5 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent)] font-medium transition-colors"
    : "cursor-pointer px-2 py-0.5 rounded-[6px] text-[var(--dim)] hover:text-[var(--fg)] hover:bg-[rgba(242,239,233,0.05)] transition-colors";
}

export function SearchBar({
  loading,
  hero = false,
  suggestions = [],
  savedUrls = EMPTY_SAVED_URLS,
  collections = [],
  inputRef,
  onSearch,
  onInspectUrl,
  onInspectBatch,
}: SearchBarProps) {
  const [query, setQuery] = useState("");
  const [mustHave, setMustHave] = useState("");
  const [showFocus, setShowFocus] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [selectedFormats, setSelectedFormats] = useState<MaterialFormat[]>([]);
  const [language, setLanguage] = useState<LanguageFilter>("both");
  const [level, setLevel] = useState<DifficultyLevel>("any");

  // Batch triage drawer state
  const [showBatch, setShowBatch] = useState(false);
  const [batchInput, setBatchInput] = useState("");
  const [minScore, setMinScore] = useState<number>(60);
  const [skipAlreadySaved, setSkipAlreadySaved] = useState(true);
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(false);
  const [autoSaveCollection, setAutoSaveCollection] = useState("Gerais");
  const [batchFileError, setBatchFileError] = useState<string | null>(null);
  const [importedFileName, setImportedFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const urlMode = isDirectUrl(query);
  const focusVisible = showFocus || mustHave.trim().length > 0;

  const batchSummary = useMemo(
    () => summarizeBatchInput(batchInput, savedUrls, skipAlreadySaved),
    [batchInput, savedUrls, skipAlreadySaved]
  );

  function handleMainPaste(e: ClipboardEvent<HTMLInputElement>) {
    if (!onInspectBatch || loading) return;
    const pasted = e.clipboardData?.getData("text") ?? "";
    if (!pasted) return;
    const { uniqueUrls } = extractBatchUrls(pasted);
    if (uniqueUrls.length >= 2) {
      e.preventDefault();
      setBatchInput(pasted);
      setBatchFileError(null);
      setImportedFileName(null);
      setShowBatch(true);
    }
  }

  function handleBatchFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_BATCH_FILE_BYTES) {
      setBatchFileError(
        "Arquivo muito grande (limite de 2 MB). Reduza ou cole os links diretamente."
      );
      return;
    }
    setBatchFileError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === "string" ? reader.result : "";
      setBatchInput(content);
      setImportedFileName(file.name);
      setShowBatch(true);
    };
    reader.onerror = () => {
      setBatchFileError("Não foi possível ler o arquivo selecionado.");
    };
    reader.readAsText(file);
  }

  function handleRunBatch() {
    if (!onInspectBatch || loading || batchSummary.willInspectCount === 0) return;
    const mh = mustHave.trim() ? mustHave.trim() : null;
    const targetCol = autoSaveEnabled
      ? autoSaveCollection.trim() || "Gerais"
      : null;

    onInspectBatch({
      rawInput: batchInput,
      mustHave: mh,
      language,
      level,
      minScore,
      skipAlreadySaved,
      autoSaveCollection: targetCol,
    });
  }

  function handleBatchTextareaKeyDown(
    e: ReactKeyboardEvent<HTMLTextAreaElement>
  ) {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      handleRunBatch();
    }
  }

  function toggleFormat(fmt: MaterialFormat) {
    setSelectedFormats((prev) =>
      prev.includes(fmt) ? prev.filter((f) => f !== fmt) : [...prev, fmt]
    );
  }

  function runSearch(targetQuery: string) {
    const trimmed = targetQuery.trim();
    if (!trimmed || loading) return;
    const mh = mustHave.trim() ? mustHave.trim() : null;

    if (isDirectUrl(trimmed)) {
      onInspectUrl(trimmed, mh, language, level);
    } else {
      onSearch({
        query: trimmed,
        mustHave: mh,
        formats: selectedFormats,
        language,
        level,
      });
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    runSearch(query);
  }

  function handleInputKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (
      hero &&
      !loading &&
      query.length === 0 &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      (e.key === "1" || e.key === "2" || e.key === "3")
    ) {
      const idx = Number(e.key) - 1;
      const topic = suggestions[idx];
      if (topic) {
        e.preventDefault();
        setQuery(topic);
        runSearch(topic);
      }
    }
  }

  return (
    <form onSubmit={handleSubmit} className="relative z-[2]">
      <div className="surface-command rounded-[12px] overflow-hidden">
        {/* Command Prompt Input Row */}
        <div
          className={`flex items-center gap-3 px-5 ${
            hero ? "min-h-[60px] py-3" : "min-h-[52px] py-2.5"
          }`}
        >
          <span
            aria-hidden="true"
            className={`font-mono-tui text-[var(--accent)] font-medium select-none shrink-0 ${
              hero ? "text-[18px]" : "text-[16px]"
            }`}
          >
            ❯
          </span>

          <div className="relative flex-1 flex items-center min-w-0">
            <input
              ref={inputRef}
              type="text"
              value={query}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
              onChange={(e) => setQuery(e.target.value)}
              onPaste={handleMainPaste}
              onKeyDown={handleInputKeyDown}
              placeholder="O que você quer aprender hoje? (ou cole uma URL)"
              className={`w-full bg-transparent text-[var(--fg)] placeholder-[var(--muted)] focus:outline-none ${
                hero ? "text-[16px] leading-snug" : "text-[15px]"
              } ${
                !query && inputFocused
                  ? "caret-transparent"
                  : "caret-[var(--accent)]"
              }`}
              disabled={loading}
            />
            {!query && inputFocused && !loading && (
              <span
                aria-hidden="true"
                className={`font-mono-tui pointer-events-none absolute left-0 text-[var(--accent)] animate-cursor ${
                  hero ? "text-[16px]" : "text-[15px]"
                }`}
              >
                █
              </span>
            )}
          </div>

          {urlMode && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent)] font-mono-tui text-[11px] shrink-0">
              <Link2 size={13} strokeWidth={1.5} />
              <span>Modo link direto</span>
            </span>
          )}

          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="btn-primary h-9 px-4 text-[13px] shrink-0"
          >
            <span>
              {loading
                ? "Varrendo..."
                : urlMode
                  ? "Inspecionar"
                  : "Filtrar"}
            </span>
            {!loading && (
              <CornerDownLeft size={14} strokeWidth={1.75} className="opacity-70" />
            )}
          </button>
        </div>

        {/* Clean Structured Filters Bar */}
        <div
          className={`px-5 py-3 border-t border-[var(--line)] bg-[rgba(255,255,255,0.015)] text-[13px] ${
            hero
              ? "grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2.5"
              : "flex flex-wrap items-center gap-x-6 gap-y-2"
          }`}
        >
          {/* tipo */}
          <div
            role="group"
            aria-label="Formato"
            onKeyDown={handleGroupArrowNav}
            className="flex flex-wrap items-center gap-1"
          >
            <span className="font-mono-tui text-[11px] text-[var(--muted)] w-[6.5ch] shrink-0 select-none">
              tipo
            </span>
            <button
              type="button"
              aria-pressed={selectedFormats.length === 0}
              onClick={() => setSelectedFormats([])}
              className={filterOptionClass(selectedFormats.length === 0)}
            >
              Todos
            </button>
            {FORMAT_OPTIONS.map((opt) => {
              const active = selectedFormats.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleFormat(opt.id)}
                  className={filterOptionClass(active)}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* idioma */}
          <div
            role="group"
            aria-label="Idioma"
            onKeyDown={handleGroupArrowNav}
            className="flex flex-wrap items-center gap-1"
          >
            <span className="font-mono-tui text-[11px] text-[var(--muted)] w-[6.5ch] shrink-0 select-none">
              idioma
            </span>
            {LANG_OPTIONS.map((opt) => {
              const active = language === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setLanguage(opt.id)}
                  className={filterOptionClass(active)}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* nível */}
          <div
            role="group"
            aria-label="Nível de dificuldade"
            onKeyDown={handleGroupArrowNav}
            className="flex flex-wrap items-center gap-1"
          >
            <span className="font-mono-tui text-[11px] text-[var(--muted)] w-[6.5ch] shrink-0 select-none">
              nível
            </span>
            {LEVEL_OPTIONS.map((opt) => {
              const active = level === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setLevel(opt.id)}
                  className={filterOptionClass(active)}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* foco */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono-tui text-[11px] text-[var(--muted)] w-[6.5ch] shrink-0 select-none">
              foco
            </span>
            <button
              type="button"
              onClick={() => setShowFocus((s) => !s)}
              aria-expanded={focusVisible}
              title='Exige que o termo apareça no conteúdo real do material (ex.: "python", "prática", "exercícios")'
              className={`inline-flex items-center gap-1.5 font-mono-tui text-[12px] ${filterOptionClass(
                focusVisible
              )}`}
            >
              <SlidersHorizontal size={12} strokeWidth={1.5} />
              <span>{focusVisible ? "--foco" : "+ --foco"}</span>
            </button>
            {hero && !focusVisible && !onInspectBatch && (
              <span className="text-[12px] text-[var(--muted)]">
                exigir termo no conteúdo
              </span>
            )}
            {onInspectBatch && (
              <>
                <span className="text-[var(--line-strong)] px-1 select-none">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => setShowBatch((v) => !v)}
                  aria-expanded={showBatch}
                  title="Passar vários links ou arquivo de favoritos pelo crivo de uma vez"
                  className={`inline-flex items-center gap-1.5 font-mono-tui text-[12px] ${filterOptionClass(
                    showBatch
                  )}`}
                >
                  <Layers size={13} strokeWidth={1.5} />
                  <span>Lote</span>
                  {batchSummary.willInspectCount > 0 && (
                    <span className="tabular-nums opacity-80">
                      ({batchSummary.willInspectCount})
                    </span>
                  )}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Collapsible --foco Secondary Input */}
        {focusVisible && (
          <div className="px-5 py-3 border-t border-[var(--line)] bg-[var(--bg-deep)]/40 flex items-center gap-3 text-[13px]">
            <span className="font-mono-tui text-[12px] text-[var(--accent)] font-medium shrink-0">
              --foco
            </span>
            <input
              type="text"
              value={mustHave}
              onChange={(e) => setMustHave(e.target.value)}
              placeholder="O que não pode faltar? (ex: exemplos em código, exercícios)"
              className="w-full bg-transparent text-[14px] text-[var(--fg)] placeholder-[var(--muted)] focus:outline-none"
              disabled={loading}
            />
            <button
              type="button"
              onClick={() => {
                setMustHave("");
                setShowFocus(false);
              }}
              aria-label="Fechar filtro --foco"
              className="btn-ghost p-1 shrink-0"
            >
              <X size={15} strokeWidth={1.5} />
            </button>
          </div>
        )}

        {/* Collapsible Batch Triage Drawer (Crivo em Lote) */}
        {showBatch && onInspectBatch && (
          <div className="px-5 py-4 border-t border-[var(--line)] bg-[var(--bg-deep)]/55 space-y-3 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers
                  size={14}
                  strokeWidth={1.5}
                  className="text-[var(--accent)]"
                />
                <span className="font-mono-tui text-[11px] text-[var(--fg)] uppercase tracking-[0.06em]">
                  Crivo em lote
                </span>
                <span className="text-[12px] text-[var(--muted)]">
                  · até {MAX_BATCH_URLS} links novos por rodada
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowBatch(false)}
                aria-label="Fechar painel de lote"
                className="btn-ghost p-1 shrink-0"
              >
                <X size={15} strokeWidth={1.5} />
              </button>
            </div>

            <textarea
              value={batchInput}
              onChange={(e) => {
                setBatchInput(e.target.value);
                setBatchFileError(null);
              }}
              onKeyDown={handleBatchTextareaKeyDown}
              rows={4}
              disabled={loading}
              placeholder="Cole vários links, uma lista do Notion/WhatsApp ou importe um arquivo (.txt, .md, favoritos .html)"
              className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-card)] px-3.5 py-2.5 font-mono-tui text-[12px] text-[var(--fg)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--accent-dim)] resize-y leading-relaxed"
            />

            {/* File upload + Live counter strip */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  data-testid="batch-file-input"
                  type="file"
                  accept=".txt,.md,.markdown,.html,.htm,.csv"
                  onChange={handleBatchFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => fileInputRef.current?.click()}
                  className="btn-secondary h-8 px-3 text-[12px]"
                >
                  <Upload size={13} strokeWidth={1.5} />
                  <span>Importar arquivo</span>
                </button>
                {importedFileName && (
                  <span className="font-mono-tui text-[11px] text-[var(--dim)] truncate max-w-[180px]">
                    {importedFileName}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono-tui text-[11px] tabular-nums text-[var(--dim)]">
                {batchSummary.totalExtracted > 0 ? (
                  <>
                    <span className="text-[var(--fg)]">
                      {batchSummary.totalExtracted}{" "}
                      {batchSummary.totalExtracted === 1 ? "único" : "únicos"}
                    </span>
                    {batchSummary.duplicateCount > 0 && (
                      <span>· {batchSummary.duplicateCount} dup</span>
                    )}
                    {batchSummary.alreadySavedCount > 0 && (
                      <span className="text-[var(--accent)]">
                        · {batchSummary.alreadySavedCount} já na Estante
                      </span>
                    )}
                    {batchSummary.truncatedCount > 0 && (
                      <span className="text-[var(--warn)]">
                        · +{batchSummary.truncatedCount} na próxima onda
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-[var(--muted)]">
                    Nenhum link detectado ainda
                  </span>
                )}
              </div>
            </div>

            {batchFileError && (
              <div
                role="alert"
                className="text-[12px] text-[var(--err)] bg-[rgba(229,72,77,0.08)] border border-[rgba(229,72,77,0.22)] rounded-[8px] px-3 py-2"
              >
                {batchFileError}
              </div>
            )}

            {batchSummary.totalExtracted > 0 &&
              batchSummary.willInspectCount === 0 && (
                <div className="text-[12px] text-[var(--dim)] bg-[var(--bg-card)] border border-[var(--line)] rounded-[8px] px-3 py-2">
                  Todos os links detectados já estão na Estante. Desmarque
                  &ldquo;Pular já salvos&rdquo; para reavaliar.
                </div>
              )}

            {/* Controls & Submit Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--line)]">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px]">
                {/* Min score cutoff */}
                <div
                  role="group"
                  aria-label="Nota mínima de corte"
                  className="flex items-center gap-1"
                >
                  <span className="font-mono-tui text-[11px] text-[var(--muted)] mr-1">
                    corte ≥
                  </span>
                  {BATCH_SCORE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      aria-pressed={minScore === preset}
                      onClick={() => setMinScore(preset)}
                      className={`font-mono-tui text-[11px] tabular-nums ${filterOptionClass(
                        minScore === preset
                      )}`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                {/* Skip already saved */}
                <label className="inline-flex items-center gap-1.5 text-[var(--dim)] hover:text-[var(--fg)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={skipAlreadySaved}
                    onChange={(e) => setSkipAlreadySaved(e.target.checked)}
                    className="accent-[var(--accent)] cursor-pointer"
                  />
                  <span>Pular já salvos</span>
                </label>

                {/* Optional Auto-save */}
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[var(--dim)] hover:text-[var(--fg)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoSaveEnabled}
                      onChange={(e) => setAutoSaveEnabled(e.target.checked)}
                      className="accent-[var(--accent)] cursor-pointer"
                    />
                    <span>Auto-salvar aprovados</span>
                  </label>
                  {autoSaveEnabled && (
                    <>
                      <input
                        type="text"
                        list="crivo-batch-collections"
                        value={autoSaveCollection}
                        onChange={(e) => setAutoSaveCollection(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            if (e.ctrlKey || e.metaKey) {
                              handleRunBatch();
                            }
                          }
                        }}
                        placeholder="Nome da coleção"
                        className="h-7 w-36 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-2 text-[12px] text-[var(--fg)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--accent-dim)]"
                      />
                      <datalist id="crivo-batch-collections">
                        {collections.map((col) => (
                          <option key={col} value={col} />
                        ))}
                      </datalist>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {batchInput.length > 0 && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setBatchInput("");
                      setImportedFileName(null);
                      setBatchFileError(null);
                    }}
                    className="btn-ghost h-8 px-2.5 text-[12px]"
                  >
                    Limpar
                  </button>
                )}
                <button
                  type="button"
                  disabled={loading || batchSummary.willInspectCount === 0}
                  onClick={handleRunBatch}
                  className="btn-primary h-8 px-3.5 text-[12px]"
                >
                  <span>
                    {loading
                      ? "Varrendo lote..."
                      : `Passar no crivo (${batchSummary.willInspectCount})`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </form>
  );
}
