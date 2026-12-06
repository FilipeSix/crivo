import { useEffect, useState } from "react";
import type { MaterialCard as MaterialCardModel, MaterialFormat } from "../types/crivo";
import { AsciiBar } from "./AsciiBar";

interface MaterialCardProps {
  card: MaterialCardModel;
  index: number;
  isSaved: boolean;
  isSelectedForCompare: boolean;
  compareDisabled: boolean;
  onToggleCompare: (card: MaterialCardModel) => void;
  onOpenDetail: (card: MaterialCardModel) => void;
  onSave: (card: MaterialCardModel) => void;
  onOpenExternal: (url: string) => void;
}

function formatTag(format: MaterialFormat): { tag: string; cls: string } {
  switch (format) {
    case "video":
      return { tag: "VID", cls: "border-[#FB7185]/40 text-[#FB7185] bg-[#FB7185]/10" };
    case "pdf":
      return { tag: "PDF", cls: "border-[#F59E0B]/40 text-[#F59E0B] bg-[#F59E0B]/10" };
    case "course":
      return { tag: "CRS", cls: "border-[#A78BFA]/40 text-[#A78BFA] bg-[#A78BFA]/10" };
    default:
      return { tag: "DOC", cls: "border-[#38BDF8]/40 text-[#38BDF8] bg-[#38BDF8]/10" };
  }
}

function useDecodedScore(target: number): string {
  const [display, setDisplay] = useState(String(target).padStart(2, "0"));

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setDisplay(String(target).padStart(2, "0"));
      return;
    }

    let step = 0;
    const totalSteps = 8;
    const id = window.setInterval(() => {
      step += 1;
      if (step >= totalSteps) {
        setDisplay(String(target).padStart(2, "0"));
        window.clearInterval(id);
      } else {
        const fake = Math.floor(10 + Math.random() * 89);
        setDisplay(String(fake));
      }
    }, 35);
    return () => window.clearInterval(id);
  }, [target]);

  return display;
}

