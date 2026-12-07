import type { CSSProperties } from "react";

interface AsciiBarProps {
  value: number;
  max?: number;
  blocks?: number;
  showPercent?: boolean;
  label?: string;
  tone?: "auto" | "emerald" | "amber" | "cyan";
  animate?: boolean;
  delayMs?: number;
}

export function AsciiBar({
  value,
  max = 100,
  blocks = 10,
  showPercent = true,
  label,
  tone = "auto",
  animate = true,
  delayMs = 0,
}: AsciiBarProps) {
  const ratio = max <= 0 ? 0 : Math.max(0, Math.min(1, value / max));
  const filled = Math.round(ratio * blocks);
  const empty = Math.max(0, blocks - filled);
  const pct = Math.round(ratio * 100);

  const colorClass =
    tone === "amber"
      ? "text-[var(--warn)]"
      : tone === "emerald" || tone === "cyan"
        ? "text-[var(--accent)]"
        : pct >= 75
          ? "text-[var(--accent)]"
          : pct >= 55
            ? "text-[var(--dim)]"
            : "text-[var(--err)]";

  const barStyle = animate
    ? ({ "--bar-delay": `${delayMs}ms` } as CSSProperties)
    : undefined;

  return (
    <span className="font-mono-tui inline-flex items-center gap-2 text-[12px] tabular-nums">
      {label && <span className="text-[var(--muted)]">{label}</span>}
      <span className="inline-flex items-center tracking-[-0.04em]">
        {filled > 0 && (
          <span
            style={barStyle}
            className={`${colorClass} ${animate ? "animate-bar-fill" : ""}`}
          >
            {"█".repeat(filled)}
          </span>
        )}
        {empty > 0 && (
          <span className="text-[rgba(242,239,233,0.12)]">
            {"░".repeat(empty)}
          </span>
        )}
      </span>
      {showPercent && (
        <span className={`${colorClass} min-w-[3.4ch] text-right`}>
          {pct}%
        </span>
      )}
    </span>
  );
}
