import type { CSSProperties } from "react";

interface TypewriterTextProps {
  text: string;
  /** Surface background color matching the parent so the reveal mask blends seamlessly */
  surface?: "bg" | "raised";
  /** Maximum reveal duration in ms (capped at 400ms per spec) */
  durationMs?: number;
  className?: string;
}

/**
 * Pure-transform stepped typewriter reveal.
 * Uses only `transform: scaleX()` with `steps(N)` over a surface-matched mask
 * so characters appear cell-by-cell without reflow or DOM text mutation.
 */
export function TypewriterText({
  text,
  surface = "bg",
  durationMs = 340,
  className = "",
}: TypewriterTextProps) {
  const steps = Math.max(4, Math.min(text.length, 40));
  const clampedDuration = Math.min(400, Math.max(160, durationMs));
  const coverStyle = {
    "--type-steps": steps,
    "--type-duration": `${clampedDuration}ms`,
  } as CSSProperties;

  const surfaceClass =
    surface === "raised" ? "bg-[var(--bg-raised)]" : "bg-[var(--bg)]";

  return (
    <span className={`relative inline-block overflow-hidden align-bottom ${className}`}>
      <span>{text}</span>
      <span
        key={text}
        aria-hidden="true"
        style={coverStyle}
        className={`animate-type-cover pointer-events-none absolute inset-0 ${surfaceClass}`}
      />
    </span>
  );
}
