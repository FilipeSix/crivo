import {
  buildAllHarpyPoses,
  DISSOLVE_RAMP,
  MATERIALIZE_RAMP,
  mirrorBrailleChar,
  type HarpyPose,
  type RasterizedPose,
} from "./harpyArt";

export type PerchCorner = "bottom-right" | "bottom-left" | "top-right";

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

interface LooseParticle {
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

interface DissolveCell {
  ch: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  delay: number;
  state: "waiting" | "dying" | "dead";
  t: number;
  lifeMs: number;
  baseAlpha: number;
  spark: boolean;
}

interface CycleState {
  mode: "full" | "flyby";
  startedAt: number;
  corner: PerchCorner;
  p0: Pt;
  p1: Pt;
  p2: Pt;
  p3: Pt;
  flapPhase: number;
  currentTilt: number;
  dissolveStarted: boolean;
  lastTrailAt: number;
  lastFeatherAt: number;
}

interface PoseDrawOpts {
  cx: number;
  cy: number;
  scale: number;
  tiltRad: number;
  flipX: boolean;
  baseAlpha: number;
  materializeAgeMs: number | null;
  /** Continuous sinusoidal wing-flap deformation directly on Braille wing cells */
  wingFlapPhase?: number;
  wingFlapAmp?: number;
  /** Gentle wind sway on perched crown crest rows */
  crestSwayPhase?: number;
  /** Smooth damped head lean while user types */
  headLean?: number;
}

const CORNERS: PerchCorner[] = ["bottom-right", "bottom-left", "top-right"];
const IDLE_CYCLE_MS = 8200;
const RESULTS_FLYBY_MS = 24000;
const TYPING_PAUSE_MS = 1100;
const SIDEBAR_W = 208;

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

function readCssVar(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const val = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return val || fallback;
}

function cubicBezier(
  p0: Pt,
  p1: Pt,
  p2: Pt,
  p3: Pt,
  u: number
): { x: number; y: number; dx: number; dy: number } {
  const t = clamp(u, 0, 1);
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;

  const x =
    mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x;
  const y =
    mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y;

  const dx =
    3 * mt2 * (p1.x - p0.x) +
    6 * mt * t * (p2.x - p1.x) +
    3 * t2 * (p3.x - p2.x);
  const dy =
    3 * mt2 * (p1.y - p0.y) +
    6 * mt * t * (p2.y - p1.y) +
    3 * t2 * (p3.y - p2.y);

  return { x, y, dx, dy };
}

function computeFlightPath(
  corner: PerchCorner,
  width: number,
  height: number
): { p0: Pt; p1: Pt; p2: Pt; p3: Pt } {
  const halfArtX = Math.min(250, Math.max(165, (width - SIDEBAR_W) * 0.21));
  const leftEdge = Math.min(width * 0.32, SIDEBAR_W + halfArtX);
  const rightEdge = Math.max(leftEdge + 120, width - halfArtX);
  const topY = Math.max(175, height * 0.25);
  const bottomY = Math.max(topY + 120, height - 185);

  if (corner === "bottom-right") {
    return {
      p0: { x: rightEdge, y: bottomY },
      p1: { x: rightEdge - (rightEdge - leftEdge) * 0.26, y: height * 0.32 },
      p2: { x: leftEdge + (rightEdge - leftEdge) * 0.28, y: height * 0.12 },
      p3: { x: SIDEBAR_W + 90, y: Math.max(75, height * 0.15) },
    };
  }
  if (corner === "bottom-left") {
    return {
      p0: { x: leftEdge, y: bottomY },
      p1: { x: leftEdge + (rightEdge - leftEdge) * 0.26, y: height * 0.32 },
      p2: { x: rightEdge - (rightEdge - leftEdge) * 0.28, y: height * 0.12 },
      p3: { x: width - 90, y: Math.max(75, height * 0.15) },
    };
  }
  return {
    p0: { x: rightEdge, y: topY },
    p1: { x: rightEdge - (rightEdge - leftEdge) * 0.3, y: height * 0.18 },
    p2: { x: leftEdge + (rightEdge - leftEdge) * 0.26, y: height * 0.54 },
    p3: { x: SIDEBAR_W + 100, y: height - 95 },
  };
}

/**
 * Photorealistic Unicode Braille Harpy Eagle engine with fluid 60fps continuous motion:
 * - Preserves the exact high-detail photorealistic Braille Harpy poses from the reference photos.
 * - Eliminates stiff 2-frame snapping via continuous per-frame wing-wave vertex flex,
 *   smooth crossfade takeoff morph, cubic Bézier soaring, damped banking, and silky Braille wave dissolve.
 */
export class HarpyEngine {
  private poses: Record<HarpyPose, RasterizedPose>;
  private cellW = 6.6;
  private cellH = 12.2;
  private fontPx = 11;

