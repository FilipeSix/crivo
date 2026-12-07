import {
  buildAllHarpyPoses,
  DISSOLVE_RAMP,
  MATERIALIZE_RAMP,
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
  baseAlpha: number;
  spark: boolean;
}

interface CycleState {
  mode: "full" | "flyby";
  startedAt: number;
  corner: PerchCorner;
  p0: { x: number; y: number };
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  dissolveStarted: boolean;
  lastTrailAt: number;
  lastFeatherAt: number;
}

const CORNERS: PerchCorner[] = ["bottom-right", "bottom-left", "top-right"];
const IDLE_CYCLE_MS = 8000;
const RESULTS_FLYBY_MS = 24000;
const TYPING_PAUSE_MS = 1100;
const SIDEBAR_W = 208;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function readCssVar(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const val = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return val || fallback;
}

function bezierPoint(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  u: number
): { x: number; y: number; dx: number; dy: number } {
  const inv = 1 - u;
  const x = inv * inv * p0.x + 2 * inv * u * p1.x + u * u * p2.x;
  const y = inv * inv * p0.y + 2 * inv * u * p1.y + u * u * p2.y;
  const dx = 2 * inv * (p1.x - p0.x) + 2 * u * (p2.x - p1.x);
  const dy = 2 * inv * (p1.y - p0.y) + 2 * u * (p2.y - p1.y);
  return { x, y, dx, dy };
}

function computeFlightPath(
  corner: PerchCorner,
  width: number,
  height: number
): {
  p0: { x: number; y: number };
  p1: { x: number; y: number };
  p2: { x: number; y: number };
} {
  const halfArtX = Math.min(255, Math.max(165, (width - SIDEBAR_W) * 0.22));
  const leftEdge = Math.min(width * 0.32, SIDEBAR_W + halfArtX);
  const rightEdge = Math.max(leftEdge + 120, width - halfArtX);
  const topY = Math.max(175, height * 0.25);
  const bottomY = Math.max(topY + 120, height - 185);

  if (corner === "bottom-right") {
    return {
      p0: { x: rightEdge, y: bottomY },
      p1: { x: (leftEdge + rightEdge) * 0.52, y: height * 0.14 },
      p2: { x: SIDEBAR_W + 90, y: Math.max(70, height * 0.14) },
    };
  }
  if (corner === "bottom-left") {
    return {
      p0: { x: leftEdge, y: bottomY },
      p1: { x: (leftEdge + rightEdge) * 0.48, y: height * 0.14 },
      p2: { x: width - 90, y: Math.max(70, height * 0.14) },
    };
  }
  // top-right -> bottom-left swoop
  return {
    p0: { x: rightEdge, y: topY },
    p1: { x: (leftEdge + rightEdge) * 0.5, y: height * 0.36 },
    p2: { x: SIDEBAR_W + 100, y: height - 90 },
  };
}

/**
 * Stateful Harpy Eagle animation engine drawn onto the shared 30fps AmbientCanvas.
 * Handles:
 * - Pose rasterization cache sized to the viewport (60-76 cols x 28-34 rows)
 * - 8s cycle: materialize -> perch (breathe + blink + look) -> wing-flap -> Bézier flight -> wave dissolve
 * - 24s subtle flyby when search results are visible
 * - Protection mask (0.25x alpha over search box, title, and result list)
 * - Pause-new-cycles while typing
 * - Static perched harpy (opacity 0.10) under prefers-reduced-motion
 */
export class HarpyEngine {
  private poses: Record<HarpyPose, RasterizedPose> | null = null;
  private gridCols = 68;
  private gridRows = 32;
  private cellW = 7.4;
  private cellH = 12.6;
  private fontPx = 12;

  private lastCorner: PerchCorner | null = null;
  private cycle: CycleState | null = null;
  private nextCycleAt = 0;
  private lastKeyAt = 0;

