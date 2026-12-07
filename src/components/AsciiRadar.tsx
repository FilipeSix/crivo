interface AsciiRadarMatrixProps {
  frame: number;
  activeWorkers: number;
  completedWorkers: number;
  totalWorkers: number;
}

const RADAR_FRAMES = [
  [
    "  ┌───│───┐  ",
    " ╱    │    ╲ ",
    "│  ·  +     │",
    " ╲      ∘  ╱ ",
    "  └───────┘  ",
  ],
  [
    "  ┌───────┐  ",
    " ╱      ╱  ╲ ",
    "│  ·  +╱    │",
    " ╲      *  ╱ ",
    "  └───────┘  ",
  ],
  [
    "  ┌───────┐  ",
    " ╱         ╲ ",
    "│     +──── │",
    " ╲  ∘      ╱ ",
    "  └───────┘  ",
  ],
  [
    "  ┌───────┐  ",
    " ╱  ∘      ╲ ",
    "│     +╲    │",
    " ╲      ╲  ╱ ",
    "  └───────┘  ",
  ],
  [
    "  ┌───────┐  ",
    " ╱    *    ╲ ",
    "│     +     │",
    " ╲    │    ╱ ",
    "  └───│───┘  ",
  ],
  [
    "  ┌───────┐  ",
    " ╱         ╲ ",
    "│    ╱+  ·  │",
    " ╲  ╱      ╱ ",
    "  └───────┘  ",
  ],
  [
    "  ┌───────┐  ",
    " ╱      *  ╲ ",
    "│ ────+     │",
    " ╲         ╱ ",
    "  └───────┘  ",
  ],
  [
    "  ┌───────┐  ",
    " ╱  ╲      ╲ ",
    "│    ╲+  ∘  │",
    " ╲         ╱ ",
    "  └───────┘  ",
  ],
];

const OSCILLOSCOPE_FRAMES = [
  "▁▂▄▆█▆▄▂▁▂▃▅▇▅▃▁",
  "▂▄▆█▆▄▂▁▂▃▅▇▅▃▁▂",
  "▄▆█▆▄▂▁▂▃▅▇▅▃▁▂▄",
  "▆█▆▄▂▁▂▃▅▇▅▃▁▂▄▆",
  "█▆▄▂▁▂▃▅▇▅▃▁▂▄▆█",
  "▆▄▂▁▂▃▅▇▅▃▁▂▄▆█▆",
  "▄▂▁▂▃▅▇▅▃▁▂▄▆█▆▄",
  "▂▁▂▃▅▇▅▃▁▂▄▆█▆▄▂",
];

export function AsciiRadarMatrix({
  frame,
  activeWorkers,
  completedWorkers,
  totalWorkers,
}: AsciiRadarMatrixProps) {
  const grid = RADAR_FRAMES[frame % RADAR_FRAMES.length];
  const wave = OSCILLOSCOPE_FRAMES[frame % OSCILLOSCOPE_FRAMES.length];

  return (
    <div className="flex items-center gap-4 px-4 py-3 bg-[var(--bg-card)] border border-[var(--line)] rounded-[10px]">
      <pre
        aria-hidden="true"
        className="font-mono-tui text-[11px] leading-[1.15] text-[var(--accent)] select-none shrink-0"
      >
        {grid.join("\n")}
      </pre>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[12px]">
          <span className="text-[var(--fg)] font-medium">Radar de fontes</span>
          <span className="font-mono-tui text-[var(--accent)] tabular-nums">
            {completedWorkers}/{Math.max(totalWorkers, 1)} concluídas
          </span>
        </div>
        <div
          aria-hidden="true"
          className="font-mono-tui text-xs text-[var(--accent-dim)] overflow-hidden whitespace-nowrap"
        >
          {wave}
        </div>
        <p className="text-[12px] text-[var(--dim)] truncate">
          {activeWorkers > 0
            ? `${activeWorkers} ${activeWorkers === 1 ? "worker ativo" : "workers ativos"} inspecionando conteúdo real`
            : "Consolidando evidências e ranqueando relevância"}
        </p>
      </div>
    </div>
  );
}

interface ScoreRingProps {
  score: number;
  size?: "sm" | "md";
}

/**
 * Replaced circular progress ring with plain mono numeric score (Etapa 1).
 */
export function ScoreRing({ score, size = "md" }: ScoreRingProps) {
  const tone =
    score >= 75
      ? "text-[var(--accent)] border-[rgba(212,175,99,0.28)]"
      : score >= 55
        ? "text-[var(--fg)] border-[var(--line)]"
        : "text-[var(--err)] border-[rgba(229,72,77,0.3)]";

  return (
    <div
      className={`font-mono-tui inline-flex items-baseline gap-0.5 px-3 py-1.5 rounded-[8px] border bg-[var(--bg-raised)] shrink-0 select-none tabular-nums ${tone}`}
      title={`Nota determinística do Crivo: ${score}/100`}
    >
      <span className={size === "sm" ? "text-[14px] font-medium" : "text-[18px] font-medium"}>
        {String(score).padStart(2, "0")}
      </span>
      <span className="text-[11px] text-[var(--muted)]">/100</span>
    </div>
  );
}
