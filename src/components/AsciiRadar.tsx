import { useEffect, useState } from "react";

const RADAR_FRAMES = [
  [
    "  ╭───│───╮  ",
    " ╱    │    ╲ ",
    "│  ·  ◈     │",
    " ╲      ∘  ╱ ",
    "  ╰───────╯  ",
  ],
  [
    "  ╭───────╮  ",
    " ╱      ╱  ╲ ",
    "│  ·  ◈╱    │",
    " ╲      ✦  ╱ ",
    "  ╰───────╯  ",
  ],
  [
    "  ╭───────╮  ",
    " ╱         ╲ ",
    "│     ◈──── │",
    " ╲  ∘      ╱ ",
    "  ╰───────╯  ",
  ],
  [
    "  ╭───────╮  ",
    " ╱  ∘      ╲ ",
    "│     ◈╲    │",
    " ╲      ╲  ╱ ",
    "  ╰───────╯  ",
  ],
  [
    "  ╭───────╮  ",
    " ╱    ✦    ╲ ",
    "│     ◈     │",
    " ╲    │    ╱ ",
    "  ╰───│───╯  ",
  ],
  [
    "  ╭───────╮  ",
    " ╱         ╲ ",
    "│    ╱◈  ·  │",
    " ╲  ╱      ╱ ",
    "  ╰───────╯  ",
  ],
  [
    "  ╭───────╮  ",
    " ╱      ✦  ╲ ",
    "│ ────◈     │",
    " ╲         ╱ ",
    "  ╰───────╯  ",
  ],
  [
    "  ╭───────╮  ",
    " ╱  ╲      ╲ ",
    "│    ╲◈  ∘  │",
    " ╲         ╱ ",
    "  ╰───────╯  ",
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

interface AsciiRadarMatrixProps {
  frame: number;
  activeWorkers: number;
  completedWorkers: number;
  totalWorkers: number;
}

export function AsciiRadarMatrix({
  frame,
  activeWorkers,
  completedWorkers,
  totalWorkers,
}: AsciiRadarMatrixProps) {
  const grid = RADAR_FRAMES[frame % RADAR_FRAMES.length];
  const wave = OSCILLOSCOPE_FRAMES[frame % OSCILLOSCOPE_FRAMES.length];

  return (
    <div className="flex items-center gap-4 px-4 py-3 rounded-lg bg-[#080B0F] border border-white/[0.06]">
      <pre
        aria-hidden="true"
        className="font-mono-tui text-[11px] leading-[1.15] text-[#34D399] select-none shrink-0"
      >
        {grid.join("\n")}
      </pre>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center justify-between gap-2 font-mono-tui text-[11px]">
          <span className="text-[#EEF2F6] font-medium tracking-wide">
            RADAR DE FONTES
          </span>
          <span className="text-[#34D399] tabular-nums">
            {completedWorkers}/{Math.max(totalWorkers, 1)} concluídas
          </span>
        </div>
        <div
          aria-hidden="true"
          className="font-mono-tui text-xs tracking-[0.14em] text-[#34D399]/75 overflow-hidden whitespace-nowrap"
        >
          {wave}
        </div>
        <p className="text-[11px] text-[#9BA3B0] font-prose truncate">
          {activeWorkers > 0
            ? `${activeWorkers} ${activeWorkers === 1 ? "worker ativo" : "workers ativos"} inspecionando conteúdo real...`
            : "Consolidando evidências e ranqueando relevância..."}
        </p>
      </div>
    </div>
  );
}

function useDecodedScore(target: number): number {
  const [display, setDisplay] = useState(target);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setDisplay(target);
      return;
    }

    let step = 0;
    const totalSteps = 7;
    const id = window.setInterval(() => {
      step += 1;
      if (step >= totalSteps) {
        setDisplay(target);
        window.clearInterval(id);
      } else {
        setDisplay(Math.floor(15 + Math.random() * 82));
      }
    }, 32);
    return () => window.clearInterval(id);
  }, [target]);

  return display;
}

interface ScoreRingProps {
  score: number;
  size?: "sm" | "md";
}

export function ScoreRing({ score, size = "md" }: ScoreRingProps) {
  const decoded = useDecodedScore(score);
  const clamped = Math.max(0, Math.min(100, score));

  const radius = size === "sm" ? 16 : 20;
  const box = size === "sm" ? 40 : 48;
  const strokeWidth = 2.5;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  const tone =
    score >= 75
      ? { stroke: "#34D399", text: "text-[#34D399]" }
      : score >= 55
        ? { stroke: "#F59E0B", text: "text-[#F59E0B]" }
        : { stroke: "#FB7185", text: "text-[#FB7185]" };

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0 select-none"
      style={{ width: box, height: box }}
      title={`Nota determinística do Crivo: ${score}/100`}
    >
      <svg
        width={box}
        height={box}
        viewBox={`0 0 ${box} ${box}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={box / 2}
          cy={box / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={box / 2}
          cy={box / 2}
          r={radius}
          fill="none"
          stroke={tone.stroke}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: "stroke-dashoffset 450ms ease-out" }}
        />
      </svg>
      <span
        className={`absolute font-mono-tui font-bold tabular-nums leading-none ${
          size === "sm" ? "text-xs" : "text-sm"
        } ${tone.text}`}
      >
        {String(decoded).padStart(2, "0")}
      </span>
    </div>
  );
}
