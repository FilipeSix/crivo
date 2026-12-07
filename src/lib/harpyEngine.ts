import {
  buildAllHarpyPoses,
  DISSOLVE_RAMP,
  MATERIALIZE_RAMP,
  mirrorBrailleChar,
  type HarpyPose,
  type RasterizedPose,
} from "./harpyArt";
import type { TelemetryEvent } from "../types/crivo";

interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface Pt {
  x: number;
  y: number;
}

export interface ShockwaveParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface HarpyFrameContext {
  hasResults: boolean;
  searching: boolean;
  searchQuery: string;
  telemetryEvents: TelemetryEvent[];
  reducedMotion: boolean;
  ambientParticles?: ShockwaveParticle[];
}

export type HarpyPhase = "idle" | "strike" | "rift_open" | "rift_closing";

interface RiftGeometry {
  /** Curve endpoints of the space-time fissure */
  p0: Pt;
  p1: Pt;
  p2: Pt;
  /** Maximum open width at the center of the tear */
  maxWidth: number;
  /** Predatory flight path for the eagle strike slicing open p0 -> p2 */
  flyP0: Pt;
  flyP1: Pt;
  flyP2: Pt;
}

interface LeakFragment {
  text: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  bornAt: number;
  lifeMs: number;
  alpha: number;
  accent: boolean;
  fontSize: number;
}

interface RiftSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  ch: string;
  bornAt: number;
  lifeMs: number;
  alpha: number;
  accent: boolean;
}

