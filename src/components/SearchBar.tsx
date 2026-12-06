import { useState, type FormEvent, type RefObject } from "react";
import type {
  DifficultyLevel,
  LanguageFilter,
  MaterialFormat,
  SearchRequest,
} from "../types/crivo";

interface SearchBarProps {
  loading: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  onSearch: (req: SearchRequest) => void;
  onInspectUrl: (
    url: string,
    mustHave: string | null,
    language: LanguageFilter,
    level: DifficultyLevel
  ) => void;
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
  { id: "any", label: "Qualquer nível" },
  { id: "beginner", label: "Iniciante" },
  { id: "intermediate", label: "Intermediário" },
  { id: "advanced", label: "Avançado" },
];

export function isDirectUrl(value: string): boolean {
  const trimmed = value.trim();
  return /^https?:\/\/\S+$/i.test(trimmed);
}

export function SearchBar({
  loading,
  inputRef,
  onSearch,
  onInspectUrl,
}: SearchBarProps) {
  const [query, setQuery] = useState("");
  const [mustHave, setMustHave] = useState("");
  const [showFocus, setShowFocus] = useState(false);
  const [selectedFormats, setSelectedFormats] = useState<MaterialFormat[]>([]);
  const [language, setLanguage] = useState<LanguageFilter>("both");
  const [level, setLevel] = useState<DifficultyLevel>("any");

  const urlMode = isDirectUrl(query);
  const focusVisible = showFocus || mustHave.trim().length > 0;

  function toggleFormat(fmt: MaterialFormat) {
    setSelectedFormats((prev) =>
      prev.includes(fmt) ? prev.filter((f) => f !== fmt) : [...prev, fmt]
    );
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || loading) return;
    const mh = mustHave.trim() ? mustHave.trim() : null;

    if (urlMode) {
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

  return (
    <form
      onSubmit={handleSubmit}
      className={`crivo-command-box relative overflow-hidden ${
        loading ? "tui-panel-active" : ""
      }`}
    >
      {/* Header Bar */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-[var(--line)] text-[12px]">
        <div className="flex items-center gap-2">
          <span className="text-[var(--accent)]">~/radar</span>
        </div>

        {urlMode ? (
          <span className="text-[12px] text-[var(--accent)] font-bold">
            [modo link direto]
          </span>
        ) : (
          <span className="text-[12px] text-[var(--dim)]">
            digite um tema ou cole uma url para raio-x
          </span>
        )}
      </div>

      {/* Main Prompt Input */}
      <div className="px-4 py-3 flex items-center gap-3">
        <span
          aria-hidden="true"
          className="text-[14px] font-bold text-[var(--accent)] select-none shrink-0"
        >
          ❯
        </span>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="o que você quer aprender hoje? (ou cole uma url)"
          className="w-full bg-transparent text-[13px] text-[var(--fg)] placeholder-[var(--dim)] focus:outline-none"
          disabled={loading}
        />
        {!query && !loading && (
          <span
            aria-hidden="true"
            className="inline-block w-[7px] h-[14px] bg-[var(--accent)] animate-cursor shrink-0"
          />
        )}
        <button
          type="submit"
          disabled={loading || !query.trim()}
          className="shrink-0 px-3 py-1.5 text-[12px] font-bold border border-[var(--accent)] bg-[var(--bg-raised)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--bg)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          {loading ? "varrendo..." : urlMode ? "inspecionar" : "filtrar"}
        </button>
      </div>

      {/* Collapsible --foco Secondary Input */}
      {focusVisible && (
        <div className="mx-4 mb-3 flex items-center gap-2.5 px-3 py-2 bg-[var(--bg-raised)] border border-[var(--line)] focus-within:border-[var(--accent)] text-[12px]">
          <span className="text-[var(--accent)] shrink-0">--foco</span>
          <input
            type="text"
            value={mustHave}
            onChange={(e) => setMustHave(e.target.value)}
            placeholder="o que não pode faltar? (ex: exemplos em código, exercícios)"
            className="w-full bg-transparent text-[12px] text-[var(--fg)] placeholder-[var(--dim)] focus:outline-none"
            disabled={loading}
          />
          <button
            type="button"
            onClick={() => {
              setMustHave("");
              setShowFocus(false);
            }}
            aria-label="Fechar filtro --foco"
            className="text-[12px] text-[var(--dim)] hover:text-[var(--fg)] px-1 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="px-4 py-2 border-t border-[var(--line)] bg-[var(--bg-raised)] flex flex-wrap items-center justify-between gap-2.5 text-[12px]">
        {/* Format Group */}
        <div
          role="group"
          aria-label="Formato"
          className="inline-flex flex-wrap items-center gap-1"
        >
          <button
            type="button"
            onClick={() => setSelectedFormats([])}
            className={`px-2 py-0.5 border transition-colors cursor-pointer ${
              selectedFormats.length === 0
                ? "border-[var(--accent)] text-[var(--accent)] font-bold"
                : "border-transparent text-[var(--dim)] hover:text-[var(--fg)]"
            }`}
          >
            Todos
          </button>
          {FORMAT_OPTIONS.map((opt) => {
            const active = selectedFormats.includes(opt.id);
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => toggleFormat(opt.id)}
                className={`px-2 py-0.5 border transition-colors cursor-pointer ${
                  active
                    ? "border-[var(--accent)] text-[var(--accent)] font-bold"
                    : "border-transparent text-[var(--dim)] hover:text-[var(--fg)]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Language, Level & --foco Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Idioma"
            className="inline-flex items-center gap-1"
          >
            {LANG_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLanguage(opt.id)}
                className={`px-2 py-0.5 border transition-colors cursor-pointer ${
                  language === opt.id
                    ? "border-[var(--accent)] text-[var(--accent)] font-bold"
                    : "border-transparent text-[var(--dim)] hover:text-[var(--fg)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Nível de dificuldade"
            value={level}
            onChange={(e) => setLevel(e.target.value as DifficultyLevel)}
            className="px-2 py-0.5 bg-[var(--bg)] border border-[var(--line)] text-[12px] text-[var(--fg)] focus:border-[var(--accent)] focus:outline-none cursor-pointer"
          >
            {LEVEL_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-[var(--bg)]">
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowFocus((s) => !s)}
            aria-expanded={focusVisible}
            className={`px-2 py-0.5 border transition-colors cursor-pointer ${
              focusVisible
                ? "border-[var(--accent)] text-[var(--accent)]"
                : "border-[var(--line)] bg-[var(--bg)] text-[var(--dim)] hover:text-[var(--fg)]"
            }`}
          >
            {focusVisible ? "--foco" : "+ --foco"}
          </button>
        </div>
      </div>

      {/* Active Scan Line */}
      {loading && (
        <div className="h-[2px] w-full bg-[var(--line)] overflow-hidden relative">
          <div className="h-full w-1/3 bg-[var(--accent)] animate-scan-sweep" />
        </div>
      )}
    </form>
  );
}
