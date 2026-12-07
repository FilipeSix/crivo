import { useEffect, useState } from "react";

interface BootSplashProps {
  /** Called once the splash finishes exiting or is skipped */
  onDone?: () => void;
  /** Override test-mode auto-skip for unit tests */
  forceShow?: boolean;
}

const EXIT_START_MS = 1220;
const UNMOUNT_MS = 1660;

/**
 * Predatory Harpy Eyes Awakening Boot Splash (~1.6s):
 * - Opens in darkness with two fierce Harpy Eagle eyes whose eyelids slide apart smoothly
 * - Pupils contract to lock focus, firing a razor horizontal amber flare and dual
 *   expanding geometric shockwave rings that clear the darkness to reveal Crivo
 * - Instantly skippable via click or any keypress; disabled under prefers-reduced-motion.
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

  useEffect(() => {
    if (dismissed) {
      onDone?.();
      return;
    }

    const exitTimer = window.setTimeout(() => {
      setExiting(true);
    }, EXIT_START_MS);

    const doneTimer = window.setTimeout(() => {
      setDismissed(true);
      onDone?.();
    }, UNMOUNT_MS);

    function handleSkip() {
      setDismissed(true);
      onDone?.();
    }

    window.addEventListener("keydown", handleSkip, { once: true });

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
      window.removeEventListener("keydown", handleSkip);
    };
  }, [dismissed, onDone]);

  if (dismissed) return null;

  return (
    <div
      role="status"
      aria-label="Inicializando Crivo"
      data-testid="boot-splash"
      onClick={() => {
        setDismissed(true);
        onDone?.();
      }}
      className={`fixed inset-0 z-[100] bg-[#09090b] flex flex-col items-center justify-center overflow-hidden select-none cursor-pointer ${
        exiting ? "boot-exit pointer-events-none" : ""
      }`}
    >
      {/* Dual Expanding Geometric Shockwave Rings triggered when eyes lock focus */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
      >
        <div className="boot-shockwave-1 absolute w-[220px] h-[220px] border border-[var(--accent)]" />
        <div className="boot-shockwave-2 absolute w-[220px] h-[220px] border border-[var(--accent-dim)] rotate-45" />
        {/* Razor horizontal amber gaze flare streaking across both eyes */}
        <div className="boot-gaze-flare absolute w-[68vw] max-w-[780px] h-[1.5px] bg-[var(--accent)] -translate-y-[18px]" />
      </div>

      {/* Centered Harpy Eyes Awakening Stage */}
      <div className="relative z-10 flex flex-col items-center space-y-6">
        <svg
          viewBox="0 0 360 130"
          width="340"
          height="122"
          fill="none"
          aria-hidden="true"
          data-testid="boot-harpy-eyes"
          className="overflow-visible"
        >
          <defs>
            {/* Fierce angled raptor eye apertures (outer corner high, inner corner sharp down) */}
            <clipPath id="crivo-eye-left">
              <path d="M44 46 C72 34 114 44 146 74 C116 84 74 78 44 46 Z" />
            </clipPath>
            <clipPath id="crivo-eye-right">
              <path d="M316 46 C288 34 246 44 214 74 C244 84 286 78 316 46 Z" />
            </clipPath>
          </defs>

          {/* Subtle dark-shadow predatory brow, crest wisps & beak bridge emerging in darkness */}
          <g className="boot-face-shadow">
            {/* Swept Harpy crest suggestions above outer brows */}
            <path
              d="M68 28 L34 6 M94 24 L68 4 M292 28 L326 6 M266 24 L292 4"
              stroke="var(--muted)"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
            {/* Sharp raptor brow ridge & central beak chevron */}
            <path
              d="M36 42 L144 68 L180 98 L216 68 L324 42"
              stroke="var(--dim)"
              strokeWidth="1.25"
              strokeLinejoin="round"
            />
            <path
              d="M168 88 L180 112 L192 88"
              stroke="var(--line-strong)"
              strokeWidth="1.2"
            />
          </g>

          {/* LEFT EYE */}
          <g clipPath="url(#crivo-eye-left)">
            {/* Flat glowing amber iris */}
            <rect x="40" y="30" width="112" height="60" fill="var(--accent)" />
            {/* Inner subtle geometric iris ring */}
            <circle
              cx="102"
              cy="60"
              r="21"
              stroke="var(--accent-dim)"
              strokeWidth="1.5"
              fill="none"
            />
            {/* Piercing contracting pupil + specular glint */}
            <g className="boot-pupil">
              <circle cx="102" cy="60" r="11.5" fill="#09090b" />
              <circle cx="97" cy="55.5" r="2.4" fill="var(--fg)" />
            </g>
            {/* Upper & lower dark eyelids sliding apart to open the eye */}
            <rect
              x="36"
              y="18"
              width="120"
              height="42"
              fill="#09090b"
              className="boot-lid-top"
            />
            <rect
              x="36"
              y="60"
              width="120"
              height="42"
              fill="#09090b"
              className="boot-lid-bottom"
            />
          </g>
          {/* Crisp outline around left eye */}
          <path
            d="M44 46 C72 34 114 44 146 74 C116 84 74 78 44 46 Z"
            stroke="var(--fg)"
            strokeWidth="1.4"
            className="boot-face-shadow"
          />

          {/* RIGHT EYE */}
          <g clipPath="url(#crivo-eye-right)">
            {/* Flat glowing amber iris */}
            <rect x="208" y="30" width="112" height="60" fill="var(--accent)" />
            {/* Inner subtle geometric iris ring */}
            <circle
              cx="258"
              cy="60"
              r="21"
              stroke="var(--accent-dim)"
              strokeWidth="1.5"
              fill="none"
            />
            {/* Piercing contracting pupil + specular glint */}
            <g className="boot-pupil">
              <circle cx="258" cy="60" r="11.5" fill="#09090b" />
              <circle cx="253" cy="55.5" r="2.4" fill="var(--fg)" />
            </g>
            {/* Upper & lower dark eyelids sliding apart to open the eye */}
            <rect
              x="204"
              y="18"
              width="120"
              height="42"
              fill="#09090b"
              className="boot-lid-top"
            />
            <rect
              x="204"
              y="60"
              width="120"
              height="42"
              fill="#09090b"
              className="boot-lid-bottom"
            />
          </g>
          {/* Crisp outline around right eye */}
          <path
            d="M316 46 C288 34 246 44 214 74 C244 84 286 78 316 46 Z"
            stroke="var(--fg)"
            strokeWidth="1.4"
            className="boot-face-shadow"
          />
        </svg>

        {/* Minimal wordmark appearing as the gaze locks */}
        <div className="boot-title-reveal text-center space-y-1.5">
          <div className="font-mono text-[18px] font-medium text-[var(--fg)] tracking-[0.26em]">
            crivo
          </div>
          <div className="text-[11px] text-[var(--muted)]">
            Clique ou pressione qualquer tecla para pular
          </div>
        </div>
      </div>
    </div>
  );
}
