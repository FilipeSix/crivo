import { useEffect, useRef } from "react";
import { HarpyEngine } from "../lib/harpyEngine";
import type { TelemetryEvent } from "../types/crivo";

interface AmbientParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseVy: number;
  phase: number;
  amp: number;
  alpha: number;
  ch: string;
}

interface GridSpark {
  x: number;
  y: number;
  bornAt: number;
  duration: number;
}

export interface AmbientCanvasProps {
  /** Dim ambient layer to ~0.06 when search results are displayed */
  hasResults: boolean;
  /** True while a real search / URL inspection is in progress (triggers Harpy strike & space-time rift) */
  searching?: boolean;
  /** Current search query so the space-time rift leaks real query terms */
  searchQuery?: string;
  /** Live telemetry events from Rust workers leaking through the rift */
  telemetryEvents?: TelemetryEvent[];
  /** Optional hook called every frame after ambient layer draws */
  onFrameDraw?: (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    now: number,
    dt: number,
    hasResults: boolean,
    reducedMotion: boolean
  ) => void;
}

const GRID_STEP = 14;
const PARTICLE_COUNT = 48;
const PARTICLE_CHARS = [".", ":", "·"];
const SPARK_INTERVAL_MS = 400;
const SPARK_DURATION_MS = 600;

function readCssVar(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const val = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return val || fallback;
}

function buildStaticCache(
  width: number,
  height: number,
  lineColor: string,
  bgColor: string
): HTMLCanvasElement | null {
  if (typeof document === "undefined" || width <= 0 || height <= 0) return null;
  const cache = document.createElement("canvas");
  cache.width = width;
  cache.height = height;
  const cctx = cache.getContext("2d");
  if (!cctx) return null;

  // 1. Static dot mesh (· every 14px, subtle ~0.5 on dark line tone)
  cctx.save();
  cctx.fillStyle = lineColor;
  cctx.globalAlpha = 0.5;
  cctx.font = '12px "JetBrains Mono", ui-monospace, monospace';
  cctx.textAlign = "center";
  cctx.textBaseline = "middle";

  for (let y = GRID_STEP / 2; y < height; y += GRID_STEP) {
    for (let x = GRID_STEP / 2; x < width; x += GRID_STEP) {
      cctx.fillText("·", x, y);
    }
  }
  cctx.restore();

  // 2. Subtle dark radial vignette focusing attention toward center
  const cx = width * 0.52;
  const cy = height * 0.45;
  const innerR = Math.min(width, height) * 0.25;
  const outerR = Math.max(width, height) * 0.78;
  const grad = cctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
  grad.addColorStop(0, "rgba(0, 0, 0, 0)");
  grad.addColorStop(1, bgColor);
  cctx.save();
  cctx.globalAlpha = 0.72;
  cctx.fillStyle = grad;
  cctx.fillRect(0, 0, width, height);
  cctx.restore();

  return cache;
}

function createParticles(width: number, height: number): AmbientParticle[] {
  const list: AmbientParticle[] = [];
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const baseVy = 10 + Math.random() * 15; // 10-25 px/s
    list.push({
      x: Math.random() * Math.max(width, 320),
      y: Math.random() * Math.max(height, 240),
      vx: 0,
      vy: baseVy,
      baseVy,
      phase: Math.random() * Math.PI * 2,
      amp: 4 + Math.random() * 10,
      alpha: 0.06 + Math.random() * 0.09, // 0.06-0.15
      ch: PARTICLE_CHARS[i % PARTICLE_CHARS.length],
    });
  }
  return list;
}

/**
 * Full-screen ambient sieve background ("o crivo"):
 * - Cached static 14px dot mesh + radial vignette (never redrawn from scratch per frame)
 * - 48 slowly falling sieve particles (`. : ·`)
 * - Periodic accent grid shimmer (1-3 dots every ~400ms for ~600ms)
 * - Strictly 30 fps, pauses when tab hidden or window unfocused, respects prefers-reduced-motion.
 */
