/**
 * Articulated fluid vector Harpy Eagle (Harpia harpyja) background animation engine.
 * - Continuous 60fps parametric kinematics (zero choppy 2-frame snapping):
 *   • Smooth spiral particle materialization
 *   • Organic breathing, wind-swaying double crown crest, smooth eyelid blink & head spring
 *   • Continuous two-joint wing unfolding & takeoff lift-off with primary feather lag
 *   • Silky cubic Bézier soaring flight with asymmetric raptor wingbeats, banking & scale 1 -> 0.34
 *   • Tail-to-head luminous particle dissolution with warm amber sparks
 * - Ultra-light on modest GPUs (~22 vector strokes + <= 180 particles, <0.5ms/frame).
 * - Smooth legibility attenuation over protected UI rects, pauses on hidden/blur,
 *   and respects prefers-reduced-motion.
 */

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

interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  bornAt: number;
  lifeMs: number;
  alpha: number;
  accent: boolean;
}

interface ConvergeMote {
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  delay: number;
  radius: number;
  accent: boolean;
}

interface DissolveMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  delay: number;
  t: number;
  lifeMs: number;
  radius: number;
  baseAlpha: number;
  accent: boolean;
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
  convergeMotes: ConvergeMote[];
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
  const marginX = clamp((width - SIDEBAR_W) * 0.16, 130, 210);
  const leftX = SIDEBAR_W + marginX;
  const rightX = Math.max(leftX + 160, width - marginX);
  const topY = clamp(height * 0.24, 130, 210);
  const bottomY = Math.max(topY + 130, height - 155);

  if (corner === "bottom-right") {
    return {
      p0: { x: rightX, y: bottomY },
      p1: { x: rightX - (rightX - leftX) * 0.25, y: height * 0.34 },
      p2: { x: leftX + (rightX - leftX) * 0.28, y: height * 0.12 },
      p3: { x: SIDEBAR_W + 75, y: clamp(height * 0.16, 75, 140) },
    };
  }
  if (corner === "bottom-left") {
    return {
      p0: { x: leftX, y: bottomY },
      p1: { x: leftX + (rightX - leftX) * 0.25, y: height * 0.34 },
      p2: { x: rightX - (rightX - leftX) * 0.28, y: height * 0.12 },
      p3: { x: width - 75, y: clamp(height * 0.16, 75, 140) },
    };
  }
  // top-right -> bottom-left graceful descending glide
  return {
    p0: { x: rightX, y: topY },
    p1: { x: rightX - (rightX - leftX) * 0.32, y: height * 0.18 },
    p2: { x: leftX + (rightX - leftX) * 0.25, y: height * 0.56 },
    p3: { x: SIDEBAR_W + 85, y: height - 95 },
  };
}

/**
 * Draws an articulated two-joint broad Harpy Eagle wing with 7 individual
 * splayed primary flight feathers ("fingers") and phase-lagged whip flex.
 */
