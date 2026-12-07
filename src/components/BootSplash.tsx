import { useEffect, useState, type CSSProperties } from "react";
import { TypewriterText } from "./TypewriterText";

interface BootSplashProps {
  /** Called once the splash finishes exiting or is skipped */
  onDone?: () => void;
  /** Override test-mode auto-skip for unit tests */
  forceShow?: boolean;
}

const BOOT_STEPS = [
  { atMs: 220, pct: 34, label: "sqlite local montado" },
  { atMs: 520, pct: 72, label: "6 fontes prontas (yt · web · gh · hn · lib · arxiv)" },
  { atMs: 820, pct: 100, label: "motor rust pronto" },
];

const EXIT_START_MS = 1180;
const UNMOUNT_MS = 1540;
const BAR_BLOCKS = 14;

/**
 * Short (~1.5s) desktop boot splash:
 * - Architectural Harpy Eagle monogram draws in stroke-by-stroke and ignites amber eye
 * - Typewriter `crivo` wordmark + ASCII boot progress bar + 3 crisp TUI readiness lines
 * - Sweeping amber scanline transition revealing the app underneath
 * - Instantly skippable via click or any key; skipped automatically under prefers-reduced-motion.
 */
export function BootSplash({ onDone, forceShow = false }: BootSplashProps) {
  const shouldSkipInitially = () => {
    if (forceShow) return false;
    const mode = (import.meta as unknown as { env?: { MODE?: string } }).env
      ?.MODE;
    if (mode === "test") return true;
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return true;
    }
    return false;
  };

  const [dismissed, setDismissed] = useState(shouldSkipInitially);
  const [exiting, setExiting] = useState(false);
  const [visibleSteps, setVisibleSteps] = useState(0);
  const [percent, setPercent] = useState(0);

  useEffect(() => {
    if (dismissed) {
      onDone?.();
      return;
    }

    const timers: number[] = [];

    BOOT_STEPS.forEach((step, idx) => {
      timers.push(
        window.setTimeout(() => {
          setVisibleSteps(idx + 1);
          setPercent(step.pct);
        }, step.atMs)
      );
    });

    timers.push(
      window.setTimeout(() => {
        setExiting(true);
      }, EXIT_START_MS)
    );

    timers.push(
      window.setTimeout(() => {
        setDismissed(true);
        onDone?.();
      }, UNMOUNT_MS)
    );

    function handleSkip() {
      setDismissed(true);
      onDone?.();
    }

    window.addEventListener("keydown", handleSkip, { once: true });

    return () => {
      for (const id of timers) window.clearTimeout(id);
      window.removeEventListener("keydown", handleSkip);
    };
  }, [dismissed, onDone]);

  if (dismissed) return null;

  const filledBlocks = Math.round((percent / 100) * BAR_BLOCKS);
  const emptyBlocks = Math.max(0, BAR_BLOCKS - filledBlocks);

  return (
    <div
      role="status"
      aria-label="Inicializando Crivo"
      data-testid="boot-splash"
      onClick={() => {
        setDismissed(true);
        onDone?.();
      }}
      className={`fixed inset-0 z-[100] bg-[var(--bg)] flex flex-col items-center justify-center select-none cursor-pointer ${
        exiting ? "boot-exit pointer-events-none" : ""
      }`}
    >
      {/* Sweeping amber scanline on exit */}
      {exiting && (
        <div
          aria-hidden="true"
          className="boot-scan-sweep pointer-events-none fixed inset-x-0 top-0 h-[2px] bg-[var(--accent)]"
        />
      )}

      <div className="w-full max-w-[440px] px-6 space-y-5">
        {/* Top Row: Animated Stroke-Draw Harpy Monogram + Wordmark */}
        <div className="flex items-center gap-4">
          <svg
            viewBox="0 0 40 40"
            width="64"
            height="64"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            {/* Outer architectural frame drawing in */}
            <rect
              x="0.75"
              y="0.75"
              width="38.5"
              height="38.5"
              fill="var(--bg-raised)"
              stroke="var(--line)"
              strokeWidth="1.2"
              style={
                {
                  "--dash-len": 160,
                  "--draw-ms": "360ms",
                  "--draw-delay": "0ms",
                } as CSSProperties
              }
              className="boot-stroke"
            />
            {/* Corner ticks */}
            <path
              d="M0.75 6 V0.75 H6 M34 0.75 H39.25 V6 M39.25 34 V39.25 H34 M6 39.25 H0.75 V34"
              stroke="var(--accent)"
              strokeWidth="1.4"
              style={
                {
                  "--dash-len": 60,
                  "--draw-ms": "280ms",
                  "--draw-delay": "120ms",
                } as CSSProperties
              }
              className="boot-stroke"
            />
            {/* Swept-back Harpy crest blades */}
            <path
              d="M16 14 L8 9 L14 16 L7 15 L14 19"
              stroke="var(--dim)"
              strokeWidth="1.4"
              strokeLinecap="square"
              strokeLinejoin="miter"
              style={
                {
                  "--dash-len": 56,
                  "--draw-ms": "320ms",
                  "--draw-delay": "100ms",
                } as CSSProperties
              }
              className="boot-stroke"
            />
            {/* Fierce geometric Harpy silhouette */}
            <path
              d="M14 18 L18 12.5 L26 13.5 L33.5 17.5 L31.5 22 L28.5 19.8 L25.5 20.5 L27 28.5 L12.5 28.5 Z"
              fill="var(--bg)"
              stroke="var(--fg)"
              strokeWidth="1.5"
              strokeLinejoin="miter"
              style={
                {
                  "--dash-len": 110,
                  "--draw-ms": "400ms",
                  "--draw-delay": "60ms",
                } as CSSProperties
              }
              className="boot-stroke"
            />
            {/* Brow ridge & beak highlight */}
            <path
              d="M20.5 16 L26 17.4 M27.5 17.5 L32 18.6 L31.2 20.8"
              stroke="var(--accent)"
              strokeWidth="1.3"
              strokeLinecap="square"
              style={
                {
                  "--dash-len": 30,
                  "--draw-ms": "240ms",
                  "--draw-delay": "280ms",
                } as CSSProperties
              }
              className="boot-stroke"
            />
            {/* Amber eye ignition */}
            <polygon
              points="21.5,17.2 25.2,17.8 22.8,19.4"
              fill="var(--accent)"
              className="boot-eye-ignite"
            />
            {/* Collar chevron */}
            <path
              d="M14.5 24.5 L20.5 26.5 L26.2 24.2"
              stroke="var(--accent-dim)"
              strokeWidth="1.5"
              style={
                {
                  "--dash-len": 28,
                  "--draw-ms": "220ms",
                  "--draw-delay": "260ms",
                } as CSSProperties
              }
              className="boot-stroke"
            />
          </svg>

          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex items-baseline gap-2.5">
              <TypewriterText
                text="crivo"
                surface="bg"
                durationMs={280}
                className="text-[22px] font-bold text-[var(--fg)] leading-none tracking-tight"
              />
              <span className="text-[12px] text-[var(--dim)] tabular-nums">
                v0.1 · local
              </span>
            </div>

            {/* ASCII Boot Progress Bar */}
            <div className="flex items-center gap-2 text-[13px] tabular-nums">
              <span className="inline-flex items-center">
                <span className="text-[var(--accent)]">
                  {"█".repeat(filledBlocks)}
                </span>
                <span className="text-[var(--line)]">
                  {"░".repeat(emptyBlocks)}
                </span>
              </span>
              <span className="text-[var(--dim)] min-w-[4ch] text-right">
                {String(percent).padStart(2, "0")}%
              </span>
            </div>
          </div>
        </div>

        {/* Crisp TUI Boot Checklist */}
        <div className="border-t border-[var(--line)] pt-3 min-h-[76px] space-y-1.5 text-[12px]">
          {BOOT_STEPS.slice(0, visibleSteps).map((step) => (
            <div
              key={step.label}
              className="boot-line-in flex items-center gap-2"
            >
              <span className="text-[var(--accent)] font-bold shrink-0">
                [ok]
              </span>
              <span className="text-[var(--dim)] truncate">{step.label}</span>
            </div>
          ))}
        </div>

        <div className="text-[11px] text-[var(--decor)] text-center pt-1">
          clique ou pressione qualquer tecla para pular
        </div>
      </div>
    </div>
  );
}
