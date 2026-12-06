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
            : pct >= 50
              ? "text-[#F59E0B]"
              : "text-[#FB7185]";

  return (
    <span className="inline-flex items-center gap-1.5 font-mono-tui text-xs tabular-nums">
      {label && <span className="text-[#8B949E]">{label}</span>}
      <span className="text-[#4B5563]">[</span>
      <span className={`${colorClass} tracking-tighter`}>{"█".repeat(filled)}</span>
      <span className="text-[#262E3A] tracking-tighter">{"░".repeat(empty)}</span>
      <span className="text-[#4B5563]">]</span>
      {showPercent && <span className={`${colorClass} font-semibold min-w-[3ch]`}>{pct}%</span>}
    </span>
  );
}