  private lastCorner: PerchCorner | null = null;
  private cycle: CycleState | null = null;
  private nextCycleAt = 0;
  private lastKeyAt = 0;
  private headLeanSpring = 0;

  private looseParticles: LooseParticle[] = [];
  private dissolveCells: DissolveCell[] = [];

  private protectedRects: Rect[] = [];
  private lastRectScanAt = 0;

  private dimColor = "#a89878";
  private fgColor = "#e8dcc4";
  private accentColor = "#ffb000";

  constructor() {
    this.poses = buildAllHarpyPoses();
  }

  public notifyKeyDown(now: number) {
    this.lastKeyAt = now;
  }

  public refreshMetrics(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number
  ) {
    this.dimColor = readCssVar("--dim", "#a89878");
    this.fgColor = readCssVar("--fg", "#e8dcc4");
    this.accentColor = readCssVar("--accent", "#ffb000");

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

  /** Smooth edge falloff into 0.25x alpha over protected UI rects */
  private protectionFactor(x: number, y: number): number {
    let minF = 1;
    for (const r of this.protectedRects) {
      const dx = Math.max(r.left - x, 0, x - r.right);
      const dy = Math.max(r.top - y, 0, y - r.bottom);
      const dist = Math.hypot(dx, dy);
      if (dist <= 0) return 0.25;
      if (dist < 42) {
        const f = 0.25 + (dist / 42) * 0.75;
        if (f < minF) minF = f;
      }
    }
    return minF;
  }

  private pickNextCorner(): PerchCorner {
    const candidates = CORNERS.filter((c) => c !== this.lastCorner);
    const picked = candidates[Math.floor(Math.random() * candidates.length)];
    this.lastCorner = picked;
    return picked;
  }

  private startCycle(
    now: number,
    width: number,
    height: number,
    hasResults: boolean
  ) {
    const corner = this.pickNextCorner();
    const { p0, p1, p2, p3 } = computeFlightPath(corner, width, height);
    this.dissolveCells = [];
    this.cycle = {
      mode: hasResults ? "flyby" : "full",
      startedAt: now,
      corner,
      p0,
      p1,
      p2,
      p3,
      flapPhase: 0,
      currentTilt: 0,
      dissolveStarted: false,
      lastTrailAt: now,
      lastFeatherAt: now,
    };
  }

  /**
   * Computes continuous organic displacement (wing-flap wave, crest wind sway, head lean)
   * directly on each Braille cell so the photorealistic Harpy moves fluidly at 60fps.
   */
  private computeCellPosition(
    nx: number,
    ny: number,
    totalW: number,
    totalH: number,
    opts: PoseDrawOpts
  ): { rx: number; ry: number } {
    let lx = (opts.flipX ? -nx : nx) * totalW;
    let ly = ny * totalH;

    // Continuous sinusoidal wing-flap wave with phase-lagged wingtip whip
    if (opts.wingFlapAmp && opts.wingFlapPhase !== undefined) {
      // Body center in fly_side is around nx ≈ +0.06, ny ≈ +0.18
      const distFromBody = Math.abs(nx - 0.06);
      const wingMask = clamp((0.26 - ny) / 0.36, 0, 1);
      if (wingMask > 0 && distFromBody > 0.06) {
        const normDist = clamp((distFromBody - 0.06) / 0.44, 0, 1);
        const phaseLag = normDist * 1.45; // smooth whip from shoulder -> primary wingtips!
        const wave = Math.sin(opts.wingFlapPhase - phaseLag);
        const flex = normDist * normDist * wingMask;
        ly += wave * flex * 54 * opts.scale * opts.wingFlapAmp;
        // Subtle horizontal tuck on downstroke for authentic wing foreshortening
        const tuckSign = opts.flipX ? 1 : -1;
        lx +=
          Math.sign(nx - 0.06) *
          tuckSign *
          (1 - Math.abs(wave)) *
          flex *
          10 *
          opts.scale *
          opts.wingFlapAmp;
      }
    }

    // Gentle wind sway on perched crown crest + damped head lean when typing
    if (opts.crestSwayPhase !== undefined && ny < -0.16) {
      const topMask = clamp((-0.16 - ny) / 0.34, 0, 1);
      const sway =
        Math.sin(opts.crestSwayPhase + nx * 4) * topMask * topMask * 3.2;
      lx += sway;
      if (opts.headLean) {
        lx += (opts.flipX ? 1 : -1) * opts.headLean * topMask * 4.5;
        ly += opts.headLean * topMask * 1.5;
      }
    }

    const cosT = Math.cos(opts.tiltRad);
    const sinT = Math.sin(opts.tiltRad);
    return {
      rx: lx * cosT - ly * sinT,
      ry: lx * sinT + ly * cosT,
    };
  }

  private spawnDissolveFromPose(
    pose: RasterizedPose,
    opts: PoseDrawOpts,
    dirX: number,
    dirY: number,
    now: number
  ) {
    const mag = Math.hypot(dirX, dirY) || 1;
    const ux = dirX / mag;
    const uy = dirY / mag;

    const totalW = pose.cols * this.cellW * opts.scale;
    const totalH = pose.rows * this.cellH * opts.scale;

    const raw: { ch: string; x: number; y: number; along: number }[] = [];
    let minAlong = Infinity;
    let maxAlong = -Infinity;

    for (const cell of pose.cells) {
      const { rx, ry } = this.computeCellPosition(
        cell.nx,
        cell.ny,
        totalW,
        totalH,
        opts
      );
      const wx = opts.cx + rx;
      const wy = opts.cy + ry;
      const along = rx * ux + ry * uy;
      if (along < minAlong) minAlong = along;
      if (along > maxAlong) maxAlong = along;
      raw.push({
        ch: opts.flipX ? mirrorBrailleChar(cell.ch) : cell.ch,
        x: wx,
        y: wy,
        along,
      });
    }

    const span = Math.max(1, maxAlong - minAlong);
    this.dissolveCells = raw.map((item) => {
      const wave = (item.along - minAlong) / span; // 0 at tail -> 1 at head
      return {
        ch: item.ch,
        x: item.x,
        y: item.y,
        vx: -ux * (10 + Math.random() * 20) + (Math.random() - 0.5) * 10,
        vy: -uy * (10 + Math.random() * 18) - Math.random() * 6,
        delay: now + wave * 240 + Math.random() * 210,
        state: "waiting",
        t: 0,
        lifeMs: 560 + Math.random() * 180,
        baseAlpha: opts.baseAlpha,
        spark: Math.random() < 0.14,
      };
    });
  }

  private drawPoseCells(
    ctx: CanvasRenderingContext2D,
    pose: RasterizedPose,
    opts: PoseDrawOpts
  ) {
    if (opts.baseAlpha <= 0.004) return;

    const totalW = pose.cols * this.cellW * opts.scale;
    const totalH = pose.rows * this.cellH * opts.scale;
    const fontSize = Math.max(6, Math.round(this.fontPx * opts.scale));

    ctx.save();
    ctx.font = `${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (const cell of pose.cells) {
      let glyph = opts.flipX ? mirrorBrailleChar(cell.ch) : cell.ch;
      let cellAlpha = opts.baseAlpha * (0.7 + cell.bright * 0.3);
      let useAccent = false;
      let matLiftY = 0;

      if (opts.materializeAgeMs !== null) {
        const startAt = cell.seed * 480;
        if (opts.materializeAgeMs < startAt) continue;
        const progress = clamp((opts.materializeAgeMs - startAt) / 460, 0, 1);
        const eased = easeOutCubic(progress);
        matLiftY = (1 - eased) * 7;
        if (progress < 0.9) {
          const rampIdx = Math.min(
            MATERIALIZE_RAMP.length - 1,
            Math.floor(eased * MATERIALIZE_RAMP.length)
          );
          glyph = MATERIALIZE_RAMP[rampIdx];
          cellAlpha *= eased;
          useAccent = progress < 0.32 && cell.seed > 0.85;
        }
      }

      const { rx, ry } = this.computeCellPosition(
        cell.nx,
        cell.ny,
        totalW,
        totalH,
        opts
      );
      const wx = opts.cx + rx;
      const wy = opts.cy + ry + matLiftY;

      const mask = this.protectionFactor(wx, wy);
      const finalAlpha = cellAlpha * mask;
      if (finalAlpha < 0.008) continue;

      ctx.fillStyle = useAccent
        ? this.accentColor
        : cell.bright > 0.68
          ? this.fgColor
          : this.dimColor;
      ctx.globalAlpha = finalAlpha;
      ctx.fillText(glyph, wx, wy);
    }

    ctx.restore();
  }

  private updateAndDrawDissolve(
    ctx: CanvasRenderingContext2D,
    now: number,
    dt: number
  ) {
    if (this.dissolveCells.length === 0) return;
    const dtSec = Math.min(dt, 50) / 1000;
    const fontSize = Math.max(7, Math.round(this.fontPx * 0.58));

    ctx.save();
    ctx.font = `${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    let aliveCount = 0;
    for (const c of this.dissolveCells) {
      if (c.state === "dead") continue;

      if (c.state === "waiting") {
        if (now >= c.delay) {
          c.state = "dying";
          c.t = 0;
        } else {
          const alpha = c.baseAlpha * this.protectionFactor(c.x, c.y);
          if (alpha > 0.008) {
            ctx.fillStyle = this.dimColor;
            ctx.globalAlpha = alpha;
            ctx.fillText(c.ch, c.x, c.y);
          }
          aliveCount++;
          continue;
        }
      }

      c.t += dt;
      const k = clamp(c.t / c.lifeMs, 0, 1);
      if (k >= 1) {
        c.state = "dead";
        continue;
      }

      c.x += c.vx * dtSec + Math.sin(c.t * 0.007) * 7 * dtSec;
      c.y += c.vy * dtSec;
      c.vy += 19 * dtSec;

      const rampIdx = Math.min(
        DISSOLVE_RAMP.length - 1,
        Math.floor(k * (DISSOLVE_RAMP.length - 1))
      );
      const glyph = DISSOLVE_RAMP[rampIdx];
      const alpha =
        (1 - easeOutCubic(k)) *
        c.baseAlpha *
        1.15 *
        this.protectionFactor(c.x, c.y);
      if (glyph !== " " && alpha > 0.008) {
        const sparkNow = c.spark && k < 0.38;
        ctx.fillStyle = sparkNow ? this.accentColor : this.dimColor;
        ctx.globalAlpha = sparkNow ? Math.min(0.42, alpha * 1.8) : alpha;
        ctx.fillText(glyph, c.x, c.y);
      }
      aliveCount++;
    }

    ctx.restore();
    if (aliveCount === 0) {
      this.dissolveCells = [];
    }
  }

  private updateAndDrawLooseParticles(
    ctx: CanvasRenderingContext2D,
    now: number,
    dt: number
  ) {
    if (this.looseParticles.length === 0) return;
    const dtSec = Math.min(dt, 50) / 1000;

    ctx.save();
    ctx.font = `${this.fontPx}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const alive: LooseParticle[] = [];
    for (const p of this.looseParticles) {
      const age = now - p.bornAt;
      if (age >= p.lifeMs) continue;

      const k = age / p.lifeMs;
      p.x += p.vx * dtSec + Math.sin(age * 0.006) * 7 * dtSec;
      p.y += p.vy * dtSec;
      p.vy += 11 * dtSec;

      const alpha = (1 - k) * p.alpha * this.protectionFactor(p.x, p.y);
      if (alpha > 0.008) {
        ctx.fillStyle = p.accent ? this.accentColor : this.dimColor;
        ctx.globalAlpha = alpha;
        ctx.fillText(p.ch, p.x, p.y);
      }
      alive.push(p);
    }
    ctx.restore();
    this.looseParticles = alive;
  }

  public draw(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    now: number,
    dt: number,
    hasResults: boolean,
    reducedMotion: boolean
  ) {
    if (now - this.lastRectScanAt > 650) {
      this.scanProtectedRects(now);
    }

    // Reduced-motion mode: static perched photorealistic Braille Harpy at 0.10
    if (reducedMotion) {
      if (!hasResults) {
        const { p0 } = computeFlightPath("bottom-right", width, height);
        this.drawPoseCells(ctx, this.poses.perch, {
          cx: p0.x,
          cy: p0.y,
          scale: 1,
          tiltRad: 0,
          flipX: false,
          baseAlpha: 0.1,
          materializeAgeMs: null,
        });
      }
      return;
    }

    const dtSec = Math.min(dt, 50) / 1000;
    const leanTarget = now - this.lastKeyAt < 1400 ? 1 : 0;
    this.headLeanSpring +=
      (leanTarget - this.headLeanSpring) * (1 - Math.exp(-dtSec * 6));

    if (this.nextCycleAt === 0) {
      this.nextCycleAt = now + (hasResults ? 6000 : 1000);
    }

    if (
      !this.cycle &&
      this.dissolveCells.length === 0 &&
      now >= this.nextCycleAt
    ) {
      const recentlyTyped = now - this.lastKeyAt <= TYPING_PAUSE_MS;
      if (recentlyTyped) {
        this.nextCycleAt = now + 1500;
      } else {
        this.startCycle(now, width, height, hasResults);
      }
    }

    if (this.cycle) {
      const c = this.cycle;
      const age = now - c.startedAt;

      if (c.mode === "flyby") {
        // Subtle 24s fluid Braille soaring flyby when results are visible (0.06)
        const flyDur = 2600;
        if (age < flyDur) {
          c.flapPhase += dtSec * 6.4;
          const u = easeInOutCubic(age / flyDur);
          const pos = cubicBezier(c.p0, c.p1, c.p2, c.p3, u);
          const scale = 0.72 - 0.35 * u;
          const flipX = pos.dx < 0;
          const targetTilt =
            clamp(Math.atan2(pos.dy, Math.abs(pos.dx)) * 0.34, -0.25, 0.25) *
            (flipX ? -1 : 1);
          c.currentTilt +=
            (targetTilt - c.currentTilt) * (1 - Math.exp(-dtSec * 8));
          const bobY = -Math.sin(c.flapPhase) * 4 * scale;
          const fade = Math.sin(clamp(age / flyDur, 0, 1) * Math.PI);

          this.drawPoseCells(ctx, this.poses.fly_side, {
            cx: pos.x,
            cy: pos.y + bobY,
            scale,
            tiltRad: c.currentTilt,
            flipX,
            baseAlpha: 0.065 * fade,
            materializeAgeMs: null,
            wingFlapPhase: c.flapPhase,
            wingFlapAmp: 0.9,
          });
        } else {
          this.cycle = null;
          this.nextCycleAt = now + RESULTS_FLYBY_MS;
        }
      } else {
        // Full 8.2s silky cycle using the real photorealistic Braille Harpy
        const perchFlipX = c.corner === "bottom-left";
        const crestWave = age * 0.0028;

        if (age < 1000) {
          // 0.0–1.0s: Smooth upward-floating Braille materialization
          this.drawPoseCells(ctx, this.poses.perch, {
            cx: c.p0.x,
            cy: c.p0.y,
            scale: 1,
            tiltRad: 0,
            flipX: perchFlipX,
            baseAlpha: 0.16,
            materializeAgeMs: age,
            crestSwayPhase: crestWave,
            headLean: this.headLeanSpring,
          });
        } else if (age < 3200) {
          // 1.0–3.2s: Organic breathing + gentle crest sway + smooth blink
          const breathY = Math.sin((age - 1000) * 0.0024) * 2.4;
          const isBlink = age >= 1950 && age < 2130;
          this.drawPoseCells(
            ctx,
            isBlink ? this.poses.perch_blink : this.poses.perch,
            {
              cx: c.p0.x,
              cy: c.p0.y + breathY,
              scale: 1,
              tiltRad: 0,
              flipX: perchFlipX,
              baseAlpha: 0.16,
              materializeAgeMs: null,
              crestSwayPhase: crestWave,
              headLean: this.headLeanSpring,
            }
          );
        } else if (age < 4050) {
          // 3.2–4.05s: Seamless crossfade takeoff + continuous real-time wing-wave flex!
          const k = clamp((age - 3200) / 850, 0, 1);
          const blend = easeInOutCubic(k);
          c.flapPhase += dtSec * 8.2;

          const startDir = cubicBezier(c.p0, c.p1, c.p2, c.p3, 0.02);
          const launchFlipX = startDir.dx < 0;
          const liftY = -blend * 26;

          // Fade out perched pose smoothly while soaring pose fades in & beats wings continuously
          if (blend < 0.92) {
            this.drawPoseCells(ctx, this.poses.perch, {
              cx: c.p0.x,
              cy: c.p0.y + liftY * 0.35,
              scale: 1 + blend * 0.04,
              tiltRad: 0,
              flipX: perchFlipX,
              baseAlpha: 0.16 * (1 - blend),
              materializeAgeMs: null,
              crestSwayPhase: crestWave,
            });
          }

          if (blend > 0.08) {
            this.drawPoseCells(ctx, this.poses.fly_side, {
              cx: c.p0.x,
              cy: c.p0.y + liftY,
              scale: 0.88 + blend * 0.12,
              tiltRad: 0,
              flipX: launchFlipX,
              baseAlpha: 0.2 * blend,
              materializeAgeMs: null,
              wingFlapPhase: c.flapPhase,
              wingFlapAmp: 0.45 + blend * 0.75,
            });
          }

          if (now - c.lastFeatherAt >= 95 && this.looseParticles.length < 44) {
            c.lastFeatherAt = now;
            const chars = ["⠁", "⠄", "·"];
            this.looseParticles.push({
              x: c.p0.x + (Math.random() - 0.5) * 145,
              y: c.p0.y + (Math.random() - 0.5) * 50,
              vx: (Math.random() - 0.5) * 18,
              vy: 14 + Math.random() * 14,
              ch: chars[Math.floor(Math.random() * chars.length)],
              bornAt: now,
              lifeMs: 1100 + Math.random() * 450,
              alpha: 0.18,
              accent: Math.random() < 0.18,
            });
          }
        } else if (age < 6300) {
          // 4.05–6.3s: Silky 60fps cubic Bézier soaring with live continuous wing-wave flex
          c.flapPhase += dtSec * 7.2;
          const rawU = clamp((age - 4050) / 2250, 0, 1);
          const u = easeInOutCubic(rawU);
          const pos = cubicBezier(c.p0, c.p1, c.p2, c.p3, u);
          const scale = 1 - 0.64 * u; // 1.0 -> 0.36
          const flipX = pos.dx < 0;
          const targetTilt =
            clamp(Math.atan2(pos.dy, Math.abs(pos.dx)) * 0.38, -0.3, 0.3) *
            (flipX ? -1 : 1);
          c.currentTilt +=
            (targetTilt - c.currentTilt) * (1 - Math.exp(-dtSec * 8));

          const bobY = -Math.sin(c.flapPhase) * 4.5 * scale;
          const flightOpts: PoseDrawOpts = {
            cx: pos.x,
            cy: pos.y - 26 * (1 - u) + bobY,
            scale,
            tiltRad: c.currentTilt,
            flipX,
            baseAlpha: 0.21,
            materializeAgeMs: null,
            wingFlapPhase: c.flapPhase,
            wingFlapAmp: 1.0,
          };

          this.drawPoseCells(ctx, this.poses.fly_side, flightOpts);

          // Continuous subtle Braille dot wake behind the soaring wings
          if (now - c.lastTrailAt >= 42 && this.looseParticles.length < 72) {
            c.lastTrailAt = now;
            const wakeChars = ["⠁", "⠄", "·", "⣀"];
            this.looseParticles.push({
              x: flightOpts.cx + (Math.random() - 0.5) * 65 * scale,
              y: flightOpts.cy + (Math.random() - 0.5) * 32 * scale,
              vx: -Math.sign(pos.dx || 1) * (10 + Math.random() * 14),
              vy: 9 + Math.random() * 12,
              ch: wakeChars[Math.floor(Math.random() * wakeChars.length)],
              bornAt: now,
              lifeMs: 850 + Math.random() * 350,
              alpha: 0.17 * (0.45 + 0.55 * scale),
              accent: Math.random() < 0.14,
            });
          }
        } else if (!c.dissolveStarted) {
          // 6.3–7.1s: Tail-to-head Braille wave dissolution directly from live wing state!
          c.dissolveStarted = true;
          const pos = cubicBezier(c.p0, c.p1, c.p2, c.p3, 1);
          const flipX = pos.dx < 0;
          this.spawnDissolveFromPose(
            this.poses.fly_side,
            {
              cx: pos.x,
              cy: pos.y,
              scale: 0.36,
              tiltRad: c.currentTilt,
              flipX,
              baseAlpha: 0.21,
              materializeAgeMs: null,
              wingFlapPhase: c.flapPhase,
              wingFlapAmp: 1.0,
            },
            pos.dx,
            pos.dy,
            now
          );
          this.cycle = null;
          this.nextCycleAt = hasResults
            ? now + RESULTS_FLYBY_MS
            : Math.max(now + 1100, c.startedAt + IDLE_CYCLE_MS);
        }
      }
    }

    this.updateAndDrawDissolve(ctx, now, dt);
    this.updateAndDrawLooseParticles(ctx, now, dt);
  }
}