export function AmbientCanvas({
  hasResults,
  searching = false,
  searchQuery = "",
  telemetryEvents = [],
  onFrameDraw,
}: AmbientCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hasResultsRef = useRef(hasResults);
  const searchingRef = useRef(searching);
  const searchQueryRef = useRef(searchQuery);
  const telemetryEventsRef = useRef(telemetryEvents);
  const onFrameDrawRef = useRef(onFrameDraw);
  const redrawStaticRef = useRef<(() => void) | null>(null);

  hasResultsRef.current = hasResults;
  searchingRef.current = searching;
  searchQueryRef.current = searchQuery;
  telemetryEventsRef.current = telemetryEvents;
  onFrameDrawRef.current = onFrameDraw;

  useEffect(() => {
    redrawStaticRef.current?.();
  }, [hasResults]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      // jsdom without canvas package
      return;
    }
    if (!ctx) return;
    const context = ctx;

    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    let lineColor = readCssVar("--line", "#2e271d");
    let bgColor = readCssVar("--bg", "#14110d");
    let dimColor = readCssVar("--dim", "#a89878");
    let accentColor = readCssVar("--accent", "#ffb000");

    let staticCache = buildStaticCache(width, height, lineColor, bgColor);
    let particles = createParticles(width, height);
    let sparks: GridSpark[] = [];
    let lastSparkAt = 0;
    const harpy = new HarpyEngine();

    let rafId: number | null = null;
    let paused = document.hidden;
    let lastRenderAt = 0;

    function resize() {
      if (!canvas) return;
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);

      lineColor = readCssVar("--line", "#2e271d");
      bgColor = readCssVar("--bg", "#14110d");
      dimColor = readCssVar("--dim", "#a89878");
      accentColor = readCssVar("--accent", "#ffb000");

      staticCache = buildStaticCache(width, height, lineColor, bgColor);
      particles = createParticles(width, height);
      harpy.refreshMetrics(context, width, height);

      if (reducedMotion) {
        drawFrame(performance.now(), 0);
      }
    }

    function drawFrame(now: number, dt: number) {
      context.clearRect(0, 0, width, height);

      // Cap overall ambient layer opacity: <= 0.15 idle, ~0.06 with results
      const ambientScale = hasResultsRef.current ? 0.4 : 1;

      if (staticCache) {
        context.save();
        context.globalAlpha = 0.28 * ambientScale;
        context.drawImage(staticCache, 0, 0, width, height);
        context.restore();
      }

      if (!reducedMotion) {
        // Update & render falling sieve particles
        context.save();
        context.fillStyle = dimColor;
        context.font = '13px "JetBrains Mono", ui-monospace, monospace';
        context.textAlign = "center";
        context.textBaseline = "middle";

        const dtSec = Math.min(dt, 100) / 1000;
        const damp = Math.exp(-dtSec * 2.5);
        for (const p of particles) {
          p.x += p.vx * dtSec;
          p.y += p.vy * dtSec;
          // Smoothly settle shockwave impulses back to calm sieve fall
          p.vx *= damp;
          p.vy += (p.baseVy - p.vy) * (1 - damp);
          if (p.y > height + 10) {
            p.y = -10;
            p.x = Math.random() * width;
            p.vx = 0;
            p.vy = p.baseVy;
          }
          if (p.x < -10) p.x = width + 10;
          else if (p.x > width + 10) p.x = -10;
          const swayX = p.x + Math.sin(now * 0.0007 + p.phase) * p.amp;
          context.globalAlpha = Math.min(0.15, p.alpha) * ambientScale;
          context.fillText(p.ch, swayX, p.y);
        }
        context.restore();

        // Spawn 1-3 shimmering grid points every ~400ms
        if (now - lastSparkAt >= SPARK_INTERVAL_MS) {
          lastSparkAt = now;
          const cols = Math.max(1, Math.floor(width / GRID_STEP));
          const rows = Math.max(1, Math.floor(height / GRID_STEP));
          const count = 1 + Math.floor(Math.random() * 3);
          for (let i = 0; i < count; i++) {
            const gx = Math.floor(Math.random() * cols) * GRID_STEP + GRID_STEP / 2;
            const gy = Math.floor(Math.random() * rows) * GRID_STEP + GRID_STEP / 2;
            sparks.push({ x: gx, y: gy, bornAt: now, duration: SPARK_DURATION_MS });
          }
        }

        // Render active sparks
        if (sparks.length > 0) {
          context.save();
          context.fillStyle = accentColor;
          context.font = '12px "JetBrains Mono", ui-monospace, monospace';
          context.textAlign = "center";
          context.textBaseline = "middle";
          const alive: GridSpark[] = [];
          for (const s of sparks) {
            const age = now - s.bornAt;
            if (age < s.duration) {
              const progress = age / s.duration;
              // Smooth bell fade in/out, max 0.35 (attenuated when results shown)
              const bell = Math.sin(progress * Math.PI);
              context.globalAlpha = bell * 0.35 * ambientScale;
              context.fillText("·", s.x, s.y);
              alive.push(s);
            }
          }
          sparks = alive;
          context.restore();
        }
      }

      // Draw calm Harpy sentinel & search-triggered space-time rift on the same 60fps canvas
      harpy.draw(context, width, height, now, dt, {
        hasResults: hasResultsRef.current,
        searching: searchingRef.current,
        searchQuery: searchQueryRef.current,
        telemetryEvents: telemetryEventsRef.current,
        reducedMotion,
        ambientParticles: particles,
      });

      // Optional external draw hook
      if (onFrameDrawRef.current) {
        onFrameDrawRef.current(
          context,
          width,
          height,
          now,
          dt,
          hasResultsRef.current,
          reducedMotion
        );
      }
    }

    function tick(now: number) {
      if (paused) {
        rafId = null;
        return;
      }
      if (lastRenderAt === 0) {
        lastRenderAt = now;
      }
      const dt = Math.min(now - lastRenderAt, 50);
      lastRenderAt = now;
      drawFrame(now, dt);
      rafId = window.requestAnimationFrame(tick);
    }

    function startLoop() {
      if (reducedMotion) {
        drawFrame(performance.now(), 0);
        return;
      }
      if (!paused && rafId === null) {
        lastRenderAt = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    }

    function stopLoop() {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function handleVisibility() {
      paused = document.hidden;
      if (paused) stopLoop();
      else startLoop();
    }

    function handleBlur() {
      paused = true;
      stopLoop();
    }

    function handleFocus() {
      paused = document.hidden;
      if (!paused) startLoop();
    }

    function handleKeyDown() {
      harpy.notifyKeyDown(performance.now());
    }

    redrawStaticRef.current = () => {
      if (reducedMotion) {
        drawFrame(performance.now(), 0);
      }
    };

    resize();
    startLoop();

    window.addEventListener("resize", resize);
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);

    return () => {
      redrawStaticRef.current = null;
      stopLoop();
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      data-testid="ambient-canvas"
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none select-none"
    />
  );
}
