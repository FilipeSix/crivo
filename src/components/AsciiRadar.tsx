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
    <div className="flex items-center gap-4 px-4 py-3 bg-[var(--bg)] border border-[var(--line)]">
      <pre
        aria-hidden="true"
        className="text-[11px] leading-[1.15] text-[var(--accent)] select-none shrink-0"
      >
        {grid.join("\n")}
      </pre>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[12px]">
          <span className="text-[var(--fg)] font-bold">radar de fontes</span>
          <span className="text-[var(--accent)] tabular-nums">
            {completedWorkers}/{Math.max(totalWorkers, 1)} concluídas
          </span>
        </div>
        <div
          aria-hidden="true"
          className="text-xs text-[var(--accent-dim)] overflow-hidden whitespace-nowrap"
        >
          {wave}
        </div>
        <p className="text-[12px] text-[var(--dim)] truncate">
          {activeWorkers > 0
            ? `${activeWorkers} ${activeWorkers === 1 ? "worker ativo" : "workers ativos"} inspecionando conteúdo real...`
            : "consolidando evidências e ranqueando relevância..."}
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
      ? "text-[var(--ok)] border-[var(--accent-dim)]"
      : score >= 55
        ? "text-[var(--warn)] border-[var(--line)]"
        : "text-[var(--err)] border-[var(--line)]";

  return (
    <div
      className={`inline-flex items-baseline gap-0.5 px-2 py-1 border bg-[var(--bg)] shrink-0 select-none tabular-nums ${tone}`}
      title={`Nota determinística do Crivo: ${score}/100`}
    >
      <span className={size === "sm" ? "text-[13px] font-bold" : "text-[15px] font-bold"}>
        {String(score).padStart(2, "0")}
      </span>
      <span className="text-[11px] text-[var(--dim)]">/100</span>
    </div>
  );
}