export function MaterialCard({
  card,
  index,
  isSaved,
  isSelectedForCompare,
  compareDisabled,
  onToggleCompare,
  onOpenDetail,
  onSave,
  onOpenExternal,
}: MaterialCardProps) {
  const fmt = formatTag(card.format);
  const decodedScore = useDecodedScore(card.score);
  const scoreColor =
    card.score >= 75
      ? "text-[#34D399] border-[#34D399]/50 bg-[#34D399]/10"
      : card.score >= 55
        ? "text-[#F59E0B] border-[#F59E0B]/50 bg-[#F59E0B]/10"
        : "text-[#FB7185] border-[#FB7185]/50 bg-[#FB7185]/10";

  return (
    <article
      style={{ animationDelay: `${Math.min(index * 55, 330)}ms` }}
      className={`tui-panel animate-card-boot flex flex-col justify-between transition-colors hover:border-[#34D399]/55 ${
        isSelectedForCompare ? "tui-panel-active" : ""
      }`}
    >
      <div>
        {/* Card Header Bar */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[#1E252F] bg-[#0D1014] text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`px-1.5 py-0.5 border font-bold text-[10px] ${fmt.cls}`}>
              {fmt.tag}
            </span>
            <span className="px-1.5 py-0.5 border border-[#242B35] text-[#8B949E] text-[10px]">
              {card.language}
            </span>
            <span className="text-[#8B949E]">{card.estimatedLabel}</span>
            {card.isFree && (
              <span className="text-[#34D399]/80 text-[10px]">· GRATUITO</span>
            )}
          </div>

          <label className="inline-flex items-center gap-1.5 text-[10px] text-[#8B949E] cursor-pointer select-none">
            <input
              type="checkbox"
              aria-label={`Comparar ${card.title}`}
              checked={isSelectedForCompare}
              disabled={!isSelectedForCompare && compareDisabled}
              onChange={() => onToggleCompare(card)}
              className="accent-[#34D399] cursor-pointer"
            />
            <span>CMP</span>
          </label>
        </div>

        {/* Title & Decoded Score */}
        <div className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <button
                type="button"
                onClick={() => onOpenDetail(card)}
                className="text-left text-sm font-semibold text-[#E6EDF3] hover:text-[#34D399] transition-colors leading-snug cursor-pointer"
              >
                {card.title}
              </button>
              <div className="mt-1 text-[11px] text-[#6E7681] flex flex-wrap items-center gap-1.5">
                <span>{card.sourceLabel}</span>
                {card.authorOrChannel && <span>· {card.authorOrChannel}</span>}
                {card.publishedYear && <span>· {card.publishedYear}</span>}
              </div>
            </div>

            <div
              className={`shrink-0 px-2.5 py-1 border text-center leading-none ${scoreColor}`}
              title="Nota determinística do Crivo (0-100)"
            >
              <div className="text-lg font-bold tabular-nums">{decodedScore}</div>
              <div className="text-[9px] opacity-75">/100</div>
            </div>
          </div>

          {/* Compact ASCII Breakdown */}
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 py-2 px-2.5 bg-[#0A0C0E] border border-[#1B212A]">
            {card.breakdown.coverage !== null ? (
              <AsciiBar label="COB" value={card.breakdown.coverage} blocks={6} />
            ) : (
              <span className="text-[11px] text-[#38BDF8]">MODO LINK DIRETO</span>
            )}
            <AsciiBar label="DNS" value={card.breakdown.density} blocks={6} />
            <AsciiBar label="CNF" value={card.breakdown.trust} blocks={6} />
            <AsciiBar label="FIT" value={card.breakdown.studyFit} blocks={6} />
          </div>

          {/* Delivers */}
          {card.delivers.length > 0 && (
            <div className="space-y-1">
              {card.delivers.slice(0, 2).map((line, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2 text-xs text-[#C9D1D9] font-prose"
                >
                  <span className="text-[#34D399] font-mono-tui shrink-0">✔</span>
                  <span className="line-clamp-2">{line}</span>
                </div>
              ))}
            </div>
          )}

          {/* Warnings */}
          {card.warnings.length > 0 && (
            <div className="space-y-1">
              {card.warnings.slice(0, 2).map((warn, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2 text-[11px] text-[#F59E0B] font-prose"
                >
                  <span className="font-mono-tui shrink-0">⚠</span>
                  <span className="line-clamp-2">{warn}</span>
                </div>
              ))}
            </div>
          )}

          {/* Why Passed Pills */}
          {card.whyPassed.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {card.whyPassed.slice(0, 3).map((reason, i) => (
                <span
                  key={i}
                  className="text-[10px] px-2 py-0.5 bg-[#161B22] border border-[#242B35] text-[#8B949E]"
                >
                  + {reason}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-t border-[#1E252F] bg-[#0D1014] text-[11px]">
        <button
          type="button"
          onClick={() => onOpenDetail(card)}
          className="text-[#34D399] hover:underline cursor-pointer"
        >
          [Raio-X completo]
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => (isSaved ? onOpenDetail(card) : onSave(card))}
            title={isSaved ? "Abrir na Estante / alterar assunto" : "Salvar na Estante"}
            className={`px-2 py-1 border cursor-pointer transition-colors ${
              isSaved
                ? "border-[#34D399]/50 bg-[#34D399]/10 text-[#34D399]"
                : "border-[#242B35] text-[#C9D1D9] hover:border-[#34D399] hover:text-[#34D399]"
            }`}
          >
            {isSaved ? "✓ Estante" : "+ Estante"}
          </button>
          <button
            type="button"
            onClick={() => onOpenExternal(card.url)}
            className="px-2 py-1 border border-[#242B35] text-[#C9D1D9] hover:border-[#38BDF8] hover:text-[#38BDF8] cursor-pointer transition-colors"
          >
            Abrir ↗
          </button>
        </div>
      </div>
    </article>
  );
}