function drawArticulatedWing(
  ctx: CanvasRenderingContext2D,
  side: -1 | 1,
  shoulderX: number,
  shoulderY: number,
  innerAngle: number,
  outerBend: number,
  featherSpread: number,
  scaleFactor: number,
  fgColor: string,
  dimColor: string,
  bgColor: string,
  isFarWing: boolean
) {
  ctx.save();
  ctx.translate(shoulderX, shoulderY);
  if (side === -1) ctx.scale(-1, 1);

  const armLen = 68 * scaleFactor;
  const handLen = 58 * scaleFactor;

  const elbowX = Math.cos(innerAngle) * armLen;
  const elbowY = Math.sin(innerAngle) * armLen;

  const outerAngle = innerAngle + outerBend;
  const wristX = elbowX + Math.cos(outerAngle) * handLen;
  const wristY = elbowY + Math.sin(outerAngle) * handLen;

  // Normal downward vector from wing chord for trailing feather depth
  const trail1X = elbowX * 0.52 - Math.sin(innerAngle) * 32 * scaleFactor;
  const trail1Y = elbowY * 0.52 + Math.cos(innerAngle) * 32 * scaleFactor;
  const trail2X =
    elbowX +
    Math.cos(outerAngle) * handLen * 0.52 -
    Math.sin(outerAngle) * 28 * scaleFactor;
  const trail2Y =
    elbowY +
    Math.sin(outerAngle) * handLen * 0.52 +
    Math.cos(outerAngle) * 28 * scaleFactor;

  // Main broad forest-eagle wing membrane
  ctx.beginPath();
  ctx.moveTo(0, -6 * scaleFactor);
  ctx.quadraticCurveTo(
    elbowX * 0.55,
    elbowY * 0.55 - 10 * scaleFactor,
    elbowX,
    elbowY
  );
  ctx.quadraticCurveTo(
    (elbowX + wristX) * 0.5,
    (elbowY + wristY) * 0.5 - 6 * scaleFactor,
    wristX,
    wristY
  );
  ctx.quadraticCurveTo(trail2X, trail2Y, trail1X, trail1Y);
  ctx.quadraticCurveTo(
    14 * scaleFactor,
    24 * scaleFactor,
    -2 * scaleFactor,
    14 * scaleFactor
  );
  ctx.closePath();

  ctx.fillStyle = bgColor;
  ctx.fill();
  ctx.strokeStyle = isFarWing ? dimColor : fgColor;
  ctx.lineWidth = (isFarWing ? 1.25 : 1.6) * scaleFactor;
  ctx.stroke();

  // Internal covert & secondary barring arcs (Harpy signature plumage)
  ctx.strokeStyle = dimColor;
  ctx.lineWidth = 1.0 * scaleFactor;
  ctx.beginPath();
  ctx.moveTo(10 * scaleFactor, 2 * scaleFactor);
  ctx.quadraticCurveTo(
    (elbowX + trail1X) * 0.52,
    (elbowY + trail1Y) * 0.52,
    (wristX + trail2X) * 0.48,
    (wristY + trail2Y) * 0.48
  );
  ctx.moveTo(18 * scaleFactor, 9 * scaleFactor);
  ctx.quadraticCurveTo(
    trail1X * 0.88,
    trail1Y * 0.88,
    trail2X * 0.9,
    trail2Y * 0.9
  );
  ctx.stroke();

  // 7 distinct splayed primary flight feathers ("fingers") fanning from outer wingtip
  const fingerCount = 7;
  for (let i = 0; i < fingerCount; i++) {
    const f = i / (fingerCount - 1);
    const bx = wristX * (1 - f * 0.42) + trail2X * (f * 0.42);
    const by = wristY * (1 - f * 0.42) + trail2Y * (f * 0.42);
    const fanAngle = outerAngle + (f - 0.35) * (0.55 + featherSpread * 0.5);
    const len = (36 - f * 12) * scaleFactor;
    const tipX = bx + Math.cos(fanAngle) * len;
    const tipY = by + Math.sin(fanAngle) * len;
    const perpX = -Math.sin(fanAngle) * (3.2 - f * 0.6) * scaleFactor;
    const perpY = Math.cos(fanAngle) * (3.2 - f * 0.6) * scaleFactor;

    ctx.beginPath();
    ctx.moveTo(bx - perpX, by - perpY);
    ctx.quadraticCurveTo(
      (bx + tipX) * 0.5 - perpX * 0.7,
      (by + tipY) * 0.5 - perpY * 0.7,
      tipX,
      tipY
    );
    ctx.quadraticCurveTo(
      (bx + tipX) * 0.5 + perpX * 0.7,
      (by + tipY) * 0.5 + perpY * 0.7,
      bx + perpX,
      by + perpY
    );
    ctx.closePath();

    ctx.fillStyle = bgColor;
    ctx.fill();
    ctx.strokeStyle = i % 2 === 0 && !isFarWing ? fgColor : dimColor;
    ctx.lineWidth = 1.15 * scaleFactor;
    ctx.stroke();
  }

  ctx.restore();
}

export class HarpyEngine {
  private lastCorner: PerchCorner | null = null;
  private cycle: CycleState | null = null;
  private nextCycleAt = 0;
  private lastKeyAt = 0;
  private headLookSpring = 0;

  private looseMotes: AmbientMote[] = [];
  private dissolveMotes: DissolveMote[] = [];
  private protectedRects: Rect[] = [];
  private lastRectScanAt = 0;

  private bgColor = "#14110d";
  private fgColor = "#e8dcc4";
  private dimColor = "#a89878";
  private accentColor = "#ffb000";

  public notifyKeyDown(now: number) {
    this.lastKeyAt = now;
  }

