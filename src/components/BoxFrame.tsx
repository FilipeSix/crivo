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
 * Terminal box-drawing panel with title embedded in the top border:
 * ┌─ title ────────────────────── right ─┐
 * │ content                              │
 * └──────────────────────────────────────┘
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
  const borderColor = active ? "border-[var(--accent)]" : "border-[var(--line)]";
  const glyphColor = active ? "text-[var(--accent)]" : "text-[var(--line)]";
  const bgClass = raised ? "bg-[var(--bg-raised)]" : "bg-[var(--bg)]";

  return (
    <div className={`relative ${bgClass} ${className}`}>
      {/* Top box-drawing border with embedded title */}
      <div className="flex items-center text-[12px] leading-none select-none">
        <span aria-hidden="true" className={`${glyphColor} shrink-0`}>
          ┌─
        </span>
        <span className="px-1.5 text-[var(--fg)] font-bold shrink-0">
          {typewriterTitle ? (
            <TypewriterText
              text={title}
              surface={raised ? "raised" : "bg"}
              durationMs={320}
            />
          ) : (
            title
          )}
        </span>
        <span
          aria-hidden="true"
          className={`flex-1 border-t ${borderColor} mx-0.5`}
        />
        {right && (
          <>
            <span className="px-1.5 shrink-0">{right}</span>
            <span aria-hidden="true" className={`${glyphColor} shrink-0`}>
              ─
            </span>
          </>
        )}
        <span aria-hidden="true" className={`${glyphColor} shrink-0`}>
          ┐
        </span>
      </div>

      {/* Side walls & body */}
      <div className={`border-x ${borderColor} px-3.5 py-2.5`}>{children}</div>

      {/* Bottom box-drawing border */}
      <div
        aria-hidden="true"
        className="flex items-center text-[12px] leading-none select-none"
      >
        <span className={`${glyphColor} shrink-0`}>└</span>
        <span className={`flex-1 border-b ${borderColor}`} />
        <span className={`${glyphColor} shrink-0`}>┘</span>
      </div>
    </div>
  );
}
