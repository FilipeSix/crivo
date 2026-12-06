interface AsciiBarProps {
  value: number;
  max?: number;
  blocks?: number;
  showPercent?: boolean;
  label?: string;
  tone?: "auto" | "emerald" | "amber" | "cyan";
}

export function AsciiBar({
  value,
  max = 100,
  blocks = 10,
  showPercent = true,
  label,
  tone = "auto",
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
          ? "text-[var(--ok)]"
          : pct >= 55
            ? "text-[var(--warn)]"
            : "text-[var(--err)]";

  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] tabular-nums">
      {label && <span className="text-[var(--dim)]">{label}</span>}
      <span className="inline-flex items-center">
        <span className={colorClass}>{"█".repeat(filled)}</span>
        <span className="text-[var(--line)]">{"░".repeat(empty)}</span>
      </span>
      {showPercent && (
        <span className={`${colorClass} min-w-[3.2ch] text-right`}>
          {pct}%
        </span>
      )}
    </span>
  );
}