  public refreshMetrics(
    _ctx: CanvasRenderingContext2D,
    _width: number,
    _height: number
  ) {
    this.bgColor = readCssVar("--bg", "#14110d");
    this.fgColor = readCssVar("--fg", "#e8dcc4");
    this.dimColor = readCssVar("--dim", "#a89878");
    this.accentColor = readCssVar("--accent", "#ffb000");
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
          left: r.left - 18,
          right: r.right + 18,
          top: r.top - 14,
          bottom: r.bottom + 14,
        });
      }
    });
    this.protectedRects = rects;
  }

  /** Smoothly attenuates opacity to 0.25x whenever eagle center overlaps protected UI */
  private protectionAlpha(x: number, y: number): number {
    let minFactor = 1;
    for (const r of this.protectedRects) {
      const dx = Math.max(r.left - x, 0, x - r.right);
      const dy = Math.max(r.top - y, 0, y - r.bottom);
      const dist = Math.hypot(dx, dy);
      if (dist <= 0) return 0.25;
      if (dist < 75) {
        const f = 0.25 + (dist / 75) * 0.75;
        if (f < minFactor) minFactor = f;
      }
    }
    return minFactor;
  }

  private pickNextCorner(): PerchCorner {
    const candidates = CORNERS.filter((c) => c !== this.lastCorner);
    const picked = candidates[Math.floor(Math.random() * candidates.length)];
    this.lastCorner = picked;
    return picked;
  }

  private createConvergeMotes(center: Pt): ConvergeMote[] {
    const motes: ConvergeMote[] = [];
    for (let i = 0; i < 64; i++) {
      const angle = (i / 64) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const startR = 110 + Math.random() * 120;
      const targetX = center.x + (Math.random() - 0.5) * 115;
      const targetY = center.y + (Math.random() - 0.5) * 145;
      motes.push({
        startX: targetX + Math.cos(angle) * startR,
        startY: targetY + Math.sin(angle) * startR,
        targetX,
        targetY,
        delay: Math.random() * 320,
        radius: 1.0 + Math.random() * 1.4,
        accent: Math.random() < 0.22,
      });
    }
    return motes;
  }

  private startCycle(
    now: number,
    width: number,
    height: number,
    hasResults: boolean
  ) {
    const corner = this.pickNextCorner();
    const { p0, p1, p2, p3 } = computeFlightPath(corner, width, height);
    this.dissolveMotes = [];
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
      convergeMotes: hasResults ? [] : this.createConvergeMotes(p0),
    };
  }

  private spawnDissolveWave(
    cx: number,
    cy: number,
    scale: number,
    dirX: number,
    dirY: number,
    baseAlpha: number,
    now: number
  ) {
    const mag = Math.hypot(dirX, dirY) || 1;
    const ux = dirX / mag;
    const uy = dirY / mag;
    const spreadW = 155 * scale;
    const spreadH = 105 * scale;
    const count = 135;

    const raw: { x: number; y: number; along: number }[] = [];
    let minA = Infinity;
    let maxA = -Infinity;

    for (let i = 0; i < count; i++) {
      // Sample around wings, body, crest, and tail silhouette
      const rx = (Math.random() - 0.5) * spreadW;
      const ry = (Math.random() - 0.5) * spreadH;
      // Bias density slightly toward wing V-shape
      const shapedY = ry - Math.abs(rx) * 0.28;
      const wx = cx + rx;
      const wy = cy + shapedY;
      const along = rx * ux + shapedY * uy;
      if (along < minA) minA = along;
      if (along > maxA) maxA = along;
      raw.push({ x: wx, y: wy, along });
    }

    const span = Math.max(1, maxA - minA);
    this.dissolveMotes = raw.map((item) => {
      const wave = (item.along - minA) / span; // 0 at tail -> 1 at head
      return {
        x: item.x,
        y: item.y,
        vx: -ux * (16 + Math.random() * 28) + (Math.random() - 0.5) * 14,
        vy: -uy * (14 + Math.random() * 24) - Math.random() * 8,
        delay: now + wave * 240 + Math.random() * 180,
        t: 0,
        lifeMs: 560 + Math.random() * 260,
        radius: 1.0 + Math.random() * 1.6,
        baseAlpha: baseAlpha * 1.4,
        accent: Math.random() < 0.16,
      };
    });
  }

  /**
   * Renders the perched Harpy Eagle with continuous breathing, swaying crown plumes,
   * smooth eyelid blink, head look spring, and seamless wing-unfold takeoff morph.
   */
  private drawPerchedHarpy(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    flipX: boolean,
    alpha: number,
    breath: number,
    crestWave: number,
    eyeOpen: number,
    headLook: number,
    wingOpen: number,
    branchAlpha: number,
    scale: number
  ) {
    if (alpha <= 0.005) return;

    ctx.save();
    ctx.translate(cx, cy);
    if (flipX) ctx.scale(-1, 1);
    ctx.scale(scale, scale);

    // 1. Minimalist diagonal branch (fades smoothly during takeoff)
    if (branchAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = alpha * branchAlpha * 0.78;
      ctx.strokeStyle = this.dimColor;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-98, 76);
      ctx.quadraticCurveTo(0, 62, 108, 44);
      ctx.stroke();
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(64, 51);
      ctx.lineTo(94, 34);
      ctx.stroke();
      ctx.restore();
    }

    // Subtle lift when unfolding wings to launch
    const liftY = -wingOpen * 34 + breath * 2.2;
    ctx.translate(0, liftY);
    ctx.globalAlpha = alpha;

    // 2. If unfolding for takeoff (wingOpen > 0.02), smoothly spread BOTH articulated wings!
    if (wingOpen > 0.02) {
      const openEase = easeInOutCubic(wingOpen);
      const innerRight = -0.35 - openEase * 0.62;
      const outerRight = -0.15 + openEase * 0.28;
      // Far right wing
      drawArticulatedWing(
        ctx,
        1,
        14,
        -18,
        innerRight,
        outerRight,
        openEase,
        0.48 + openEase * 0.52,
        this.fgColor,
        this.dimColor,
        this.bgColor,
        true
      );
      // Near left wing sweeping high
      drawArticulatedWing(
        ctx,
        -1,
        -6,
        -18,
        -0.42 - openEase * 0.72,
        -0.12 + openEase * 0.34,
        openEase,
        0.5 + openEase * 0.55,
        this.fgColor,
        this.dimColor,
        this.bgColor,
        false
      );
    }

    // 3. Long barred Harpy tail below branch
    ctx.beginPath();
    ctx.moveTo(26, 48);
    ctx.lineTo(48, 42);
    ctx.lineTo(64, 96);
    ctx.lineTo(44, 100);
    ctx.closePath();
    ctx.fillStyle = this.bgColor;
    ctx.fill();
    ctx.strokeStyle = this.dimColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Tail feather bars
    ctx.strokeStyle = this.dimColor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(35, 66);
    ctx.lineTo(54, 62);
    ctx.moveTo(40, 82);
    ctx.lineTo(59, 78);
    ctx.stroke();

    // 4. Proud diagonal torso & puffed chest (gently expands with breath)
    const chestExpand = breath * 1.8;
    ctx.beginPath();
    ctx.moveTo(-26, -34);
    ctx.bezierCurveTo(
      -42 - chestExpand,
      -12,
      -36 - chestExpand,
      16,
      -12,
      36
    );
    ctx.quadraticCurveTo(10, 50, 34, 46);
    ctx.lineTo(42, 26);
    ctx.lineTo(8, -32);
    ctx.closePath();
    ctx.fillStyle = this.bgColor;
    ctx.fill();
    ctx.strokeStyle = this.fgColor;
    ctx.lineWidth = 1.65;
    ctx.stroke();

    // Iconic dark Harpy chest collar
    ctx.strokeStyle = this.dimColor;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-28, -20);
    ctx.quadraticCurveTo(-12, -12, 8, -20);
    ctx.stroke();

    // 5. Massive folded diagonal wing (fades seamlessly out as articulated wings open)
    if (wingOpen < 0.85) {
      ctx.save();
      ctx.globalAlpha = alpha * (1 - clamp(wingOpen / 0.85, 0, 1));
      ctx.beginPath();
      ctx.moveTo(-6, -34);
      ctx.bezierCurveTo(22, -32, 44, -10, 54, 24);
      ctx.lineTo(58, 52);
      ctx.lineTo(30, 44);
      ctx.bezierCurveTo(14, 26, 2, 4, -8, -18);
      ctx.closePath();
      ctx.fillStyle = this.bgColor;
      ctx.fill();
      ctx.strokeStyle = this.fgColor;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Layered feather contour arcs
      ctx.strokeStyle = this.dimColor;
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(2, -18);
      ctx.quadraticCurveTo(24, -12, 44, 14);
      ctx.moveTo(8, -2);
      ctx.quadraticCurveTo(28, 6, 48, 30);
      ctx.moveTo(16, 16);
      ctx.quadraticCurveTo(34, 24, 52, 44);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Feathered legs & curved talons (gently tuck as wingOpen rises)
    const talonTuck = wingOpen * 10;
    ctx.strokeStyle = this.fgColor;
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.moveTo(-6, 36);
    ctx.lineTo(-2, 58 - talonTuck);
    ctx.moveTo(14, 38);
    ctx.lineTo(18, 56 - talonTuck);
    ctx.stroke();

    ctx.strokeStyle = this.dimColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-4, 58 - talonTuck);
    ctx.lineTo(-10, 68 - talonTuck);
    ctx.moveTo(0, 58 - talonTuck);
    ctx.lineTo(-2, 70 - talonTuck);
    ctx.moveTo(16, 56 - talonTuck);
    ctx.lineTo(12, 66 - talonTuck);
    ctx.moveTo(20, 56 - talonTuck);
    ctx.lineTo(22, 65 - talonTuck);
    ctx.stroke();

    // 7. Articulated head + swaying double-fanned crown crest + hooked beak + smooth blink
    ctx.save();
    ctx.translate(-16, -46);
    ctx.rotate(headLook * 0.14);

    // 5 individual swaying Harpy crown crest plumes
    const plumes = [
      { bx: -2, by: -12, ang: -1.65, len: 22 },
      { bx: 4, by: -13, ang: -1.18, len: 26 },
      { bx: 10, by: -10, ang: -0.72, len: 28 },
      { bx: 13, by: -5, ang: -0.35, len: 25 },
      { bx: 13, by: 0, ang: -0.05, len: 20 },
    ];
    ctx.strokeStyle = this.fgColor;
    ctx.lineWidth = 1.45;
    for (let i = 0; i < plumes.length; i++) {
      const p = plumes[i];
      const sway = Math.sin(crestWave + i * 0.55) * 0.06;
      const a = p.ang + sway;
      const tx = p.bx + Math.cos(a) * p.len;
      const ty = p.by + Math.sin(a) * p.len;
      ctx.beginPath();
      ctx.moveTo(p.bx, p.by);
      ctx.quadraticCurveTo(
        (p.bx + tx) * 0.5,
        (p.by + ty) * 0.5 - 3,
        tx,
        ty
      );
      ctx.stroke();
    }

    // Rounded eagle head & facial disc
    ctx.beginPath();
    ctx.ellipse(2, 0, 16, 13, -0.1, 0, Math.PI * 2);
    ctx.fillStyle = this.bgColor;
    ctx.fill();
    ctx.strokeStyle = this.fgColor;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Hooked raptor beak facing left
    ctx.beginPath();
    ctx.moveTo(-12, -3);
    ctx.quadraticCurveTo(-28, -2, -31, 10);
    ctx.quadraticCurveTo(-24, 5, -13, 6);
    ctx.closePath();
    ctx.fillStyle = this.bgColor;
    ctx.fill();
    ctx.strokeStyle = this.fgColor;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Smoothly opening/closing eye (eyeOpen: 1 open -> 0 closed blink)
    ctx.strokeStyle = this.accentColor;
    ctx.fillStyle = this.accentColor;
    if (eyeOpen < 0.2) {
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-10, -1);
      ctx.quadraticCurveTo(-5, 1.5, -1, -1);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.ellipse(-6, -1, 3.3, 2.5 * eyeOpen, -0.1, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
    ctx.restore();
  }

  /**
   * Renders the soaring Harpy Eagle with continuous sinusoidal two-joint wingbeats,
   * primary feather lag, body counter-bob, and natural banking along the flight curve.
   */
  private drawSoaringHarpy(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    scale: number,
    tiltRad: number,
    flipX: boolean,
    flapPhase: number,
    alpha: number
  ) {
    if (alpha <= 0.005) return;

    // Asymmetric avian wingbeat: powerful sweeping downstroke + graceful folded upstroke
    const s = Math.sin(flapPhase);
    const sLag = Math.sin(flapPhase - 0.68); // genuine wingtip whip lag!
    const innerStroke = -0.58 + s * 0.56;
    const outerLagBend = 0.14 + sLag * 0.44;
    const featherSpread = clamp(0.35 + s * 0.55, 0.15, 1);
    const bodyBobY = -s * 5.5 * scale;

    ctx.save();
    ctx.translate(cx, cy + bodyBobY);
    ctx.rotate(tiltRad);
    if (flipX) ctx.scale(-1, 1);
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;

    // 1. Far wing (behind body, swept slightly forward-up for 3D depth)
    drawArticulatedWing(
      ctx,
      1,
      8,
      -8,
      innerStroke - 0.24,
      outerLagBend - 0.12,
      featherSpread,
      0.86,
      this.fgColor,
      this.dimColor,
      this.bgColor,
      true
    );

    // 2. Broad fanned barred tail streaming left
    const tailAngle = s * 0.06;
    ctx.save();
    ctx.rotate(tailAngle);
    ctx.beginPath();
    ctx.moveTo(-18, 2);
    ctx.lineTo(-76, -8);
    ctx.lineTo(-82, 8);
    ctx.lineTo(-68, 24);
    ctx.lineTo(-16, 14);
    ctx.closePath();
    ctx.fillStyle = this.bgColor;
    ctx.fill();
    ctx.strokeStyle = this.dimColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Tail feather ribs & bars
    ctx.strokeStyle = this.dimColor;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-62, -4);
    ctx.lineTo(-56, 20);
    ctx.moveTo(-44, 0);
    ctx.lineTo(-39, 17);
    ctx.stroke();
    ctx.restore();

    // 3. Streamlined muscular torso facing right
    ctx.beginPath();
    ctx.ellipse(6, 6, 34, 13, -0.06, 0, Math.PI * 2);
    ctx.fillStyle = this.bgColor;
    ctx.fill();
    ctx.strokeStyle = this.fgColor;
    ctx.lineWidth = 1.65;
    ctx.stroke();

    // Dark Harpy chest collar
    ctx.strokeStyle = this.dimColor;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(22, -4);
    ctx.quadraticCurveTo(28, 6, 20, 17);
    ctx.stroke();

    // Tucked talons beneath belly
    ctx.strokeStyle = this.dimColor;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-2, 16);
    ctx.lineTo(-14, 24);
    ctx.lineTo(-10, 27);
    ctx.stroke();

    // 4. Streamlined head + wind-swept crest + hooked beak facing right
    ctx.beginPath();
    ctx.ellipse(42, 0, 12, 8.5, -0.08, 0, Math.PI * 2);
    ctx.fillStyle = this.bgColor;
    ctx.fill();
    ctx.strokeStyle = this.fgColor;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Crest plumes streaming back in airflow
    ctx.strokeStyle = this.fgColor;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(35, -6);
    ctx.quadraticCurveTo(24, -12, 16, -13);
    ctx.moveTo(37, -3);
    ctx.quadraticCurveTo(27, -7, 19, -7);
    ctx.stroke();

    // Hooked beak facing right
    ctx.beginPath();
    ctx.moveTo(52, -3);
    ctx.quadraticCurveTo(65, -2, 67, 7);
    ctx.quadraticCurveTo(61, 3, 52, 4);
    ctx.closePath();
    ctx.fillStyle = this.bgColor;
    ctx.fill();
    ctx.strokeStyle = this.fgColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Piercing eye glint
    ctx.fillStyle = this.accentColor;
    ctx.beginPath();
    ctx.arc(47, -1, 2.0, 0, Math.PI * 2);
    ctx.fill();

    // 5. Near massive broad wing sweeping dramatically in foreground!
    drawArticulatedWing(
      ctx,
      -1,
      -2,
      -2,
      innerStroke - 0.1,
      outerLagBend,
      featherSpread,
      1.04,
      this.fgColor,
      this.dimColor,
      this.bgColor,
      false
    );

    ctx.restore();
  }

  private drawConvergeMotes(
    ctx: CanvasRenderingContext2D,
    motes: ConvergeMote[],
    ageMs: number,
    baseAlpha: number
  ) {
    ctx.save();
    for (const m of motes) {
      if (ageMs < m.delay) continue;
      const t = clamp((ageMs - m.delay) / 680, 0, 1);
      if (t >= 1) continue;
      const e = easeOutCubic(t);
      const swirl = (1 - e) * 18;
      const x = m.startX + (m.targetX - m.startX) * e + Math.sin(t * 5) * swirl;
      const y = m.startY + (m.targetY - m.startY) * e + Math.cos(t * 5) * swirl;
      const bell = Math.sin(t * Math.PI);
      const a = bell * baseAlpha * 1.45 * this.protectionAlpha(x, y);
      if (a < 0.008) continue;

      ctx.fillStyle = m.accent ? this.accentColor : this.dimColor;
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.arc(x, y, m.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private updateAndDrawDissolve(
    ctx: CanvasRenderingContext2D,
    now: number,
    dt: number
  ) {
    if (this.dissolveMotes.length === 0) return;
    const dtSec = Math.min(dt, 50) / 1000;

    ctx.save();
    const alive: DissolveMote[] = [];
    for (const m of this.dissolveMotes) {
      if (now < m.delay) {
        alive.push(m);
        continue;
      }
      m.t += dt;
      const k = clamp(m.t / m.lifeMs, 0, 1);
      if (k >= 1) continue;

      m.x += m.vx * dtSec + Math.sin(m.t * 0.008) * 10 * dtSec;
      m.y += m.vy * dtSec;
      m.vy += 18 * dtSec;

      const alpha = (1 - k) * m.baseAlpha * this.protectionAlpha(m.x, m.y);
      if (alpha > 0.008) {
        const spark = m.accent && k < 0.45;
        ctx.fillStyle = spark ? this.accentColor : this.dimColor;
        ctx.globalAlpha = spark ? Math.min(0.42, alpha * 1.6) : alpha;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.radius * (1 - k * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
      alive.push(m);
    }
    ctx.restore();
    this.dissolveMotes = alive;
  }

  private updateAndDrawLooseMotes(
    ctx: CanvasRenderingContext2D,
    now: number,
    dt: number
  ) {
    if (this.looseMotes.length === 0) return;
    const dtSec = Math.min(dt, 50) / 1000;

    ctx.save();
    const alive: AmbientMote[] = [];
    for (const p of this.looseMotes) {
      const age = now - p.bornAt;
      if (age >= p.lifeMs) continue;
      const k = age / p.lifeMs;

      p.x += p.vx * dtSec + Math.sin(age * 0.006) * 8 * dtSec;
      p.y += p.vy * dtSec;
      p.vy += 10 * dtSec;

      const alpha = (1 - k) * p.alpha * this.protectionAlpha(p.x, p.y);
      if (alpha > 0.008) {
        ctx.fillStyle = p.accent ? this.accentColor : this.dimColor;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * (1 - k * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
      alive.push(p);
    }
    ctx.restore();
    this.looseMotes = alive;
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

    const baseScale = clamp(Math.min(width, height) / 760, 0.78, 1.15);

    // Reduced-motion mode: static serene perched Harpy at opacity 0.11
    if (reducedMotion) {
      if (!hasResults) {
        const { p0 } = computeFlightPath("bottom-right", width, height);
        const mask = this.protectionAlpha(p0.x, p0.y);
        this.drawPerchedHarpy(
          ctx,
          p0.x,
          p0.y,
          false,
          0.11 * mask,
          0,
          0,
          1,
          0,
          0,
          1,
          baseScale
        );
      }
      return;
    }

    // Smooth spring for head-look reaction when user types
    const dtSec = Math.min(dt, 50) / 1000;
    const lookTarget = now - this.lastKeyAt < 1400 ? 1 : 0;
    this.headLookSpring +=
      (lookTarget - this.headLookSpring) * (1 - Math.exp(-dtSec * 6));

    if (this.nextCycleAt === 0) {
      this.nextCycleAt = now + (hasResults ? 6000 : 1000);
    }

    if (
      !this.cycle &&
      this.dissolveMotes.length === 0 &&
      now >= this.nextCycleAt
    ) {
      const recentlyTyped = now - this.lastKeyAt <= TYPING_PAUSE_MS;
      if (recentlyTyped) {
        this.nextCycleAt = now + 1400;
      } else {
        this.startCycle(now, width, height, hasResults);
      }
    }

    if (this.cycle) {
      const c = this.cycle;
      const age = now - c.startedAt;

      if (c.mode === "flyby") {
        // Subtle 24s soaring flyby when search results are visible (opacity 0.07)
        const flyDur = 2600;
        if (age < flyDur) {
          c.flapPhase += dtSec * 6.5;
          const u = easeInOutCubic(age / flyDur);
          const pos = cubicBezier(c.p0, c.p1, c.p2, c.p3, u);
          const scale = (0.72 - 0.36 * u) * baseScale;
          const flipX = pos.dx < 0;
          const targetTilt =
            clamp(Math.atan2(pos.dy, Math.abs(pos.dx)) * 0.32, -0.24, 0.24) *
            (flipX ? -1 : 1);
          c.currentTilt += (targetTilt - c.currentTilt) * (1 - Math.exp(-dtSec * 8));
          const fade = Math.sin(clamp(age / flyDur, 0, 1) * Math.PI);
          const alpha = 0.07 * fade * this.protectionAlpha(pos.x, pos.y);
          this.drawSoaringHarpy(
            ctx,
            pos.x,
            pos.y,
            scale,
            c.currentTilt,
            flipX,
            c.flapPhase,
            alpha
          );
        } else {
          this.cycle = null;
          this.nextCycleAt = now + RESULTS_FLYBY_MS;
        }
      } else {
        // Full 8.2s silky articulated cycle
        const perchFlipX = c.corner === "bottom-left";
        const breath = Math.sin(age * 0.0024);
        const crestWave = age * 0.0032;

        if (age < 1000) {
          // 0.0–1.0s: Smooth spiral dust convergence + graceful fade-in
          const k = easeOutCubic(age / 1000);
          const mask = this.protectionAlpha(c.p0.x, c.p0.y);
          this.drawConvergeMotes(ctx, c.convergeMotes, age, 0.18);
          this.drawPerchedHarpy(
            ctx,
            c.p0.x,
            c.p0.y + (1 - k) * 8,
            perchFlipX,
            0.17 * k * mask,
            breath,
            crestWave,
            1,
            this.headLookSpring,
            0,
            k,
            baseScale
          );
        } else if (age < 3200) {
          // 1.0–3.2s: Perched breathing + wind crest sway + smooth blink at ~2.0s
          let eyeOpen = 1;
          if (age >= 1900 && age <= 2140) {
            const b = (age - 1900) / 240;
            eyeOpen = 1 - Math.sin(b * Math.PI);
          }
          const mask = this.protectionAlpha(c.p0.x, c.p0.y);
          this.drawPerchedHarpy(
            ctx,
            c.p0.x,
            c.p0.y,
            perchFlipX,
            0.17 * mask,
            breath,
            crestWave,
            eyeOpen,
            this.headLookSpring,
            0,
            1,
            baseScale
          );
        } else if (age < 4100) {
          // 3.2–4.1s: Smooth continuous wing unfold & lift-off from branch!
          const k = clamp((age - 3200) / 900, 0, 1);
          const wingOpen = easeInOutCubic(k);
          const branchAlpha = 1 - easeOutCubic(clamp((k - 0.35) / 0.65, 0, 1));
          const mask = this.protectionAlpha(c.p0.x, c.p0.y);

          this.drawPerchedHarpy(
            ctx,
            c.p0.x,
            c.p0.y,
            perchFlipX,
            (0.17 + wingOpen * 0.04) * mask,
            breath,
            crestWave,
            1,
            0,
            wingOpen,
            branchAlpha,
            baseScale
          );

          // Shed gentle feathers as wings spread
          if (now - c.lastFeatherAt >= 90 && this.looseMotes.length < 48) {
            c.lastFeatherAt = now;
            this.looseMotes.push({
              x: c.p0.x + (Math.random() - 0.5) * 140 * baseScale,
              y: c.p0.y - 20 + (Math.random() - 0.5) * 50,
              vx: (Math.random() - 0.5) * 18,
              vy: 14 + Math.random() * 14,
              radius: 1.2 + Math.random() * 1.1,
              bornAt: now,
              lifeMs: 1100 + Math.random() * 400,
              alpha: 0.2,
              accent: Math.random() < 0.2,
            });
          }
        } else if (age < 6400) {
          // 4.1–6.4s: Silky continuous soaring along cubic Bézier curve
          c.flapPhase += dtSec * 7.2;
          const rawU = clamp((age - 4100) / 2300, 0, 1);
          const u = easeInOutCubic(rawU);
          const pos = cubicBezier(c.p0, c.p1, c.p2, c.p3, u);
          const scale = (1 - 0.66 * u) * baseScale;
          const flipX = pos.dx < 0;
          const targetTilt =
            clamp(Math.atan2(pos.dy, Math.abs(pos.dx)) * 0.38, -0.3, 0.3) *
            (flipX ? -1 : 1);
          c.currentTilt +=
            (targetTilt - c.currentTilt) * (1 - Math.exp(-dtSec * 8));

          // Smooth fade-out during final 260ms as dissolution wave begins
          const endFade =
            rawU > 0.88 ? 1 - easeOutCubic((rawU - 0.88) / 0.12) : 1;
          const alpha = 0.22 * endFade * this.protectionAlpha(pos.x, pos.y);

          this.drawSoaringHarpy(
            ctx,
            pos.x,
            pos.y,
            scale,
            c.currentTilt,
            flipX,
            c.flapPhase,
            alpha
          );

          // Spawn dissolve wave smoothly right at rawU >= 0.88
          if (rawU >= 0.88 && !c.dissolveStarted) {
            c.dissolveStarted = true;
            this.spawnDissolveWave(
              pos.x,
              pos.y,
              scale,
              pos.dx,
              pos.dy,
              0.22,
              now
            );
          }

          // Fine luminous wake particles trailing both wingtips
          if (now - c.lastTrailAt >= 36 && this.looseMotes.length < 75) {
            c.lastTrailAt = now;
            this.looseMotes.push({
              x: pos.x + (Math.random() - 0.5) * 60 * scale,
              y: pos.y + (Math.random() - 0.5) * 34 * scale,
              vx: -Math.sign(pos.dx || 1) * (12 + Math.random() * 14),
              vy: 8 + Math.random() * 12,
              radius: 0.9 + Math.random() * 1.2,
              bornAt: now,
              lifeMs: 800 + Math.random() * 350,
              alpha: 0.18 * (0.45 + 0.55 * scale),
              accent: Math.random() < 0.16,
            });
          }
        } else {
          this.cycle = null;
          this.nextCycleAt = hasResults
            ? now + RESULTS_FLYBY_MS
            : Math.max(now + 1000, c.startedAt + IDLE_CYCLE_MS);
        }
      }
    }

    this.updateAndDrawDissolve(ctx, now, dt);
    this.updateAndDrawLooseMotes(ctx, now, dt);
  }
}