  private looseParticles: LooseParticle[] = [];
  private dissolveCells: DissolveCell[] = [];

  private protectedRects: Rect[] = [];
  private lastRectScanAt = 0;

  private dimColor = "#a89878";
  private fgColor = "#e8dcc4";
  private accentColor = "#ffb000";

  constructor() {
    this.poses = buildAllHarpyPoses(this.gridCols, this.gridRows);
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

    // Scale grid cleanly for viewport size (~60-76 cols x 28-34 rows)
    const availW = Math.max(400, width - SIDEBAR_W);
    const targetCols = clamp(Math.round(availW / 18), 60, 76);
    const targetRows = clamp(Math.round(height / 24), 28, 34);

    this.fontPx = availW < 760 ? 10 : 12;
    ctx.save();
    ctx.font = `${this.fontPx}px "JetBrains Mono", ui-monospace, monospace`;
    const measured = ctx.measureText("█").width;
    ctx.restore();

    this.cellW = measured > 0 ? measured : this.fontPx * 0.62;
    this.cellH = this.fontPx * 1.06;

    if (
      !this.poses ||
      targetCols !== this.gridCols ||
      targetRows !== this.gridRows
    ) {
      this.gridCols = targetCols;
      this.gridRows = targetRows;
      this.poses = buildAllHarpyPoses(this.gridCols, this.gridRows);
    }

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
          left: r.left - 12,
          right: r.right + 12,
          top: r.top - 10,
          bottom: r.bottom + 10,
        });
      }
    });
    this.protectedRects = rects;
  }

  private protectionFactor(x: number, y: number): number {
    for (const r of this.protectedRects) {
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
        return 0.25;
      }
    }
    return 1;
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
    const { p0, p1, p2 } = computeFlightPath(corner, width, height);
    this.dissolveCells = [];
    this.cycle = {
      mode: hasResults ? "flyby" : "full",
      startedAt: now,
      corner,
      p0,
      p1,
      p2,
      dissolveStarted: false,
      lastTrailAt: now,
      lastFeatherAt: now,
    };
  }

  private spawnDissolveFromPose(
    pose: RasterizedPose,
    cx: number,
    cy: number,
    scale: number,
    tiltRad: number,
    flipX: boolean,
    dirX: number,
    dirY: number,
    baseAlpha: number,
    now: number
  ) {
    const mag = Math.hypot(dirX, dirY) || 1;
    const ux = dirX / mag;
    const uy = dirY / mag;

    const totalW = pose.cols * this.cellW * scale;
    const totalH = pose.rows * this.cellH * scale;
    const cosT = Math.cos(tiltRad);
    const sinT = Math.sin(tiltRad);

    // Compute projected coordinates along flight direction so tail dissolves first
    const raw: {
      ch: string;
      x: number;
      y: number;
      along: number;
    }[] = [];
    let minAlong = Infinity;
    let maxAlong = -Infinity;

    for (const cell of pose.cells) {
      const lx = (flipX ? -cell.nx : cell.nx) * totalW;
      const ly = cell.ny * totalH;
      const rx = lx * cosT - ly * sinT;
      const ry = lx * sinT + ly * cosT;
      const wx = cx + rx;
      const wy = cy + ry;
      const along = rx * ux + ry * uy;
      if (along < minAlong) minAlong = along;
      if (along > maxAlong) maxAlong = along;
      raw.push({ ch: cell.ch, x: wx, y: wy, along });
    }

    const span = Math.max(1, maxAlong - minAlong);
    this.dissolveCells = raw.map((item) => {
      // Normalized 0 at tail -> 1 at head so dissolution wave flows tail -> head
      const wave = (item.along - minAlong) / span;
      return {
        ch: item.ch,
        x: item.x,
        y: item.y,
        vx: -ux * (8 + Math.random() * 18) + (Math.random() - 0.5) * 10,
        vy: -uy * (8 + Math.random() * 18) - Math.random() * 6,
        delay: now + wave * 240 + Math.random() * 200,
        state: "waiting",
        t: 0,
        baseAlpha,
        spark: Math.random() < 0.13,
      };
    });
  }

  private drawPoseCells(
    ctx: CanvasRenderingContext2D,
    pose: RasterizedPose,
    cx: number,
    cy: number,
    scale: number,
    tiltRad: number,
    flipX: boolean,
    baseAlpha: number,
    materializeAgeMs: number | null
  ) {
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
      let glyph = cell.ch;
      let cellAlpha = baseAlpha * (0.72 + cell.bright * 0.28);
      let useAccent = false;

      if (materializeAgeMs !== null) {
        const startAt = cell.seed * 520;
        if (materializeAgeMs < startAt) continue;
        const progress = clamp((materializeAgeMs - startAt) / 380, 0, 1);
        if (progress < 0.92) {
          const rampIdx = Math.min(
            MATERIALIZE_RAMP.length - 1,
            Math.floor(progress * MATERIALIZE_RAMP.length)
          );
          glyph = MATERIALIZE_RAMP[rampIdx];
          cellAlpha *= 0.45 + progress * 0.55;
          useAccent = progress < 0.3 && cell.seed > 0.85;
        }
      }

      const lx = (flipX ? -cell.nx : cell.nx) * totalW;
      const ly = cell.ny * totalH;
      const wx = cx + (lx * cosT - ly * sinT);
      const wy = cy + (lx * sinT + ly * cosT);

      const mask = this.protectionFactor(wx, wy);
      const finalAlpha = cellAlpha * mask;
      if (finalAlpha < 0.008) continue;

      ctx.fillStyle = useAccent
        ? this.accentColor
        : cell.bright > 0.72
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
    const dtSec = Math.min(dt, 80) / 1000;
    const fontSize = Math.max(7, Math.round(this.fontPx * 0.55));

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
          // Still holding right before wave reaches this cell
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

      // Dying particle: drift + gentle gravity + ramp █ -> ▓ -> ▒ -> ░ -> · -> " "
      c.t += dt;
      const k = clamp(c.t / 600, 0, 1);
      if (k >= 1) {
        c.state = "dead";
        continue;
      }

      c.x += c.vx * dtSec;
      c.y += c.vy * dtSec;
      c.vy += 20 * dtSec;

      const rampIdx = Math.min(
        DISSOLVE_RAMP.length - 1,
        Math.floor(k * (DISSOLVE_RAMP.length - 1))
      );
      const glyph = DISSOLVE_RAMP[rampIdx];
      const alpha = (1 - k) * c.baseAlpha * 1.15 * this.protectionFactor(c.x, c.y);
      if (glyph !== " " && alpha > 0.008) {
        const sparkNow = c.spark && k < 0.35;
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
    const dtSec = Math.min(dt, 80) / 1000;

    ctx.save();
    ctx.font = `${this.fontPx}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const alive: LooseParticle[] = [];
    for (const p of this.looseParticles) {
      const age = now - p.bornAt;
      if (age >= p.lifeMs) continue;

      const k = age / p.lifeMs;
      p.x += p.vx * dtSec + Math.sin(age * 0.006) * 6 * dtSec;
      p.y += p.vy * dtSec;
      p.vy += 12 * dtSec;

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
    if (!this.poses) return;

    // Refresh protected layout rects occasionally (every ~650ms)
    if (now - this.lastRectScanAt > 650) {
      this.scanProtectedRects(now);
    }

    // Reduced-motion mode: static perched harpy at opacity 0.10 (hidden when results shown)
    if (reducedMotion) {
      if (!hasResults) {
        const { p0 } = computeFlightPath("bottom-right", width, height);
        this.drawPoseCells(
          ctx,
          this.poses.perch,
          p0.x,
          p0.y,
          1,
          0,
          false,
          0.1,
          null
        );
      }
      return;
    }

    // Schedule initial & subsequent cycles
    if (this.nextCycleAt === 0) {
      this.nextCycleAt = now + (hasResults ? 6000 : 1200);
    }

    // Start new cycle only if none running and user didn't type in the last ~1s
    if (!this.cycle && this.dissolveCells.length === 0 && now >= this.nextCycleAt) {
      const recentlyTyped = now - this.lastKeyAt <= TYPING_PAUSE_MS;
      if (recentlyTyped) {
        this.nextCycleAt = now + 1500;
      } else {
        this.startCycle(now, width, height, hasResults);
      }
    }

    // Render active cycle
    if (this.cycle) {
      const c = this.cycle;
      const age = now - c.startedAt;

      if (c.mode === "flyby") {
        // Subtle 24s flyby when results are visible (opacity 0.06)
        const flyDuration = 2200;
        if (age < flyDuration) {
          const u = clamp(age / flyDuration, 0, 1);
          const pos = bezierPoint(c.p0, c.p1, c.p2, u);
          const scale = 0.72 - 0.35 * u;
          const flipX = pos.dx < 0;
          const rawAngle = Math.atan2(pos.dy, Math.abs(pos.dx));
          const tilt = clamp(rawAngle * 0.35, -0.25, 0.25) * (flipX ? -1 : 1);
          const pose =
            Math.floor(age / 260) % 2 === 0
              ? this.poses.fly_side
              : this.poses.fly_side_glide;
          this.drawPoseCells(
            ctx,
            pose,
            pos.x,
            pos.y,
            scale,
            tilt,
            flipX,
            0.06,
            null
          );
        } else if (!c.dissolveStarted) {
          c.dissolveStarted = true;
          const pos = bezierPoint(c.p0, c.p1, c.p2, 1);
          this.spawnDissolveFromPose(
            this.poses.fly_side,
            pos.x,
            pos.y,
            0.37,
            0,
            pos.dx < 0,
            pos.dx,
            pos.dy,
            0.06,
            now
          );
          this.cycle = null;
          this.nextCycleAt = now + RESULTS_FLYBY_MS;
        }
      } else {
        // Full 8.0s cycle (Section 3.2)
        // drawPerchedHarpy faces left naturally: flip only when perched on bottom-left
        const perchFlipX = c.corner === "bottom-left";

        if (age < 900) {
          // 0.0–0.9s: Materialize cell-by-cell through · ░ ▒ ▓ █
          this.drawPoseCells(
            ctx,
            this.poses.perch,
            c.p0.x,
            c.p0.y,
            1,
            0,
            perchFlipX,
            0.16,
            age
          );
        } else if (age < 3200) {
          // 0.9–3.2s: Perched with gentle ±2px vertical breath, blink at ~2.0s
          const breathY = Math.sin((age - 900) * 0.0028) * 2;
          const isBlink = age >= 1950 && age < 2100;
          const isLooking = !isBlink && now - this.lastKeyAt < 1400;
          const pose = isBlink
            ? this.poses.perch_blink
            : isLooking
              ? this.poses.perch_look
              : this.poses.perch;
          this.drawPoseCells(
            ctx,
            pose,
            c.p0.x,
            c.p0.y + breathY,
            1,
            0,
            perchFlipX,
            0.16,
            null
          );
        } else if (age < 3900) {
          // 3.2–3.9s: Prepare — alternate wings_up / wings_down 2-3x + shed feathers
          const flapIdx = Math.floor((age - 3200) / 135);
          const pose =
            flapIdx % 2 === 0 ? this.poses.wings_up : this.poses.wings_down;
          const liftY = flapIdx % 2 === 0 ? -4 : -8;

          this.drawPoseCells(
            ctx,
            pose,
            c.p0.x,
            c.p0.y + liftY,
            1,
            0,
            !perchFlipX,
            0.18,
            null
          );

          if (now - c.lastFeatherAt >= 120 && this.looseParticles.length < 40) {
            c.lastFeatherAt = now;
            const featherChars = ["'", ",", "."];
            for (let k = 0; k < 2; k++) {
              this.looseParticles.push({
                x: c.p0.x + (Math.random() - 0.5) * 140,
                y: c.p0.y + (Math.random() - 0.5) * 45,
                vx: (Math.random() - 0.5) * 18,
                vy: 14 + Math.random() * 14,
                ch: featherChars[Math.floor(Math.random() * featherChars.length)],
                bornAt: now,
                lifeMs: 1100 + Math.random() * 500,
                alpha: 0.16,
                accent: Math.random() < 0.15,
              });
            }
          }
        } else if (age < 6000) {
          // 3.9–6.0s: Curved Bézier flight, scale 1 -> 0.35, banking tilt, wake trail
          const rawU = clamp((age - 3900) / 2100, 0, 1);
          // Smooth takeoff acceleration into sweeping glide
          const u = rawU * rawU * (3 - 2 * rawU);
          const pos = bezierPoint(c.p0, c.p1, c.p2, u);
          const scale = 1 - 0.65 * u; // 1.0 -> 0.35
          const flipX = pos.dx < 0;
          const rawAngle = Math.atan2(pos.dy, Math.abs(pos.dx));
          const tilt = clamp(rawAngle * 0.4, -0.32, 0.32) * (flipX ? -1 : 1);
          const pose =
            Math.floor((age - 3900) / 230) % 2 === 0
              ? this.poses.fly_side
              : this.poses.fly_side_glide;

          this.drawPoseCells(
            ctx,
            pose,
            pos.x,
            pos.y,
            scale,
            tilt,
            flipX,
            0.21,
            null
          );

          // Trailing wake particles falling behind the flight path
          if (now - c.lastTrailAt >= 55 && this.looseParticles.length < 70) {
            c.lastTrailAt = now;
            const wakeChars = ["·", ".", "░"];
            for (let k = 0; k < 2; k++) {
              this.looseParticles.push({
                x: pos.x + (Math.random() - 0.5) * 65 * scale,
                y: pos.y + (Math.random() - 0.5) * 30 * scale,
                vx: -Math.sign(pos.dx || 1) * (8 + Math.random() * 12),
                vy: 10 + Math.random() * 14,
                ch: wakeChars[Math.floor(Math.random() * wakeChars.length)],
                bornAt: now,
                lifeMs: 850 + Math.random() * 350,
                alpha: 0.16 * (0.5 + 0.5 * scale),
                accent: Math.random() < 0.12,
              });
            }
          }
        } else if (!c.dissolveStarted) {
          // 6.0–6.8s: Wave dissolution from tail to head + 13% accent sparks
          c.dissolveStarted = true;
          const pos = bezierPoint(c.p0, c.p1, c.p2, 1);
          const flipX = pos.dx < 0;
          const rawAngle = Math.atan2(pos.dy, Math.abs(pos.dx));
          const tilt = clamp(rawAngle * 0.4, -0.32, 0.32) * (flipX ? -1 : 1);
          this.spawnDissolveFromPose(
            this.poses.fly_side,
            pos.x,
            pos.y,
            0.35,
            tilt,
            flipX,
            pos.dx,
            pos.dy,
            0.19,
            now
          );
          this.cycle = null;
          // 6.8–8.0s rest: next cycle starts at startedAt + 8000ms (or 24s if results arrived)
          this.nextCycleAt = hasResults
            ? now + RESULTS_FLYBY_MS
            : Math.max(now + 1200, c.startedAt + IDLE_CYCLE_MS);
        }
      }
    }

    // Render ongoing dissolution cells & trailing feathers/wake
    this.updateAndDrawDissolve(ctx, now, dt);
    this.updateAndDrawLooseParticles(ctx, now, dt);
  }
}
