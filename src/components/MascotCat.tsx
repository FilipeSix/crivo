import { useEffect, useRef, useState } from "react";

const SCENES: string[][] = [
  // Piscar
  [
    " /\\_/\\ \n( o.o )\n > ^ < ",
    " /\\_/\\ \n( -.- )\n > ^ < ",
    " /\\_/\\ \n( o.o )\n > ^ < ",
  ],
  // Cochilar com z Z
  [
    " /\\_/\\   \n( -.- ) z\n > ^ <  Z",
    " /\\_/\\    \n( -.- )  z\n > ^ < Z z",
    " /\\_/\\   \n( -.- ) z\n > ^ <  Z",
  ],
  // Observar inseto *
  [
    " /\\_/\\    \n( o.o )  *\n > ^ <    ",
    " /\\_/\\    \n( o.o ) * \n > ^ <    ",
    " /\\_/\\    \n( O.O )*  \n > ^ <    ",
  ],
  // Espreguiçar
  [
    " /\\_/\\ \n( o.o )\n > ^ < ",
    " /\\_/\\ \n( ^.^ )\n /   \\ ",
    " /\\_/\\ \n( -.- )\n > ^ < ",
  ],
  // Balançar a cauda
  [
    " /\\_/\\  ~\n( o.o )  \n > ^ <   ",
    " /\\_/\\ ~ \n( o.o )  \n > ^ <   ",
    " /\\_/\\  ~\n( o.o )  \n > ^ <   ",
  ],
  // Espiar curioso
  [
    " /\\_/\\ \n( o.o )\n > ^ < ",
    " /\\_/\\ \n( o.O )\n > ^ < ",
    " /\\_/\\ \n( O.o )\n > ^ < ",
    " /\\_/\\ \n( o.o )\n > ^ < ",
  ],
];

const CYCLE_MS = 8000;
const FRAME_MS = 450;
const HOLD_MS = 650;
const TYPING_PAUSE_MS = 1000;

/**
 * ASCII cat mascot peeking from behind the top-right edge of the SearchBar.
 * Appears every 8s, plays a varied short scene, pauses while the user types,
 * never captures clicks, and disables animation under prefers-reduced-motion.
 */
export function MascotCat() {
  const [frameText, setFrameText] = useState(SCENES[0][0]);
  const [visible, setVisible] = useState(false);

  const lastSceneRef = useRef(-1);
  const lastKeyRef = useRef(0);
  const playingRef = useRef(false);
  const timeoutsRef = useRef<number[]>([]);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduced) return;

    function handleKeyDown() {
      lastKeyRef.current = Date.now();
    }

    function clearPendingTimers() {
      for (const id of timeoutsRef.current) {
        window.clearTimeout(id);
      }
      timeoutsRef.current = [];
    }

    function schedule(fn: () => void, ms: number) {
      const id = window.setTimeout(fn, ms);
      timeoutsRef.current.push(id);
    }

    function playScene() {
      if (playingRef.current) return;
      if (Date.now() - lastKeyRef.current <= TYPING_PAUSE_MS) return;

      let nextIdx = Math.floor(Math.random() * SCENES.length);
      if (nextIdx === lastSceneRef.current) {
        nextIdx = (nextIdx + 1) % SCENES.length;
      }
      lastSceneRef.current = nextIdx;
      const frames = SCENES[nextIdx];

      playingRef.current = true;
      setFrameText(frames[0]);
      setVisible(true);

      frames.forEach((f, idx) => {
        if (idx === 0) return;
        schedule(() => setFrameText(f), idx * FRAME_MS);
      });

      const hideAt = frames.length * FRAME_MS + HOLD_MS;
      schedule(() => {
        setVisible(false);
        playingRef.current = false;
      }, hideAt);
    }

    window.addEventListener("keydown", handleKeyDown);
    const intervalId = window.setInterval(playScene, CYCLE_MS);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.clearInterval(intervalId);
      clearPendingTimers();
      playingRef.current = false;
    };
  }, []);

  return (
    <pre
      data-testid="mascot-cat"
      aria-hidden="true"
      className={`mascot-cat ${visible ? "mascot-on" : ""} pointer-events-none select-none absolute z-[1] right-6 -top-[42px] m-0 text-[12px] leading-[1.08] text-[var(--dim)] whitespace-pre`}
    >
      {frameText}
    </pre>
  );
}
