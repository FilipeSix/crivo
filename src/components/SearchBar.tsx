import { useState, type FormEvent, type RefObject } from "react";
import type {
  DifficultyLevel,
  LanguageFilter,
  MaterialFormat,
  SearchRequest,
} from "../types/crivo";
import { BoxFrame } from "./BoxFrame";
import { MascotCat } from "./MascotCat";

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
  { id: "video", label: "vídeos" },
  { id: "pdf", label: "pdfs" },
  { id: "guide", label: "guias" },
  { id: "course", label: "cursos" },
];

const LANG_OPTIONS: { id: LanguageFilter; label: string }[] = [
  { id: "both", label: "pt+en" },
  { id: "pt", label: "pt" },
  { id: "en", label: "en" },
];

const LEVEL_OPTIONS: { id: DifficultyLevel; label: string }[] = [
  { id: "any", label: "qualquer" },
  { id: "beginner", label: "iniciante" },
  { id: "intermediate", label: "intermediário" },
  { id: "advanced", label: "avançado" },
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
  const [inputFocused, setInputFocused] = useState(false);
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
    <form onSubmit={handleSubmit} className="relative">
      <MascotCat />
      <BoxFrame
        title="~/radar"
        active={loading || inputFocused}
        typewriterTitle
        className="z-[2]"
        right={
          urlMode ? (
            <span className="text-[var(--accent)] font-bold">
              modo link direto
            </span>
          ) : undefined
        }
      >
        {/* Terminal Prompt Row */}
        <div className="flex items-center gap-2 py-1">
          <span
            aria-hidden="true"
            className="text-[var(--accent)] font-bold select-none shrink-0"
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
              placeholder="o que você quer aprender hoje? (ou cole uma url)"
              className={`w-full bg-transparent text-[13px] text-[var(--fg)] placeholder-[var(--dim)] focus:outline-none ${
                !query && inputFocused ? "caret-transparent" : "caret-[var(--accent)]"
              }`}
              disabled={loading}
            />
            {!query && inputFocused && !loading && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-0 text-[var(--accent)] animate-cursor"
              >
                █
              </span>
            )}
          </div>

          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="tui-action shrink-0 text-[12px] text-[var(--accent)] disabled:text-[var(--dim)] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {loading
              ? "[varrendo...]"
              : urlMode
                ? "[enter] inspecionar"
                : "[enter] filtrar"}
          </button>
        </div>

        {/* Collapsible --foco Secondary Input */}
        {focusVisible && (
          <div className="mt-2 pt-2 border-t border-[var(--line)] flex items-center gap-2 text-[12px]">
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
              className="tui-action-dim shrink-0"
            >
              [×]
            </button>
          </div>
        )}

        {/* Text-Bracket Filters */}
        <div className="mt-2.5 pt-2 border-t border-[var(--line)] flex flex-wrap items-center justify-between gap-y-1.5 gap-x-4 text-[12px]">
          {/* Formats */}
          <div
            role="group"
            aria-label="Formato"
            className="flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              onClick={() => setSelectedFormats([])}
              className={`cursor-pointer transition-colors ${
                selectedFormats.length === 0
                  ? "text-[var(--accent)] underline underline-offset-4 font-bold"
                  : "text-[var(--dim)] hover:text-[var(--fg)]"
              }`}
            >
              {selectedFormats.length === 0 ? "[todos]" : "todos"}
            </button>
            {FORMAT_OPTIONS.map((opt) => {
              const active = selectedFormats.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => toggleFormat(opt.id)}
                  className={`cursor-pointer transition-colors ${
                    active
                      ? "text-[var(--accent)] underline underline-offset-4 font-bold"
                      : "text-[var(--dim)] hover:text-[var(--fg)]"
                  }`}
                >
                  {active ? `[${opt.label}]` : opt.label}
                </button>
              );
            })}
          </div>

          {/* Language, Level & --foco */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <div
              role="group"
              aria-label="Idioma"
              className="inline-flex items-center gap-1.5"
            >
              {LANG_OPTIONS.map((opt) => {
                const active = language === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLanguage(opt.id)}
                    className={`cursor-pointer transition-colors ${
                      active
                        ? "text-[var(--accent)] underline underline-offset-4 font-bold"
                        : "text-[var(--dim)] hover:text-[var(--fg)]"
                    }`}
                  >
                    {active ? `[${opt.label}]` : opt.label}
                  </button>
                );
              })}
            </div>

            <span className="text-[var(--line)]">│</span>

            <div
              role="group"
              aria-label="Nível de dificuldade"
              className="inline-flex items-center gap-1.5"
            >
              {LEVEL_OPTIONS.map((opt) => {
                const active = level === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLevel(opt.id)}
                    className={`cursor-pointer transition-colors ${
                      active
                        ? "text-[var(--accent)] underline underline-offset-4 font-bold"
                        : "text-[var(--dim)] hover:text-[var(--fg)]"
                    }`}
                  >
                    {active ? `[${opt.label}]` : opt.label}
                  </button>
                );
              })}
            </div>

            <span className="text-[var(--line)]">│</span>

            <button
              type="button"
              onClick={() => setShowFocus((s) => !s)}
              aria-expanded={focusVisible}
              className={`cursor-pointer transition-colors ${
                focusVisible
                  ? "text-[var(--accent)] underline underline-offset-4 font-bold"
                  : "text-[var(--dim)] hover:text-[var(--fg)]"
              }`}
            >
              {focusVisible ? "[--foco]" : "+ --foco"}
            </button>
          </div>
        </div>
      </BoxFrame>
    </form>
  );
}
