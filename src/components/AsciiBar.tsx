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
    tone === "emerald"
      ? "text-[#34D399]"
      : tone === "amber"
        ? "text-[#F59E0B]"
        : tone === "cyan"
          ? "text-[#38BDF8]"
          : pct >= 75
            ? "text-[#34D399]"
            : pct >= 55
              ? "text-[#F59E0B]"
              : "text-[#FB7185]";

  return (
    <span className="inline-flex items-center gap-1.5 font-mono-tui text-[11px] tabular-nums">
      {label && <span className="text-[#9BA3B0]">{label}</span>}
      <span className="text-[#5C6573]/70 select-none">[</span>
      <span className={`${colorClass} tracking-[-0.08em]`}>
        {"█".repeat(filled)}
      </span>
      <span className="text-white/10 tracking-[-0.08em]">
        {"░".repeat(empty)}
      </span>
      <span className="text-[#5C6573]/70 select-none">]</span>
      {showPercent && (
        <span className={`${colorClass} font-medium min-w-[3.2ch] text-right`}>
          {pct}%
        </span>
      )}
    </span>
  );
}
