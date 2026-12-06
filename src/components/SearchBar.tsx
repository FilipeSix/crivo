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

const FORMAT_OPTIONS: { id: MaterialFormat; tag: string; label: string }[] = [
  { id: "video", tag: "VID", label: "Vídeos" },
  { id: "pdf", tag: "PDF", label: "PDFs" },
  { id: "guide", tag: "DOC", label: "Guias" },
  { id: "course", tag: "CRS", label: "Cursos" },
];

const LANG_OPTIONS: { id: LanguageFilter; label: string }[] = [
  { id: "both", label: "PT+EN" },
  { id: "pt", label: "SÓ PT" },
  { id: "en", label: "SÓ EN" },
];

const LEVEL_OPTIONS: { id: DifficultyLevel; label: string }[] = [
  { id: "any", label: "QUALQUER" },
  { id: "beginner", label: "INICIANTE" },
  { id: "intermediate", label: "INTERMED" },
  { id: "advanced", label: "AVANÇADO" },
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
  const [selectedFormats, setSelectedFormats] = useState<MaterialFormat[]>([]);
  const [language, setLanguage] = useState<LanguageFilter>("both");
  const [level, setLevel] = useState<DifficultyLevel>("any");

  const urlMode = isDirectUrl(query);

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
      className={`tui-panel relative overflow-hidden transition-colors ${
        loading ? "tui-panel-active" : ""
      }`}
    >
      {/* Top ASCII Window Title Bar */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-[#242B35] bg-[#0D1014] text-[11px] text-[#8B949E]">
        <div className="flex items-center gap-2">
          <span className="text-[#34D399]">┌─</span>
          <span className="text-[#E6EDF3] font-semibold">crivo://radar</span>
          <span className="text-[#4B5563]">::</span>
          <span>motor determinístico · zero API paga</span>
        </div>
        {urlMode ? (
          <span className="px-2 py-0.5 text-[10px] font-bold bg-[#38BDF8]/15 border border-[#38BDF8]/50 text-[#38BDF8]">
            [MODO LINK DIRETO]
          </span>
        ) : (
          <span className="text-[10px] text-[#6E7681]">
            cole um link ou digite um tema
          </span>
        )}
      </div>

      {/* Main Prompt Input */}
      <div className="p-4 space-y-3">
        <div className="flex items-center gap-3 bg-[#0A0C0E] border border-[#242B35] focus-within:border-[#34D399]/70 px-3.5 py-2.5 transition-colors">
          <span className="text-[#34D399] font-bold select-none shrink-0">&gt;</span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="O que você quer aprender hoje? (ou cole uma URL para Raio-X direto)"
            className="w-full bg-transparent text-sm text-[#E6EDF3] placeholder-[#525D6B] focus:outline-none"
            disabled={loading}
          />
          {!query && (
            <span
              aria-hidden="true"
              className="inline-block w-2 h-4 bg-[#34D399] animate-cursor shrink-0"
            />
          )}
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="shrink-0 px-4 py-1.5 text-xs font-bold tracking-wider uppercase border border-[#34D399] bg-[#34D399]/15 text-[#34D399] hover:bg-[#34D399] hover:text-[#0A0C0E] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {loading
              ? "VARRENDO..."
              : urlMode
                ? "INSPECIONAR"
                : "FILTRAR"}
          </button>
        </div>

        {/* Optional Focus ("O que não pode faltar?") */}
        <div className="flex items-center gap-2.5 bg-[#0C0F13] border border-[#1E252F] px-3 py-1.5 text-xs">
          <span className="text-[#6E7681] shrink-0">--foco</span>
          <input
            type="text"
            value={mustHave}
            onChange={(e) => setMustHave(e.target.value)}
            placeholder="O que não pode faltar? (opcional — ex: exemplos em código, exercícios, HNSW)"
            className="w-full bg-transparent text-xs text-[#C9D1D9] placeholder-[#4B5563] focus:outline-none"
            disabled={loading}
          />
        </div>

        {/* Filter Pills Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[11px]">
          {/* Formats */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[#6E7681] mr-1">FMT:</span>
            <button
              type="button"
              onClick={() => setSelectedFormats([])}
              className={`px-2 py-0.5 border cursor-pointer transition-colors ${
                selectedFormats.length === 0
                  ? "border-[#34D399] bg-[#34D399]/15 text-[#34D399]"
                  : "border-[#242B35] text-[#8B949E] hover:text-[#E6EDF3]"
              }`}
            >
              [ALL]
            </button>
            {FORMAT_OPTIONS.map((opt) => {
              const active = selectedFormats.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => toggleFormat(opt.id)}
                  title={opt.label}
                  className={`px-2 py-0.5 border cursor-pointer transition-colors ${
                    active
                      ? "border-[#34D399] bg-[#34D399]/15 text-[#34D399]"
                      : "border-[#242B35] text-[#8B949E] hover:text-[#E6EDF3]"
                  }`}
                >
                  [{opt.tag}]
                </button>
              );
            })}
          </div>

          {/* Language & Level */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1">
              <span className="text-[#6E7681] mr-1">LANG:</span>
              {LANG_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLanguage(opt.id)}
                  className={`px-2 py-0.5 border cursor-pointer transition-colors ${
                    language === opt.id
                      ? "border-[#38BDF8] bg-[#38BDF8]/15 text-[#38BDF8]"
                      : "border-[#242B35] text-[#8B949E] hover:text-[#E6EDF3]"
                  }`}
                >
                  [{opt.label}]
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              <span className="text-[#6E7681] mr-1">LVL:</span>
              {LEVEL_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLevel(opt.id)}
                  className={`px-2 py-0.5 border cursor-pointer transition-colors ${
                    level === opt.id
                      ? "border-[#F59E0B] bg-[#F59E0B]/15 text-[#F59E0B]"
                      : "border-[#242B35] text-[#8B949E] hover:text-[#E6EDF3]"
                  }`}
                >
                  [{opt.label}]
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Active Scan Sweep Bar */}
      {loading && (
        <div className="h-[2px] w-full bg-[#161B22] overflow-hidden relative">
          <div className="h-full w-1/3 bg-gradient-to-r from-transparent via-[#34D399] to-transparent animate-scan-sweep" />
        </div>
      )}
    </form>
  );
}
