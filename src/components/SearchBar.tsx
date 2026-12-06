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
      {/* Subtle Terminal Prompt Chrome */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-white/[0.06] text-[11px]">
        <div className="flex items-center gap-2 font-mono-tui">
          <span className="text-[#34D399]">crivo</span>
          <span className="text-[#5C6573]">›</span>
          <span className="text-[#9BA3B0]">radar</span>
        </div>

        {urlMode ? (
          <span className="font-mono-tui px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#38BDF8]/12 border border-[#38BDF8]/35 text-[#38BDF8]">
            MODO LINK DIRETO
          </span>
        ) : (
          <span className="text-[11px] text-[#5C6573] font-prose">
            Digite um tema ou cole uma URL para Raio-X
          </span>
        )}
      </div>

      {/* Main Spacious Command Input */}
      <div className="px-4 py-3.5 flex items-center gap-3">
        <span
          aria-hidden="true"
          className="font-mono-tui text-base font-bold text-[#34D399] select-none shrink-0"
        >
          ›
        </span>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="O que você quer aprender hoje? (ou cole uma URL para Raio-X direto)"
          className="w-full bg-transparent text-[15px] text-[#EEF2F6] placeholder-[#5C6573] font-prose focus:outline-none"
          disabled={loading}
        />
        {!query && !loading && (
          <span
            aria-hidden="true"
            className="inline-block w-2 h-4 rounded-[1px] bg-[#34D399]/80 animate-cursor shrink-0"
          />
        )}
        <button
          type="submit"
          disabled={loading || !query.trim()}
          className={`shrink-0 px-4 py-2 rounded-lg font-mono-tui text-xs font-semibold tracking-wide transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
            urlMode
              ? "bg-[#38BDF8] text-[#080A0D] hover:bg-[#7DD3FC]"
              : "bg-[#34D399] text-[#080A0D] hover:bg-[#4ADE80]"
          }`}
        >
          {loading ? "VARRENDO..." : urlMode ? "INSPECIONAR" : "FILTRAR"}
        </button>
      </div>

      {/* Collapsible --foco Secondary Input */}
      {focusVisible && (
        <div className="mx-4 mb-3 flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[#090C10] border border-white/[0.07] focus-within:border-[#34D399]/40 text-xs">
          <span className="font-mono-tui text-[11px] text-[#34D399] shrink-0">
            --foco
          </span>
          <input
            type="text"
            value={mustHave}
            onChange={(e) => setMustHave(e.target.value)}
            placeholder="O que não pode faltar? (ex: exemplos em código, HNSW, exercícios)"
            className="w-full bg-transparent text-xs text-[#EEF2F6] placeholder-[#5C6573] font-prose focus:outline-none"
            disabled={loading}
          />
          <button
            type="button"
            onClick={() => {
              setMustHave("");
              setShowFocus(false);
            }}
            aria-label="Fechar filtro --foco"
            className="font-mono-tui text-[11px] text-[#5C6573] hover:text-[#EEF2F6] px-1 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {/* Quiet, Uncluttered Filter Ribbon */}
      <div className="px-4 py-2.5 border-t border-white/[0.06] bg-white/[0.015] flex flex-wrap items-center justify-between gap-2.5 text-xs">
        {/* Format Segmented Group */}
        <div
          role="group"
          aria-label="Formato"
          className="inline-flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-[#080A0D] border border-white/[0.06]"
        >
          <button
            type="button"
            onClick={() => setSelectedFormats([])}
            className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
              selectedFormats.length === 0
                ? "bg-[#171E28] text-[#34D399]"
                : "text-[#9BA3B0] hover:text-[#EEF2F6]"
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
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-[#171E28] text-[#34D399]"
                    : "text-[#9BA3B0] hover:text-[#EEF2F6]"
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
            className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#080A0D] border border-white/[0.06]"
          >
            {LANG_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLanguage(opt.id)}
                className={`px-2 py-1 rounded-md font-mono-tui text-[11px] transition-colors cursor-pointer ${
                  language === opt.id
                    ? "bg-[#171E28] text-[#38BDF8]"
                    : "text-[#9BA3B0] hover:text-[#EEF2F6]"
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
            className="px-2.5 py-1 rounded-lg bg-[#080A0D] border border-white/[0.06] text-[11px] text-[#9BA3B0] hover:border-white/[0.14] focus:border-[#34D399]/50 focus:outline-none cursor-pointer"
          >
            {LEVEL_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-[#0E1217]">
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowFocus((s) => !s)}
            aria-expanded={focusVisible}
            className={`px-2.5 py-1 rounded-lg font-mono-tui text-[11px] border transition-colors cursor-pointer ${
              focusVisible
                ? "border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]"
                : "border-white/[0.06] bg-[#080A0D] text-[#9BA3B0] hover:text-[#EEF2F6] hover:border-white/[0.14]"
            }`}
          >
            {focusVisible ? "--foco" : "+ --foco"}
          </button>
        </div>
      </div>

      {/* Active Scan Phosphor Sweep */}
      {loading && (
        <div className="h-[2px] w-full bg-[#131820] overflow-hidden relative">
          <div className="h-full w-1/3 bg-gradient-to-r from-transparent via-[#34D399] to-transparent animate-scan-sweep" />
        </div>
      )}
    </form>
  );
}
