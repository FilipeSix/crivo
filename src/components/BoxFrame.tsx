import type { ReactNode } from "react";
import { TypewriterText } from "./TypewriterText";

interface BoxFrameProps {
  title: string;
  right?: ReactNode;
  active?: boolean;
  raised?: boolean;
  typewriterTitle?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Modern luxury terminal panel:
 * Clean hairline container (12px radius, subtle top bevel highlight) with a quiet
 * monospace header strip replacing heavy retro ASCII `┌─ ─┐` borders.
 */
export function BoxFrame({
  title,
  right,
  active = false,
  raised = false,
  typewriterTitle = false,
  className = "",
  children,
}: BoxFrameProps) {
  const surfaceClass = raised ? "surface-panel" : "surface-panel";
  const borderAccent = active
    ? "border-[rgba(212,175,99,0.34)]"
    : "border-[var(--line)]";

  return (
    <section
      className={`relative rounded-[12px] overflow-hidden ${surfaceClass} ${borderAccent} transition-colors duration-200 ${className}`}
    >
      <header className="flex items-center justify-between gap-4 px-5 py-3 border-b border-[var(--line)] bg-[rgba(255,255,255,0.015)]">
        <span className="font-mono-tui text-[12px] font-medium text-[var(--dim)] tracking-[0.01em] shrink-0">
          {typewriterTitle ? (
            <TypewriterText
              text={title}
              surface="raised"
              durationMs={280}
            />
          ) : (
            title
          )}
        </span>
        {right && <div className="min-w-0 flex items-center">{right}</div>}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}
