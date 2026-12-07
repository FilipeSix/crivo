const LINE_NUMBERS = Array.from({ length: 34 }, (_, i) =>
  String(i + 1).padStart(2, "0")
);

/**
 * Subtle editor-style line numbers along the left edge of the main area,
 * visible only in the idle empty Radar state (opacity 0.12, decorative only).
 */
export function EditorGutter() {
  return (
    <div
      aria-hidden="true"
      data-testid="editor-gutter"
      className="pointer-events-none select-none hidden md:flex flex-col fixed top-5 bottom-5 left-[216px] z-[1] text-[12px] leading-[1.9] text-[var(--decor)] opacity-[0.12] tabular-nums overflow-hidden"
    >
      {LINE_NUMBERS.map((num) => (
        <span key={num}>{num}</span>
      ))}
    </div>
  );
}
