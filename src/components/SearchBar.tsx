import {
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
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
  hero?: boolean;
  suggestions?: string[];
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
    ? "cursor-pointer text-[var(--accent)] font-bold underline decoration-2 underline-offset-4 transition-colors"
    : "cursor-pointer text-[var(--fg)]/70 hover:text-[var(--fg)] hover:underline hover:decoration-1 hover:underline-offset-4 transition-colors";
}

export function SearchBar({
  loading,
  hero = false,
  suggestions = [],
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
        <div
          className={`flex items-center gap-3 ${
            hero ? "min-h-[52px] py-1.5" : "min-h-[40px] py-1"
          }`}
        >
          <span
            aria-hidden="true"
            className={`text-[var(--accent)] font-bold select-none shrink-0 ${
              hero ? "text-[18px]" : "text-[15px]"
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
              onKeyDown={handleInputKeyDown}
              placeholder="o que você quer aprender hoje? (ou cole uma url)"
              className={`w-full bg-transparent text-[var(--fg)] placeholder-[var(--dim)] focus:outline-none ${
                hero ? "text-[17px] leading-snug" : "text-[15px]"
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
                className={`pointer-events-none absolute left-0 text-[var(--accent)] animate-cursor ${
                  hero ? "text-[17px]" : "text-[15px]"
                }`}
              >
                █
              </span>
            )}
          </div>

          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="tui-action shrink-0 text-[13px] font-bold text-[var(--accent)] disabled:text-[var(--dim)] disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {loading
              ? "[varrendo...]"
              : urlMode
                ? "[enter] inspecionar"
                : "[enter] filtrar"}
          </button>
        </div>

        {/* Labeled Filters (Hero: stacked rows; Compact: dense labeled rows) */}
        <div
          className={`mt-2.5 pt-3 border-t border-[var(--line)] text-[13px] ${
            hero ? "space-y-2" : "flex flex-wrap items-center gap-x-6 gap-y-2"
          }`}
        >
          {/* tipo */}
          <div
            role="group"
            aria-label="Formato"
            onKeyDown={handleGroupArrowNav}
            className="flex flex-wrap items-center gap-x-3.5 gap-y-1"
          >
            <span
              className={`text-[var(--dim)] select-none shrink-0 ${
                hero ? "w-[9ch]" : ""
              }`}
            >
              tipo
            </span>
            <button
              type="button"
              aria-pressed={selectedFormats.length === 0}
              onClick={() => setSelectedFormats([])}
              className={filterOptionClass(selectedFormats.length === 0)}
            >
              todos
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
            className="flex flex-wrap items-center gap-x-3.5 gap-y-1"
          >
            <span
              className={`text-[var(--dim)] select-none shrink-0 ${
                hero ? "w-[9ch]" : ""
              }`}
            >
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
            className="flex flex-wrap items-center gap-x-3.5 gap-y-1"
          >
            <span
              className={`text-[var(--dim)] select-none shrink-0 ${
                hero ? "w-[9ch]" : ""
              }`}
            >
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
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
            <span
              className={`text-[var(--dim)] select-none shrink-0 ${
                hero ? "w-[9ch]" : ""
              }`}
            >
              foco
            </span>
            <button
              type="button"
              onClick={() => setShowFocus((s) => !s)}
              aria-expanded={focusVisible}
              title='exige que o termo apareça no conteúdo real do material (ex.: "python", "prática", "exercícios")'
              className={filterOptionClass(focusVisible)}
            >
              {focusVisible ? "--foco" : "+ --foco"}
            </button>
            {hero && !focusVisible && (
              <span className="text-[var(--dim)]">
                (adicionar um foco, ex.: &quot;python&quot;, &quot;prática&quot;)
              </span>
            )}
          </div>
        </div>

        {/* Collapsible --foco Secondary Input */}
        {focusVisible && (
          <div className="mt-2.5 pt-2.5 border-t border-[var(--line)] flex items-center gap-2.5 text-[13px]">
            <span className="text-[var(--accent)] font-bold shrink-0">
              --foco
            </span>
            <input
              type="text"
              value={mustHave}
              onChange={(e) => setMustHave(e.target.value)}
              placeholder="o que não pode faltar? (ex: exemplos em código, exercícios)"
              className="w-full bg-transparent text-[14px] text-[var(--fg)] placeholder-[var(--dim)] focus:outline-none"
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
      </BoxFrame>
    </form>
  );
}
