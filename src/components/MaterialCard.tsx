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

function formatLabel(format: MaterialFormat): string {
  switch (format) {
    case "video":
      return "video";
    case "pdf":
      return "pdf";
    case "course":
      return "curso";
    default:
      return "guia";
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
  return (
    <article
      style={{ animationDelay: `${Math.min(index * 28, 350)}ms` }}
      className={`surface-panel rounded-[12px] animate-card-boot p-5 flex flex-col justify-between gap-4 transition-colors hover:border-[var(--line-strong)] ${
        isSelectedForCompare ? "border-[var(--accent-dim)] bg-[var(--bg-raised)]" : ""
      }`}
    >
      <div className="space-y-2.5">
        {/* Top Metadata + Plain Mono Score */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--dim)]">
              <span className="text-[var(--fg)]">{formatLabel(card.format)}</span>
              <span>·</span>
              <span>{card.language}</span>
              <span>·</span>
              <span>{card.estimatedLabel}</span>
              {card.isFree && (
                <>
                  <span>·</span>
                  <span>gratuito</span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => onOpenDetail(card)}
              className="block text-left text-[15px] font-medium text-[var(--fg)] hover:text-[var(--accent)] transition-colors leading-snug cursor-pointer"
            >
              {card.title}
            </button>

            <div className="text-[12px] text-[var(--dim)] flex flex-wrap items-center gap-1.5">
              <span>{card.sourceLabel}</span>
              {card.authorOrChannel && <span>· {card.authorOrChannel}</span>}
              {card.publishedYear && <span>· {card.publishedYear}</span>}
            </div>
          </div>

          <ScoreRing score={card.score} />
        </div>

        {/* Highlights */}
        {(card.delivers.length > 0 || card.warnings.length > 0) && (
          <div className="space-y-1">
            {card.delivers.slice(0, 2).map((line, i) => (
              <div
                key={i}
                className="flex items-start gap-2 text-[12px] text-[var(--fg)] leading-relaxed"
              >
                <span className="text-[var(--dim)] shrink-0">-</span>
                <span className="line-clamp-2">{line}</span>
              </div>
            ))}
            {card.warnings.slice(0, 1).map((warn, i) => (
              <div
                key={i}
                className="flex items-start gap-2 text-[12px] text-[var(--warn)] leading-relaxed"
              >
                <span className="shrink-0">!</span>
                <span className="line-clamp-1">{warn}</span>
              </div>
            ))}
          </div>
        )}

        {/* Single-line ASCII Quality Strip */}
        <div className="flex items-center justify-between gap-3 px-3 py-2 bg-[var(--bg-deep)] border border-[var(--line)] rounded-[8px]">
          <AsciiBar value={card.score} blocks={10} />
          {card.whyPassed[0] && (
            <span className="text-[12px] text-[var(--dim)] truncate">
              {card.whyPassed[0]}
            </span>
          )}
        </div>
      </div>

      {/* Action Footer */}
      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[var(--line)] text-[12px]">
        <label className="inline-flex items-center gap-2 text-[var(--dim)] hover:text-[var(--fg)] cursor-pointer select-none">
          <input
            type="checkbox"
            aria-label={`Comparar ${card.title}`}
            checked={isSelectedForCompare}
            disabled={!isSelectedForCompare && compareDisabled}
            onChange={() => onToggleCompare(card)}
            className="accent-[var(--accent)] cursor-pointer"
          />
          <span>comparar</span>
        </label>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => (isSaved ? onOpenDetail(card) : onSave(card))}
            title={
              isSaved
                ? "Abrir na Estante / alterar coleção"
                : "Salvar na Estante"
            }
            className={`px-1.5 py-0.5 transition-colors cursor-pointer ${
              isSaved
                ? "text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--bg)]"
                : "text-[var(--dim)] hover:bg-[var(--accent)] hover:text-[var(--bg)]"
            }`}
          >
            {isSaved ? "[✓ Estante]" : "[+ Estante]"}
          </button>

          <button
            type="button"
            onClick={() => onOpenDetail(card)}
            className="px-1.5 py-0.5 text-[var(--fg)] hover:bg-[var(--accent)] hover:text-[var(--bg)] transition-colors cursor-pointer"
          >
            [raio-x]
          </button>

          <button
            type="button"
            onClick={() => onOpenExternal(card.url)}
            className="px-1.5 py-0.5 text-[var(--dim)] hover:bg-[var(--accent)] hover:text-[var(--bg)] transition-colors cursor-pointer"
          >
            [abrir ↗]
          </button>
        </div>
      </div>
    </article>
  );
}
