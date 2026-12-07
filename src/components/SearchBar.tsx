import { CornerDownLeft, Link2, SlidersHorizontal, X } from "lucide-react";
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
            {hero && !focusVisible && (
              <span className="text-[12px] text-[var(--muted)]">
                exigir termo no conteúdo
              </span>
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
      </div>
    </form>
  );
}