const SIDEBAR_W = 240;
const STRIKE_ANTICIPATION_MS = 150;
const STRIKE_SWOOP_MS = 520;
const STRIKE_TOTAL_MS = STRIKE_ANTICIPATION_MS + STRIKE_SWOOP_MS; // 670ms
const MIN_RIFT_OPEN_MS = 950;
const RIFT_CLOSE_MS = 680;
const FALLBACK_LEAK_TOKENS = [
  "crivo://scan",
  "youtube://",
  "github://",
  "arxiv://",
  "web://index",
  "pdf://parse",
  "[FETCH]",
  "[PARSE]",
  "[CRIVO]",
  "⣷ ⣶ ⣤",
  "0x7f",
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(t: number): number {
  const k = clamp(t, 0, 1);
  return 1 - Math.pow(1 - k, 3);
}

function easeInOutCubic(t: number): number {
  const k = clamp(t, 0, 1);
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
}

function easeOutQuint(t: number): number {
  const k = clamp(t, 0, 1);
  return 1 - Math.pow(1 - k, 5);
}

function readCssVar(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const val = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return val || fallback;
}

function quadBezier(
  p0: Pt,
  p1: Pt,
  p2: Pt,
  u: number
): { x: number; y: number; dx: number; dy: number } {
  const t = clamp(u, 0, 1);
  const mt = 1 - t;
  const x = mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x;
  const y = mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y;
  const dx = 2 * mt * (p1.x - p0.x) + 2 * t * (p2.x - p1.x);
  const dy = 2 * mt * (p1.y - p0.y) + 2 * t * (p2.y - p1.y);
  return { x, y, dx, dy };
}

function buildRiftGeometry(
  perch: Pt,
  width: number,
  height: number
): RiftGeometry {
  const availW = Math.max(420, width - SIDEBAR_W);
  const left = SIDEBAR_W;

  // Dramatic diagonal space-time tear sweeping across the background behind/beside the content
  const p0: Pt = {
    x: Math.min(width - 42, perch.x + 40),
    y: clamp(height * 0.68, 220, height - 90),
  };
  const p1: Pt = {
    x: left + availW * 0.52,
    y: height * 0.42,
  };
  const p2: Pt = {
    x: left + availW * 0.14,
    y: clamp(height * 0.16, 75, 190),
  };

  // Swift predatory swoop-strike from the perch straight through p0 -> p2 and out the upper-left
  const flyP0: Pt = { x: perch.x, y: perch.y };
  const flyP1: Pt = { x: p1.x + 24, y: p1.y - 16 };
  const flyP2: Pt = { x: Math.max(SIDEBAR_W + 40, p2.x - 50), y: p2.y - 35 };

  return {
    p0,
    p1,
    p2,
    maxWidth: clamp(Math.min(availW, height) * 0.09, 46, 74),
    flyP0,
    flyP1,
    flyP2,
  };
}

/**
 * Search-triggered Sentinel Harpy & Space-Time Rift Engine:
 * - Idle: Photorealistic Braille Harpy perches calmly in the bottom-right corner
 *   with ONLY gentle breathing, wind-swaying crest, natural blinks, and typing gaze.
 * - On Search (Enter / loading = true):
 *   1. Eye flashes amber -> swift predatory diagonal strike with 3 fading Braille motion-ghosts.
 *   2. Her talons rip open a deep space-time fissure across the background dot-mesh.
 *   3. While searching, the rift breathes open revealing a darker parallax void underneath,
 *      pulling nearby ambient particles slightly, and leaking REAL live search information
 *      (query words, active source adapters, telemetry tags/snippets, Braille dust).
 * - On Results Ready (loading = false):
 *   4. The space-time rift smoothly seals shut and the Harpy calmly rematerializes on her perch
 *      (softened to 0.06 opacity while results are visible so reading stays effortless).
 */
export class HarpyEngine {
  private poses: Record<HarpyPose, RasterizedPose>;
  private cellW = 6.6;
  private cellH = 12.2;
  private fontPx = 11;

  private phase: HarpyPhase = "idle";
  private phaseStartedAt = 0;
  private mountedAt = 0;
  private rematerializeAt = 0;
  private nextBlinkAt = 0;
  private blinkStartedAt = 0;
  private lastKeyAt = 0;
  private headLeanSpring = 0;

  private prevSearching = false;
  private rift: RiftGeometry | null = null;
  private lastCutEmitU = 0;
  private lastLeakSpawnAt = 0;
  private leakCursor = 0;

  private leakFragments: LeakFragment[] = [];
  private sparks: RiftSpark[] = [];
  private protectedRects: Rect[] = [];
  private lastRectScanAt = 0;

  private fgColor = "#e8dcc4";
  private dimColor = "#a89878";
  private accentColor = "#ffb000";
  private accentDimColor = "#8a6200";

  constructor() {
    this.poses = buildAllHarpyPoses();
  }

  public getPhase(): HarpyPhase {
    return this.phase;
  }

  public notifyKeyDown(now: number) {
    this.lastKeyAt = now;
  }

  public refreshMetrics(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number
  ) {
    this.fgColor = readCssVar("--fg", "#e8dcc4");
    this.dimColor = readCssVar("--dim", "#a89878");
    this.accentColor = readCssVar("--accent", "#ffb000");
    this.accentDimColor = readCssVar("--accent-dim", "#8a6200");

    const availW = Math.max(400, width - SIDEBAR_W);
    this.fontPx = availW < 760 || height < 620 ? 9 : 11;
    ctx.save();
    ctx.font = `${this.fontPx}px "JetBrains Mono", ui-monospace, monospace`;
    const measured = ctx.measureText("⣿").width;
    ctx.restore();

    this.cellW = measured > 0 ? measured : this.fontPx * 0.6;
    this.cellH = this.fontPx * 1.12;

    this.scanProtectedRects(performance.now());
  }

  private scanProtectedRects(now: number) {
    this.lastRectScanAt = now;
    if (typeof document === "undefined") {
      this.protectedRects = [];
      return;
    }
    const nodes = document.querySelectorAll<HTMLElement>("[data-protect-rect]");
    const rects: Rect[] = [];
    nodes.forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        rects.push({
          left: r.left - 14,
          right: r.right + 14,
          top: r.top - 10,
          bottom: r.bottom + 10,
        });
      }
    });
    this.protectedRects = rects;
  }

  private protectionFactor(x: number, y: number): number {
    let minF = 1;
    for (const r of this.protectedRects) {
      const dx = Math.max(r.left - x, 0, x - r.right);
      const dy = Math.max(r.top - y, 0, y - r.bottom);
      const dist = Math.hypot(dx, dy);
      if (dist <= 0) return 0.25;
      if (dist < 44) {
        const f = 0.25 + (dist / 44) * 0.75;
        if (f < minF) minF = f;
      }
    }
    return minF;
  }

  private getPerchAnchor(width: number, height: number): Pt {
    const halfArtX = Math.min(235, Math.max(155, (width - SIDEBAR_W) * 0.2));
    return {
      x: Math.max(SIDEBAR_W + 180, width - halfArtX),
      y: Math.max(210, height - 195),
    };
  }

  /**
   * Builds a dynamic pool of real information fragments leaking from the active search:
   * user query words + live Rust telemetry sources/statuses/messages.
   */
  private buildLiveLeakPool(
    searchQuery: string,
    events: TelemetryEvent[]
  ): string[] {
    const pool: string[] = [];

    const cleanedQuery = searchQuery
      .replace(/^Inspeção direta:\s*/i, "")
      .trim();
    if (cleanedQuery) {
      const words = cleanedQuery
        .split(/\s+/)
        .filter((w) => w.length >= 2)
        .slice(0, 6);
      for (const w of words) {
        pool.push(`#${w.toLowerCase().slice(0, 18)}`);
      }
    }

    // Extract latest real telemetry events from Rust workers
    const recent = events.slice(-10);
    for (const ev of recent) {
      pool.push(`${ev.sourceId}://[${ev.status}]`);
      const snippet = ev.message.trim().slice(0, 22);
      if (snippet) {
        pool.push(snippet.toLowerCase());
      }
      if (ev.progress > 0) {
        pool.push(`${ev.sourceId}:${ev.progress}%`);
      }
    }

    if (pool.length < 4) {
      pool.push(...FALLBACK_LEAK_TOKENS);
    }

    return pool;
  }

  private buildRiftPolygon(
    rift: RiftGeometry,
    uEnd: number,
    openAmt: number,
    now: number
  ): { leftPts: Pt[]; rightPts: Pt[]; tip: Pt } {
    const steps = 22;
    const leftPts: Pt[] = [];
    const rightPts: Pt[] = [];
    let tip: Pt = rift.p0;
    const pulse = 1 + Math.sin(now * 0.0042) * 0.06;

    for (let i = 0; i <= steps; i++) {
      const frac = i / steps;
      const u = frac * uEnd;
      const q = quadBezier(rift.p0, rift.p1, rift.p2, u);
      const len = Math.hypot(q.dx, q.dy) || 1;
      const nx = -q.dy / len;
      const ny = q.dx / len;

      // Almond/lens fissure profile: razor-sharp at both ends, open wide in middle
      const lens = Math.pow(Math.sin(frac * Math.PI), 0.82);
      const jagLeft =
        1 + Math.sin(i * 3.1 + 0.7) * 0.14 + Math.cos(i * 5.7) * 0.07;
      const jagRight =
        1 + Math.cos(i * 2.9 + 1.4) * 0.14 + Math.sin(i * 6.1) * 0.07;

      const halfBase = rift.maxWidth * 0.5 * lens * openAmt * pulse;
      leftPts.push({
        x: q.x + nx * halfBase * jagLeft,
        y: q.y + ny * halfBase * jagLeft,
      });
      rightPts.push({
        x: q.x - nx * halfBase * jagRight,
        y: q.y - ny * halfBase * jagRight,
      });

      if (i === steps) {
        tip = { x: q.x, y: q.y };
      }
    }

    return { leftPts, rightPts, tip };
  }

  private drawPerchedHarpy(
    ctx: CanvasRenderingContext2D,
    pose: RasterizedPose,
    cx: number,
    cy: number,
    scale: number,
    baseAlpha: number,
    materializeAgeMs: number | null,
    crestSwayPhase: number,
    headLean: number,
    eyeGlint: number
  ) {
    if (baseAlpha <= 0.004) return;

    const totalW = pose.cols * this.cellW * scale;
    const totalH = pose.rows * this.cellH * scale;
    const fontSize = Math.max(7, Math.round(this.fontPx * scale));

    ctx.save();
    ctx.font = `${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (const cell of pose.cells) {
      let glyph = cell.ch;
      let cellAlpha = baseAlpha * (0.72 + cell.bright * 0.28);
      let useAccent = false;
      let liftY = 0;

      if (materializeAgeMs !== null) {
        const startAt = cell.seed * 460;
        if (materializeAgeMs < startAt) continue;
        const progress = clamp((materializeAgeMs - startAt) / 460, 0, 1);
        const eased = easeOutCubic(progress);
        liftY = (1 - eased) * 6;
        if (progress < 0.9) {
          const rampIdx = Math.min(
            MATERIALIZE_RAMP.length - 1,
            Math.floor(eased * MATERIALIZE_RAMP.length)
          );
          glyph = MATERIALIZE_RAMP[rampIdx];
          cellAlpha *= eased;
          useAccent = progress < 0.28 && cell.seed > 0.86;
        }
      }

      let lx = cell.nx * totalW;
      let ly = cell.ny * totalH;

      if (cell.ny < -0.18) {
        const topMask = clamp((-0.18 - cell.ny) / 0.32, 0, 1);
        lx += Math.sin(crestSwayPhase + cell.nx * 4.2) * topMask * topMask * 2.6;
        lx -= headLean * topMask * 4.5;
        ly += headLean * topMask * 1.3;
      }

      const wx = cx + lx;
      const wy = cy + ly + liftY;
      const finalAlpha = cellAlpha * this.protectionFactor(wx, wy);
      if (finalAlpha < 0.008) continue;

      ctx.fillStyle = useAccent
        ? this.accentColor
        : cell.bright > 0.68
          ? this.fgColor
          : this.dimColor;
      ctx.globalAlpha = finalAlpha;
      ctx.fillText(glyph, wx, wy);
    }

    // Fierce amber eye glint right as the user hits Enter!
    if (eyeGlint > 0.02) {
      const eyeX = cx - totalW * 0.24 - headLean * 4.0;
      const eyeY = cy - totalH * 0.37 + headLean * 1.2;
      const mask = this.protectionFactor(eyeX, eyeY);
      ctx.fillStyle = this.accentColor;
      ctx.globalAlpha = eyeGlint * 0.9 * mask;
      ctx.beginPath();
      ctx.arc(eyeX, eyeY, 2.8 * scale, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = this.accentColor;
      ctx.lineWidth = 1.3;
      ctx.globalAlpha = eyeGlint * 0.65 * mask;
      ctx.beginPath();
      ctx.moveTo(eyeX - 18 * eyeGlint, eyeY);
      ctx.lineTo(eyeX + 18 * eyeGlint, eyeY);
      ctx.stroke();
    }

    ctx.restore();
  }

  /**
   * Renders the swift predatory Braille strike silhouette (and its motion-ghost echoes).
   */
  private drawStrikePose(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    scale: number,
    tiltRad: number,
    flipX: boolean,
    alpha: number,
    amberTint: boolean
  ) {
    if (alpha <= 0.005) return;
    const pose = this.poses.fly_side;
    const totalW = pose.cols * this.cellW * scale;
    const totalH = pose.rows * this.cellH * scale;
    const fontSize = Math.max(6, Math.round(this.fontPx * scale));
    const cosT = Math.cos(tiltRad);
    const sinT = Math.sin(tiltRad);

    ctx.save();
    ctx.font = `${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (const cell of pose.cells) {
      const lx = (flipX ? -cell.nx : cell.nx) * totalW;
      const ly = cell.ny * totalH;
      const wx = cx + (lx * cosT - ly * sinT);
      const wy = cy + (lx * sinT + ly * cosT);
      const finalAlpha =
        alpha * (0.7 + cell.bright * 0.3) * this.protectionFactor(wx, wy);
      if (finalAlpha < 0.008) continue;

      ctx.fillStyle = amberTint
        ? this.accentColor
        : cell.bright > 0.68
          ? this.fgColor
          : this.dimColor;
      ctx.globalAlpha = finalAlpha;
      ctx.fillText(flipX ? mirrorBrailleChar(cell.ch) : cell.ch, wx, wy);
    }
    ctx.restore();
  }

  /**
   * Renders the space-time fissure tearing open the background dot-mesh,
   * revealing a deeper parallax dimension inside and glowing amber frayed edges.
   */
  private drawSpaceTimeRift(
    ctx: CanvasRenderingContext2D,
    rift: RiftGeometry,
    uEnd: number,
    openAmt: number,
    now: number,
    ambientParticles?: ShockwaveParticle[]
  ) {
    if (openAmt <= 0.01 || uEnd <= 0.01) return;

    const { leftPts, rightPts, tip } = this.buildRiftPolygon(
      rift,
      uEnd,
      openAmt,
      now
    );

    const mid = quadBezier(rift.p0, rift.p1, rift.p2, 0.5);
    const mask = this.protectionFactor(mid.x, mid.y);

    // Subtle dimensional gravity curving nearby ambient particles along the rift
    if (ambientParticles && openAmt > 0.2) {
      for (const p of ambientParticles) {
        const dx = mid.x - p.x;
        const dy = mid.y - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 28 && dist < 210) {
          const pull = ((1 - dist / 210) * 14 * openAmt) / 60;
          // Gentle swirl tangent + slight pull toward rift
          p.vx += (dx / dist) * pull * 0.4 - (dy / dist) * pull * 0.7;
          p.vy += (dy / dist) * pull * 0.4 + (dx / dist) * pull * 0.5;
        }
      }
    }

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(leftPts[0].x, leftPts[0].y);
    for (let i = 1; i < leftPts.length; i++) {
      ctx.lineTo(leftPts[i].x, leftPts[i].y);
    }
    for (let i = rightPts.length - 1; i >= 0; i--) {
      ctx.lineTo(rightPts[i].x, rightPts[i].y);
    }
    ctx.closePath();

    // 1. Deeper obsidian space-time void physically tearing open the page dot-mesh
    ctx.fillStyle = "#090705";
    ctx.globalAlpha = 0.96 * openAmt * Math.max(0.45, mask);
    ctx.fill();

    // 2. Clipped dimensional interior: slanted parallax depth grid + drifting raw stream nodes
    ctx.save();
    ctx.clip();

    const minX = Math.min(rift.p0.x, rift.p1.x, rift.p2.x) - rift.maxWidth;
    const maxX = Math.max(rift.p0.x, rift.p1.x, rift.p2.x) + rift.maxWidth;
    const minY = Math.min(rift.p0.y, rift.p1.y, rift.p2.y) - rift.maxWidth;
    const maxY = Math.max(rift.p0.y, rift.p1.y, rift.p2.y) + rift.maxWidth;

    // Subtle moving warped perspective lines inside the rift
    const drift = (now * 0.025) % 24;
    ctx.strokeStyle = this.accentDimColor;
    ctx.lineWidth = 0.85;
    ctx.globalAlpha = 0.26 * openAmt * Math.max(0.4, mask);
    ctx.beginPath();
    for (let x = minX - 60 + drift; x <= maxX + 60; x += 24) {
      ctx.moveTo(x, minY);
      ctx.lineTo(x - 45, maxY);
    }
    for (let y = minY - 40 + drift * 0.7; y <= maxY + 40; y += 22) {
      ctx.moveTo(minX, y);
      ctx.lineTo(maxX, y + 18);
    }
    ctx.stroke();

    // Drifting dimensional star/data glints inside the void
    ctx.font = '11px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const stepX = 28;
    const stepY = 20;
    const tickShift = Math.floor(now / 160);
    const innerGlyphs = ["·", ":", "░", "╌", "⠁", "⠄", "+"];

    for (let gx = Math.floor(minX / stepX) * stepX; gx <= maxX; gx += stepX) {
      for (let gy = Math.floor(minY / stepY) * stepY; gy <= maxY; gy += stepY) {
        const h = Math.abs(
          Math.floor(Math.sin(gx * 0.17 + gy * 0.29 + tickShift * 0.35) * 97)
        );
        if (h % 3 !== 0) continue;
        const gCh = innerGlyphs[h % innerGlyphs.length];
        const hot = h % 9 === 0;
        ctx.fillStyle = hot ? this.accentColor : this.accentDimColor;
        ctx.globalAlpha = (hot ? 0.65 : 0.34) * openAmt * Math.max(0.35, mask);
        ctx.fillText(gCh, gx + ((now * 0.015) % stepX) - stepX * 0.5, gy);
      }
    }
    ctx.restore();

    // 3. Outer subtle amber fracture aura + razor glowing tear rim
    ctx.strokeStyle = this.accentDimColor;
    ctx.lineWidth = 3.2;
    ctx.globalAlpha = 0.22 * openAmt * Math.max(0.4, mask);
    ctx.stroke();

    ctx.strokeStyle = this.accentColor;
    ctx.lineWidth = 1.35;
    ctx.globalAlpha = (0.48 + Math.sin(now * 0.008) * 0.12) * openAmt * Math.max(0.4, mask);
    ctx.stroke();

    // 4. Tiny hairline space-time cracks branching from the two rift tips
    if (openAmt > 0.25) {
      const startQ = quadBezier(rift.p0, rift.p1, rift.p2, 0.02);
      const endQ = quadBezier(rift.p0, rift.p1, rift.p2, Math.min(0.98, uEnd));
      ctx.strokeStyle = this.accentDimColor;
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.45 * openAmt * Math.max(0.35, mask);
      ctx.beginPath();
      ctx.moveTo(startQ.x, startQ.y);
      ctx.lineTo(startQ.x + 18, startQ.y + 8);
      ctx.moveTo(startQ.x, startQ.y);
      ctx.lineTo(startQ.x + 11, startQ.y + 19);
      ctx.moveTo(endQ.x, endQ.y);
      ctx.lineTo(endQ.x - 19, endQ.y - 7);
      ctx.moveTo(endQ.x, endQ.y);
      ctx.lineTo(endQ.x - 9, endQ.y - 18);
      ctx.stroke();
    }

    // 5. Blazing spark tip while the eagle is actively slicing the rift open
    if (uEnd < 0.98) {
      ctx.fillStyle = this.accentColor;
      ctx.globalAlpha = 0.9 * Math.max(0.4, mask);
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private spawnLeakFragment(
    rift: RiftGeometry,
    pool: string[],
    now: number
  ) {
    if (this.leakFragments.length >= 28 || pool.length === 0) return;
    const u = 0.14 + Math.random() * 0.72;
    const q = quadBezier(rift.p0, rift.p1, rift.p2, u);
    const len = Math.hypot(q.dx, q.dy) || 1;
    const nx = -q.dy / len;
    const ny = q.dx / len;
    const side = Math.random() < 0.5 ? 1 : -1;

    const text = pool[this.leakCursor % pool.length];
    this.leakCursor++;

    const speed = 18 + Math.random() * 26;
    this.leakFragments.push({
      text,
      x: q.x + nx * side * 6,
      y: q.y + ny * side * 6,
      vx: nx * side * speed + (Math.random() - 0.5) * 10,
      vy: ny * side * speed + 6 + Math.random() * 10,
      bornAt: now,
      lifeMs: 1700 + Math.random() * 900,
      alpha: 0.42 + Math.random() * 0.16,
      accent: text.includes("[") || text.includes("://") || Math.random() < 0.3,
      fontSize: Math.random() < 0.35 ? 12 : 11,
    });
  }

  private updateAndDrawLeakFragments(
    ctx: CanvasRenderingContext2D,
    now: number,
    dt: number,
    pullCenter: Pt | null
  ) {
    if (this.leakFragments.length === 0) return;
    const dtSec = Math.min(dt, 50) / 1000;

    ctx.save();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    const alive: LeakFragment[] = [];
    for (const f of this.leakFragments) {
      const age = now - f.bornAt;
      if (age >= f.lifeMs) continue;
      const k = age / f.lifeMs;

      if (pullCenter) {
        // When rift closes, gently suck leaking fragments back in as they fade
        const dx = pullCenter.x - f.x;
        const dy = pullCenter.y - f.y;
        f.vx += dx * 2.2 * dtSec;
        f.vy += dy * 2.2 * dtSec;
        f.bornAt -= dt * 1.4; // speed fade-out cleanly
      } else {
        // Soft buoyancy & deceleration as fragments spill out into the page
        f.vx *= Math.exp(-dtSec * 0.85);
        f.vy *= Math.exp(-dtSec * 0.65);
      }

      f.x += f.vx * dtSec;
      f.y += f.vy * dtSec;

      // Smooth bell fade-in (first 15%) and fade-out (last 45%)
      const fadeIn = clamp(k / 0.15, 0, 1);
      const fadeOut = k > 0.55 ? 1 - easeOutCubic((k - 0.55) / 0.45) : 1;
      const alpha =
        fadeIn * fadeOut * f.alpha * this.protectionFactor(f.x, f.y);

      if (alpha > 0.01) {
        ctx.font = `${f.fontSize}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.fillStyle = f.accent ? this.accentColor : this.dimColor;
        ctx.globalAlpha = alpha;
        ctx.fillText(f.text, f.x, f.y);
      }
      alive.push(f);
    }

    ctx.restore();
    this.leakFragments = alive;
  }

  private updateAndDrawSparks(
    ctx: CanvasRenderingContext2D,
    now: number,
    dt: number
  ) {
    if (this.sparks.length === 0) return;
    const dtSec = Math.min(dt, 50) / 1000;

    ctx.save();
    ctx.font = '11px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const alive: RiftSpark[] = [];
    for (const s of this.sparks) {
      const age = now - s.bornAt;
      if (age >= s.lifeMs) continue;
      const k = age / s.lifeMs;

      s.vx *= Math.exp(-dtSec * 1.9);
      s.x += s.vx * dtSec;
      s.y += s.vy * dtSec;
      s.vy += 18 * dtSec;

      const alpha =
        (1 - easeOutCubic(k)) * s.alpha * this.protectionFactor(s.x, s.y);
      if (alpha > 0.01) {
        const ch =
          k > 0.6
            ? DISSOLVE_RAMP[Math.min(DISSOLVE_RAMP.length - 2, Math.floor(k * 6))]
            : s.ch;
        ctx.fillStyle = s.accent ? this.accentColor : this.dimColor;
        ctx.globalAlpha = alpha;
        ctx.fillText(ch, s.x, s.y);
      }
      alive.push(s);
    }

    ctx.restore();
    this.sparks = alive;
  }

  public draw(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    now: number,
    dt: number,
    frameCtx: HarpyFrameContext
  ) {
    const {
      hasResults,
      searching,
      searchQuery,
      telemetryEvents,
      reducedMotion,
      ambientParticles,
    } = frameCtx;

    if (now - this.lastRectScanAt > 650) {
      this.scanProtectedRects(now);
    }

    const perch = this.getPerchAnchor(width, height);

    // Reduced-motion mode: static serene perched Harpy (hidden when results shown)
    if (reducedMotion) {
      if (!hasResults) {
        this.drawPerchedHarpy(
          ctx,
          this.poses.perch,
          perch.x,
          perch.y,
          1,
          0.11,
          null,
          0,
          0,
          0
        );
      }
      return;
    }

    if (this.mountedAt === 0) {
      this.mountedAt = now;
      this.nextBlinkAt = now + 3600;
    }

    const dtSec = Math.min(dt, 50) / 1000;
    const sinceMount = now - this.mountedAt;

    // Detect real Enter / search start transition (false -> true)
    if (searching && !this.prevSearching) {
      this.phase = "strike";
      this.phaseStartedAt = now;
      this.rift = buildRiftGeometry(perch, width, height);
      this.lastCutEmitU = 0;
      this.lastLeakSpawnAt = now;
      this.leakCursor = 0;
    }
    this.prevSearching = searching;

    // Natural blinks while perched
    if (now >= this.nextBlinkAt) {
      this.blinkStartedAt = now;
      this.nextBlinkAt = now + 4200 + Math.random() * 2800;
    }
    const isBlinking = now - this.blinkStartedAt < 170;

    // Smooth head lean toward search box while typing
    const leanTarget = now - this.lastKeyAt < 1400 ? 1 : 0;
    this.headLeanSpring +=
      (leanTarget - this.headLeanSpring) * (1 - Math.exp(-dtSec * 6));

    const phaseAge = now - this.phaseStartedAt;

    // --- PHASE MACHINE ---
    if (this.phase === "strike" && this.rift) {
      const r = this.rift;

      if (phaseAge < STRIKE_ANTICIPATION_MS) {
        // 0..150ms: Fierce amber eye flash & launch coil
        const k = easeOutCubic(phaseAge / STRIKE_ANTICIPATION_MS);
        this.drawPerchedHarpy(
          ctx,
          this.poses.perch,
          perch.x - k * 8,
          perch.y - k * 5,
          1 + k * 0.04,
          0.19,
          null,
          sinceMount * 0.0024,
          1,
          Math.sin(k * Math.PI)
        );
      } else if (phaseAge < STRIKE_TOTAL_MS) {
        // 150..670ms: Fast predatory swoop-strike slicing open the space-time rift!
        const swoopAge = phaseAge - STRIKE_ANTICIPATION_MS;
        const rawU = clamp(swoopAge / STRIKE_SWOOP_MS, 0, 1);
        const u = easeOutQuint(rawU);

        // Quick fade of perched silhouette as she launches
        if (rawU < 0.25) {
          this.drawPerchedHarpy(
            ctx,
            this.poses.perch,
            perch.x - 8,
            perch.y - 5,
            1.04,
            0.18 * (1 - rawU / 0.25),
            null,
            sinceMount * 0.0024,
            1,
            0.5 * (1 - rawU / 0.25)
          );
        }

        // Rip the space-time fissure right behind her slashing talons!
        const cutU = clamp((u - 0.08) / 0.86, 0, 1);
        const openAmt = easeOutCubic(clamp(cutU * 1.15, 0, 1));
        this.drawSpaceTimeRift(ctx, r, cutU, openAmt, now, ambientParticles);

        // Emit tearing sparks + ambient particle shockwave along the cut front
        if (cutU > this.lastCutEmitU + 0.05 && cutU < 0.98) {
          this.lastCutEmitU = cutU;
          const cq = quadBezier(r.p0, r.p1, r.p2, cutU);
          const len = Math.hypot(cq.dx, cq.dy) || 1;
          const nx = -cq.dy / len;
          const ny = cq.dx / len;

          for (let k = 0; k < 2; k++) {
            if (this.sparks.length >= 85) break;
            const side = k === 0 ? 1 : -1;
            const spd = 28 + Math.random() * 48;
            this.sparks.push({
              x: cq.x,
              y: cq.y,
              vx: nx * side * spd,
              vy: ny * side * spd,
              ch: Math.random() < 0.5 ? "⣿" : "·",
              bornAt: now,
              lifeMs: 620 + Math.random() * 380,
              alpha: 0.45,
              accent: Math.random() < 0.55,
            });
          }

          if (ambientParticles) {
            for (const p of ambientParticles) {
              const dx = p.x - cq.x;
              const dy = p.y - cq.y;
              const dist = Math.hypot(dx, dy);
              if (dist < 150 && dist > 1) {
                const force = (1 - dist / 150) * 95;
                p.vx += (dx / dist) * force;
                p.vy += (dy / dist) * force * 0.4;
              }
            }
          }
        }

        // Draw 3 fading motion-ghost echoes + lead soaring Braille Harpy!
        const echoes = [
          { lag: 0.11, alpha: 0.06, amber: true },
          { lag: 0.06, alpha: 0.1, amber: true },
          { lag: 0.025, alpha: 0.14, amber: false },
          { lag: 0, alpha: 0.24, amber: false },
        ];
        const endFade = rawU > 0.72 ? 1 - easeOutCubic((rawU - 0.72) / 0.28) : 1;

        for (const e of echoes) {
          const eu = easeOutQuint(clamp(rawU - e.lag, 0, 1));
          const pos = quadBezier(r.flyP0, r.flyP1, r.flyP2, eu);
          const flipX = pos.dx < 0;
          const tilt =
            clamp(Math.atan2(pos.dy, Math.abs(pos.dx)) * 0.42, -0.34, 0.34) *
            (flipX ? -1 : 1);
          const scale = 0.96 - 0.42 * eu;
          this.drawStrikePose(
            ctx,
            pos.x,
            pos.y,
            scale,
            tilt,
            flipX,
            e.alpha * endFade,
            e.amber
          );
        }
      } else {
        // Transition into open space-time rift
        this.phase = "rift_open";
        this.phaseStartedAt = now;
      }
    } else if (this.phase === "rift_open" && this.rift) {
      const r = this.rift;
      this.drawSpaceTimeRift(ctx, r, 1, 1, now, ambientParticles);

      // Leak REAL search information (query words + Rust telemetry) out of the rift!
      if (now - this.lastLeakSpawnAt >= 150) {
        this.lastLeakSpawnAt = now;
        const pool = this.buildLiveLeakPool(searchQuery, telemetryEvents);
        this.spawnLeakFragment(r, pool, now);

        // Occasional fine Braille ember rising/falling out of the fissure
        if (this.sparks.length < 60 && Math.random() < 0.6) {
          const su = 0.15 + Math.random() * 0.7;
          const sq = quadBezier(r.p0, r.p1, r.p2, su);
          this.sparks.push({
            x: sq.x + (Math.random() - 0.5) * 18,
            y: sq.y + (Math.random() - 0.5) * 18,
            vx: (Math.random() - 0.5) * 16,
            vy: 12 + Math.random() * 18,
            ch: Math.random() < 0.5 ? "⣷" : "·",
            bornAt: now,
            lifeMs: 900 + Math.random() * 400,
            alpha: 0.34,
            accent: Math.random() < 0.45,
          });
        }
      }

      // Close rift smoothly once search finishes AND minimum dramatic open time elapsed
      if (!searching && phaseAge >= MIN_RIFT_OPEN_MS) {
        this.phase = "rift_closing";
        this.phaseStartedAt = now;
      }
    } else if (this.phase === "rift_closing" && this.rift) {
      const r = this.rift;
      const k = clamp(phaseAge / RIFT_CLOSE_MS, 0, 1);
      const openAmt = 1 - easeInOutCubic(k);

      this.drawSpaceTimeRift(ctx, r, 1, openAmt, now, ambientParticles);

      if (k >= 1) {
        this.phase = "idle";
        this.rift = null;
        this.rematerializeAt = now;
      }
    } else {
      // IDLE: Calm sentinel perched in the bottom-right corner — ONLY breathing, crest breeze, blink!
      const breathY = Math.sin(sinceMount * 0.0022) * 2.3;
      const baseAlpha = hasResults ? 0.065 : 0.17;
      const matOrigin = this.rematerializeAt > 0 ? this.rematerializeAt : this.mountedAt;
      const matElapsed = now - matOrigin;
      const matAge = matElapsed < 1050 ? matElapsed : null;

      this.drawPerchedHarpy(
        ctx,
        isBlinking ? this.poses.perch_blink : this.poses.perch,
        perch.x,
        perch.y + breathY,
        1,
        baseAlpha,
        matAge,
        sinceMount * 0.0025,
        this.headLeanSpring,
        0
      );
    }

    const pullCenter =
      this.phase === "rift_closing" && this.rift
        ? quadBezier(this.rift.p0, this.rift.p1, this.rift.p2, 0.5)
        : null;

    this.updateAndDrawLeakFragments(ctx, now, dt, pullCenter);
    this.updateAndDrawSparks(ctx, now, dt);
  }
}
