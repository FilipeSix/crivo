import type { MaterialCard as MaterialCardModel, MaterialFormat } from "../types/crivo";
import { AsciiBar } from "./AsciiBar";
import { ScoreRing } from "./AsciiRadar";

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

function formatMeta(format: MaterialFormat): { label: string; cls: string } {
  switch (format) {
    case "video":
      return {
        label: "VÍDEO",
        cls: "bg-[#FB7185]/10 text-[#FB7185] border-[#FB7185]/25",
      };
    case "pdf":
      return {
        label: "PDF",
        cls: "bg-[#F59E0B]/10 text-[#F59E0B] border-[#F59E0B]/25",
      };
    case "course":
      return {
        label: "CURSO",
        cls: "bg-[#A78BFA]/10 text-[#A78BFA] border-[#A78BFA]/25",
      };
    default:
      return {
        label: "GUIA",
        cls: "bg-[#38BDF8]/10 text-[#38BDF8] border-[#38BDF8]/25",
      };
  }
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
  const fmt = formatMeta(card.format);

  return (
    <article
      style={{ animationDelay: `${Math.min(index * 45, 280)}ms` }}
      className={`tui-panel animate-card-boot p-5 flex flex-col justify-between gap-4 transition-all hover:border-white/[0.16] ${
        isSelectedForCompare ? "tui-panel-active" : ""
      }`}
    >
      <div className="space-y-3.5">
        {/* Top Metadata + Score Ring */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span
                className={`px-2 py-0.5 rounded-md border font-mono-tui font-medium text-[10px] tracking-wide ${fmt.cls}`}
              >
                {fmt.label}
              </span>
              <span className="font-mono-tui text-[#9BA3B0]">
                {card.language}
              </span>
              <span className="text-[#5C6573]">·</span>
              <span className="text-[#9BA3B0] font-prose">
                {card.estimatedLabel}
              </span>
              {card.isFree && (
                <>
                  <span className="text-[#5C6573]">·</span>
                  <span className="text-[#34D399]/90 font-prose">Gratuito</span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => onOpenDetail(card)}
              className="block text-left text-[15px] font-semibold text-[#EEF2F6] hover:text-[#34D399] transition-colors leading-snug cursor-pointer font-prose"
            >
              {card.title}
            </button>

            <div className="text-xs text-[#5C6573] font-prose flex flex-wrap items-center gap-1.5">
              <span className="text-[#9BA3B0]">{card.sourceLabel}</span>
              {card.authorOrChannel && <span>· {card.authorOrChannel}</span>}
              {card.publishedYear && <span>· {card.publishedYear}</span>}
            </div>
          </div>

          <ScoreRing score={card.score} />
        </div>

        {/* Highlights (1-2 delivers + max 1 warning) */}
        {(card.delivers.length > 0 || card.warnings.length > 0) && (
          <div className="space-y-1.5">
            {card.delivers.slice(0, 2).map((line, i) => (
              <div
                key={i}
                className="flex items-start gap-2 text-[13px] text-[#C8D0DC] font-prose leading-relaxed"
              >
                <span className="text-[#34D399] font-mono-tui text-xs mt-0.5 shrink-0">
                  ✔
                </span>
                <span className="line-clamp-2">{line}</span>
              </div>
            ))}
            {card.warnings.slice(0, 1).map((warn, i) => (
              <div
                key={i}
                className="flex items-start gap-2 text-xs text-[#F59E0B]/90 font-prose leading-relaxed"
              >
                <span className="font-mono-tui mt-0.5 shrink-0">⚠</span>
                <span className="line-clamp-1">{warn}</span>
              </div>
            ))}
          </div>
        )}

        {/* Single-line ASCII Quality Strip */}
        <div className="flex items-center justify-between gap-3 px-3 py-1.5 rounded-lg bg-white/[0.025] border border-white/[0.05]">
          <AsciiBar label="CRIVO" value={card.score} blocks={10} />
          {card.whyPassed[0] && (
            <span className="text-[11px] text-[#5C6573] font-prose truncate">
              {card.whyPassed[0]}
            </span>
          )}
        </div>
      </div>

      {/* Clean Action Footer */}
      <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/[0.06] text-xs">
        <label className="inline-flex items-center gap-2 text-[11px] text-[#9BA3B0] hover:text-[#EEF2F6] cursor-pointer select-none">
          <input
            type="checkbox"
            aria-label={`Comparar ${card.title}`}
            checked={isSelectedForCompare}
            disabled={!isSelectedForCompare && compareDisabled}
            onChange={() => onToggleCompare(card)}
            className="accent-[#34D399] rounded cursor-pointer"
          />
          <span className="font-prose">Comparar</span>
        </label>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => (isSaved ? onOpenDetail(card) : onSave(card))}
            title={
              isSaved
                ? "Abrir na Estante / alterar coleção"
                : "Salvar na Estante"
            }
            className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer border ${
              isSaved
                ? "border-[#34D399]/35 bg-[#34D399]/10 text-[#34D399]"
                : "border-white/[0.08] bg-white/[0.02] text-[#9BA3B0] hover:text-[#EEF2F6] hover:border-white/[0.16]"
            }`}
          >
            {isSaved ? "✓ Estante" : "+ Estante"}
          </button>

          <button
            type="button"
            onClick={() => onOpenDetail(card)}
            className="px-2.5 py-1 rounded-md text-[11px] font-medium border border-white/[0.08] bg-white/[0.02] text-[#EEF2F6] hover:border-[#34D399]/40 hover:text-[#34D399] transition-colors cursor-pointer"
          >
            Raio-X
          </button>

          <button
            type="button"
            onClick={() => onOpenExternal(card.url)}
            className="px-2.5 py-1 rounded-md text-[11px] font-medium border border-white/[0.08] bg-white/[0.02] text-[#9BA3B0] hover:border-[#38BDF8]/40 hover:text-[#38BDF8] transition-colors cursor-pointer"
          >
            Abrir ↗
          </button>
        </div>
      </div>
    </article>
  );
}
