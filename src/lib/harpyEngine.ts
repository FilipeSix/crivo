import {
  buildAllHarpyPoses,
  DISSOLVE_RAMP,
  MATERIALIZE_RAMP,
  type HarpyPose,
  type RasterizedPose,
} from "./harpyArt";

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

interface SlashTrack {
  /** Start, curve control, and end points of one claw arc */
  p0: Pt;
  p1: Pt;
  p2: Pt;
  /** Maximum rift width in px at center of tear */
  maxWidth: number;
  /** Stagger delay in ms relative to slash trigger */
  staggerMs: number;
  /** Last progress u where sparks/shockwave were emitted */
  lastEmitU: number;
}

interface TearEvent {
  startedAt: number;
  slashes: SlashTrack[];
  zone: "right-diag" | "upper-sweep" | "left-diag";
}

interface RiftShard {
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
const SLASH_CYCLE_MS = 8800;
const TYPING_PAUSE_MS = 1200;
const RIFT_MATRIX_CHARS = ["0", "1", "/", "\\", "░", "▒", ":", "·", "╌", "┼"];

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

function buildSlashTracks(
  zone: TearEvent["zone"],
  width: number,
  height: number
): SlashTrack[] {
  const availW = Math.max(420, width - SIDEBAR_W);
  const left = SIDEBAR_W;

  // Define 3 parallel curved talon arcs tailored to each open screen zone
  let baseP0: Pt;
  let baseP1: Pt;
  let baseP2: Pt;
  let nx = 0;
  let ny = 0;

  if (zone === "right-diag") {
    // Dramatic diagonal slash sweeping across the upper-right / right side
    baseP0 = { x: width - availW * 0.06, y: height * 0.14 };
    baseP1 = { x: width - availW * 0.24, y: height * 0.34 };
    baseP2 = { x: width - availW * 0.4, y: height * 0.58 };
    nx = 0.72;
    ny = 0.69;
  } else if (zone === "left-diag") {
    // Bold diagonal talon tear along the left open space beside the hero
    baseP0 = { x: left + availW * 0.28, y: height * 0.12 };
    baseP1 = { x: left + availW * 0.16, y: height * 0.36 };
    baseP2 = { x: left + availW * 0.05, y: height * 0.66 };
    nx = 0.85;
    ny = 0.52;
  } else {
    // Wide sweeping upper-sky slash across the top above the hero
    baseP0 = { x: width - availW * 0.1, y: height * 0.09 };
    baseP1 = { x: left + availW * 0.56, y: height * 0.17 };
    baseP2 = { x: left + availW * 0.22, y: height * 0.34 };
    nx = 0.38;
    ny = 0.92;
  }

  // 3 parallel claws: center claw slightly longer & wider than outer two
  const offsets = [
    { shift: -26, lenScale: 0.86, maxWidth: 11, staggerMs: 0 },
    { shift: 0, lenScale: 1.0, maxWidth: 16, staggerMs: 55 },
    { shift: 26, lenScale: 0.88, maxWidth: 11, staggerMs: 110 },
  ];

  return offsets.map((o) => {
    const ox = nx * o.shift;
    const oy = ny * o.shift;
    const trim = (1 - o.lenScale) * 0.5;
    const s0 = quadBezier(baseP0, baseP1, baseP2, trim);
    const s1 = quadBezier(baseP0, baseP1, baseP2, 0.5);
    const s2 = quadBezier(baseP0, baseP1, baseP2, 1 - trim);
    return {
      p0: { x: s0.x + ox, y: s0.y + oy },
      p1: { x: s1.x + ox, y: s1.y + oy },
      p2: { x: s2.x + ox, y: s2.y + oy },
      maxWidth: o.maxWidth,
      staggerMs: o.staggerMs,
      lastEmitU: 0,
    };
  });
}

/**
 * Sentinel Photorealistic Braille Harpy Eagle with interactive background Talon-Tear Rifts:
 * - Perched gracefully in the bottom-right corner (never flies awkwardly across the screen)
 * - Continuous 60fps organic breathing, swaying crest plumes, natural blinks, and typing gaze reaction
 * - Periodically slashes 3 curved raptor claw marks directly into the background dot-mesh,
 *   tearing open a glowing amber rift that reveals a raw shimmering terminal matrix underneath,
 *   scattering nearby ambient particles with a physical shockwave, then stitching itself healed.
 */
export class HarpyEngine {
  private poses: Record<HarpyPose, RasterizedPose>;
  private cellW = 6.6;
  private cellH = 12.2;
  private fontPx = 11;

  private mountedAt = 0;
  private nextBlinkAt = 0;
  private blinkStartedAt = 0;
  private nextSlashAt = 0;
  private lastZoneIdx = -1;
  private activeTear: TearEvent | null = null;
  private lastKeyAt = 0;
  private headLeanSpring = 0;

  private shards: RiftShard[] = [];
  private protectedRects: Rect[] = [];
  private lastRectScanAt = 0;

  private bgColor = "#14110d";
  private fgColor = "#e8dcc4";
  private dimColor = "#a89878";
  private accentColor = "#ffb000";
  private accentDimColor = "#8a6200";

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
    this.bgColor = readCssVar("--bg", "#14110d");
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
      if (dist < 40) {
        const f = 0.25 + (dist / 40) * 0.75;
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

  private triggerSlash(now: number, width: number, height: number) {
    const zones: TearEvent["zone"][] = [
      "right-diag",
      "upper-sweep",
      "left-diag",
    ];
    let idx = Math.floor(Math.random() * zones.length);
    if (idx === this.lastZoneIdx) {
      idx = (idx + 1) % zones.length;
    }
    this.lastZoneIdx = idx;
    const zone = zones[idx];
    this.activeTear = {
      startedAt: now,
      zone,
      slashes: buildSlashTracks(zone, width, height),
    };
  }

  /**
   * Builds the organic tapered polygon for a single talon tear up to progress `uEnd` (0..1)
   * with open factor `openAmt` (0..1).
   */
  private buildTearPolygon(
    slash: SlashTrack,
    uEnd: number,
    openAmt: number
  ): { leftPts: Pt[]; rightPts: Pt[]; tip: Pt; tangent: Pt } {
    const steps = 18;
    const leftPts: Pt[] = [];
    const rightPts: Pt[] = [];
    let tip: Pt = slash.p0;
    let tangent: Pt = { x: 1, y: 0 };

    for (let i = 0; i <= steps; i++) {
      const frac = i / steps;
      const u = frac * uEnd;
      const q = quadBezier(slash.p0, slash.p1, slash.p2, u);
      const len = Math.hypot(q.dx, q.dy) || 1;
      const nx = -q.dy / len;
      const ny = q.dx / len;

      // Tapered razor profile: 0 at both tips, widest at middle, slight organic jaggedness
      const profile = Math.sin(frac * Math.PI);
      const jag = 1 + Math.sin(i * 2.7 + slash.staggerMs) * 0.14;
      const halfW = slash.maxWidth * 0.5 * profile * openAmt * jag;

      leftPts.push({ x: q.x + nx * halfW, y: q.y + ny * halfW });
      rightPts.push({ x: q.x - nx * halfW, y: q.y - ny * halfW });

      if (i === steps) {
        tip = { x: q.x, y: q.y };
        tangent = { x: q.dx / len, y: q.dy / len };
      }
    }

    return { leftPts, rightPts, tip, tangent };
  }

  private drawActiveTear(
    ctx: CanvasRenderingContext2D,
    now: number,
    ambientParticles?: ShockwaveParticle[]
  ) {
    const tear = this.activeTear;
    if (!tear) return;

    const age = now - tear.startedAt;
    // Timeline:
    // 0..420ms: Harpy anticipation (eye flash + lean)
    // 420..880ms: 3 staggered claws rip across the background!
    // 880..3400ms: Open glowing rift with shimmering raw terminal matrix underneath
    // 3400..4800ms: Self-healing stitch closing smoothly back into the dot grid
    if (age < 420) return;
    if (age > 4850) {
      this.activeTear = null;
      return;
    }

    const slashElapsed = age - 420;
    const isHealing = age >= 3400;
    const healK = isHealing ? easeInOutCubic((age - 3400) / 1400) : 0;

    for (const slash of tear.slashes) {
      const localAge = slashElapsed - slash.staggerMs;
      if (localAge <= 0) continue;

      const ripU = easeOutCubic(localAge / 260); // fast razor swipe in 260ms!
      const openAmt = isHealing ? 1 - healK : Math.min(1, ripU * 1.15);
      if (openAmt <= 0.01) continue;

      // Emit displaced matrix shards & apply physical shockwave to ambient particles while ripping!
      if (ripU > slash.lastEmitU + 0.06 && localAge < 320) {
        const q = quadBezier(slash.p0, slash.p1, slash.p2, ripU);
        const len = Math.hypot(q.dx, q.dy) || 1;
        const nx = -q.dy / len;
        const ny = q.dx / len;
        slash.lastEmitU = ripU;

        // Burst perpendicular shards off both edges of the tear
        const shardChars = ["·", ":", "░", "⠁", "⠄", "/"];
        for (let k = 0; k < 2; k++) {
          if (this.shards.length >= 95) break;
          const side = k === 0 ? 1 : -1;
          const speed = 26 + Math.random() * 44;
          this.shards.push({
            x: q.x + nx * side * 4,
            y: q.y + ny * side * 4,
            vx: nx * side * speed + (q.dx / len) * 14,
            vy: ny * side * speed + (q.dy / len) * 14,
            ch: shardChars[Math.floor(Math.random() * shardChars.length)],
            bornAt: now,
            lifeMs: 650 + Math.random() * 450,
            alpha: 0.42,
            accent: Math.random() < 0.48,
          });
        }

        // Physical shockwave pushes nearby falling ambient sieve particles!
        if (ambientParticles) {
          for (const p of ambientParticles) {
            const dx = p.x - q.x;
            const dy = p.y - q.y;
            const dist = Math.hypot(dx, dy);
            if (dist < 130 && dist > 1) {
              const force = (1 - dist / 130) * 85;
              p.vx += (dx / dist) * force;
              p.vy += (dy / dist) * force * 0.35;
            }
          }
        }
      }

      const { leftPts, rightPts, tip } = this.buildTearPolygon(
        slash,
        ripU,
        openAmt
      );

      // Compute protection attenuation around the center of this tear
      const mid = quadBezier(slash.p0, slash.p1, slash.p2, 0.5);
      const mask = this.protectionFactor(mid.x, mid.y);

      // 1. Dark chasm polygon physically tearing open the dot-grid cache!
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

      // Deep dark tear void erases the dot-mesh underneath
      ctx.fillStyle = this.bgColor;
      ctx.globalAlpha = 0.92 * openAmt * mask;
      ctx.fill();

      // 2. Clip inside the open tear to reveal raw shimmering terminal matrix layer underneath!
      ctx.save();
      ctx.clip();
      ctx.font = '11px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const minX = Math.min(slash.p0.x, slash.p1.x, slash.p2.x) - 24;
      const maxX = Math.max(slash.p0.x, slash.p1.x, slash.p2.x) + 24;
      const minY = Math.min(slash.p0.y, slash.p1.y, slash.p2.y) - 24;
      const maxY = Math.max(slash.p0.y, slash.p1.y, slash.p2.y) + 24;

      const stepX = 12;
      const stepY = 13;
      const tickBucket = Math.floor(now / 180);

      for (
        let gx = Math.floor(minX / stepX) * stepX;
        gx <= maxX;
        gx += stepX
      ) {
        for (
          let gy = Math.floor(minY / stepY) * stepY;
          gy <= maxY;
          gy += stepY
        ) {
          const hash = Math.abs(
            Math.floor(Math.sin(gx * 0.13 + gy * 0.27 + tickBucket * 0.4) * 100)
          );
          const ch = RIFT_MATRIX_CHARS[hash % RIFT_MATRIX_CHARS.length];
          const isHot = hash % 5 === 0;
          ctx.fillStyle = isHot ? this.accentColor : this.accentDimColor;
          ctx.globalAlpha = (isHot ? 0.55 : 0.36) * openAmt * mask;
          ctx.fillText(ch, gx, gy);
        }
      }
      ctx.restore();

      // 3. Glowing frayed tear edges (bright amber during cut, cooling gently while open)
      const heat = clamp(1 - localAge / 1100, 0, 1);
      ctx.strokeStyle = heat > 0.35 ? this.accentColor : this.accentDimColor;
      ctx.lineWidth = 1.2 + heat * 0.8;
      ctx.globalAlpha = (0.34 + heat * 0.46) * openAmt * mask;
      ctx.stroke();

      // 4. Razor spark glint right at the slashing claw tip during the cut!
      if (ripU < 0.98) {
        ctx.fillStyle = this.accentColor;
        ctx.globalAlpha = 0.85 * mask;
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // 5. Subtle slow-drifting trickle sparks falling out of the open rift
      if (
        !isHealing &&
        ripU >= 0.95 &&
        Math.random() < 0.12 &&
        this.shards.length < 75
      ) {
        const ru = 0.15 + Math.random() * 0.7;
        const rq = quadBezier(slash.p0, slash.p1, slash.p2, ru);
        this.shards.push({
          x: rq.x,
          y: rq.y,
          vx: (Math.random() - 0.5) * 10,
          vy: 14 + Math.random() * 16,
          ch: Math.random() < 0.5 ? "·" : "⠁",
          bornAt: now,
          lifeMs: 900 + Math.random() * 450,
          alpha: 0.32,
          accent: Math.random() < 0.45,
        });
      }

      ctx.restore();
    }
  }

  private updateAndDrawShards(
    ctx: CanvasRenderingContext2D,
    now: number,
    dt: number
  ) {
    if (this.shards.length === 0) return;
    const dtSec = Math.min(dt, 50) / 1000;

    ctx.save();
    ctx.font = '12px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const alive: RiftShard[] = [];
    for (const s of this.shards) {
      const age = now - s.bornAt;
      if (age >= s.lifeMs) continue;
      const k = age / s.lifeMs;

      // Air drag + gentle gravity
      s.vx *= Math.exp(-dtSec * 2.2);
      s.x += s.vx * dtSec;
      s.y += s.vy * dtSec;
      s.vy += 24 * dtSec;

      const alpha = (1 - easeOutCubic(k)) * s.alpha * this.protectionFactor(s.x, s.y);
      if (alpha > 0.01) {
        const rampCh =
          k > 0.65
            ? DISSOLVE_RAMP[Math.min(DISSOLVE_RAMP.length - 2, Math.floor(k * 6))]
            : s.ch;
        ctx.fillStyle = s.accent ? this.accentColor : this.dimColor;
        ctx.globalAlpha = alpha;
        ctx.fillText(rampCh, s.x, s.y);
      }
      alive.push(s);
    }

    ctx.restore();
    this.shards = alive;
  }

  private drawPerchedBrailleHarpy(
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
        const startAt = cell.seed * 480;
        if (materializeAgeMs < startAt) continue;
        const progress = clamp((materializeAgeMs - startAt) / 480, 0, 1);
        const eased = easeOutCubic(progress);
        liftY = (1 - eased) * 7;
        if (progress < 0.9) {
          const rampIdx = Math.min(
            MATERIALIZE_RAMP.length - 1,
            Math.floor(eased * MATERIALIZE_RAMP.length)
          );
          glyph = MATERIALIZE_RAMP[rampIdx];
          cellAlpha *= eased;
          useAccent = progress < 0.3 && cell.seed > 0.85;
        }
      }

      let lx = cell.nx * totalW;
      let ly = cell.ny * totalH;

      // Subtle living breeze on crown crest + smooth head lean toward search input
      if (cell.ny < -0.18) {
        const topMask = clamp((-0.18 - cell.ny) / 0.32, 0, 1);
        lx += Math.sin(crestSwayPhase + cell.nx * 4.2) * topMask * topMask * 2.8;
        lx -= headLean * topMask * 4.8;
        ly += headLean * topMask * 1.4;
      }

      const wx = cx + lx;
      const wy = cy + ly + liftY;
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

    // Fierce amber eye flash right before/during a talon slash!
    if (eyeGlint > 0.02) {
      const eyeX = cx - totalW * 0.24 - headLean * 4.2;
      const eyeY = cy - totalH * 0.37 + headLean * 1.2;
      const mask = this.protectionFactor(eyeX, eyeY);
      ctx.fillStyle = this.accentColor;
      ctx.globalAlpha = eyeGlint * 0.78 * mask;
      ctx.beginPath();
      ctx.arc(eyeX, eyeY, 2.8 * scale, 0, Math.PI * 2);
      ctx.fill();

      // Sharp horizontal raptor glare flare
      ctx.strokeStyle = this.accentColor;
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = eyeGlint * 0.55 * mask;
      ctx.beginPath();
      ctx.moveTo(eyeX - 14 * eyeGlint, eyeY);
      ctx.lineTo(eyeX + 14 * eyeGlint, eyeY);
      ctx.stroke();
    }

    ctx.restore();
  }

  public draw(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    now: number,
    dt: number,
    hasResults: boolean,
    reducedMotion: boolean,
    ambientParticles?: ShockwaveParticle[]
  ) {
    if (now - this.lastRectScanAt > 650) {
      this.scanProtectedRects(now);
    }

    const anchor = this.getPerchAnchor(width, height);

    // Reduced-motion mode: calm static perched Braille Harpy (hidden when results shown)
    if (reducedMotion) {
      if (!hasResults) {
        this.drawPerchedBrailleHarpy(
          ctx,
          this.poses.perch,
          anchor.x,
          anchor.y,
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
      this.nextBlinkAt = now + 3200;
      this.nextSlashAt = now + 3800; // First dramatic claw tear ~3.8s after load!
    }

    const dtSec = Math.min(dt, 50) / 1000;
    const sinceMount = now - this.mountedAt;

    // Schedule natural periodic blinks
    if (now >= this.nextBlinkAt) {
      this.blinkStartedAt = now;
      this.nextBlinkAt = now + 3800 + Math.random() * 2600;
    }
    const isBlinking = now - this.blinkStartedAt < 170;

    // Schedule interactive talon-slash tears when idle (not typing & no results list covering screen)
    if (!hasResults && !this.activeTear && now >= this.nextSlashAt) {
      const recentlyTyped = now - this.lastKeyAt <= TYPING_PAUSE_MS;
      if (recentlyTyped) {
        this.nextSlashAt = now + 1800;
      } else {
        this.triggerSlash(now, width, height);
        this.nextSlashAt = now + SLASH_CYCLE_MS;
      }
    }

    // Compute Harpy anticipation surge & amber eye glint during slash trigger
    let surgeX = 0;
    let surgeY = 0;
    let surgeScale = 1;
    let eyeGlint = 0;

    if (this.activeTear) {
      const tearAge = now - this.activeTear.startedAt;
      if (tearAge < 420) {
        // Anticipation coil + fierce amber eye flash
        const k = easeOutCubic(tearAge / 420);
        surgeX = -k * 6;
        surgeY = -k * 3;
        surgeScale = 1 + k * 0.03;
        eyeGlint = Math.sin(k * Math.PI);
      } else if (tearAge < 900) {
        // Strike recoil settling smoothly back to perch
        const k = easeOutCubic((tearAge - 420) / 480);
        surgeX = -(1 - k) * 9;
        surgeY = -(1 - k) * 4;
        surgeScale = 1 + (1 - k) * 0.04;
        eyeGlint = (1 - k) * 0.85;
      }
    }

    // Smooth head-lean spring when typing (or focused during anticipation)
    const leanTarget =
      now - this.lastKeyAt < 1400 || eyeGlint > 0.1 ? 1 : 0;
    this.headLeanSpring +=
      (leanTarget - this.headLeanSpring) * (1 - Math.exp(-dtSec * 6));

    // 1. Draw the torn background rifts FIRST so they physically rip the dot-mesh behind everything
    if (!hasResults) {
      this.drawActiveTear(ctx, now, ambientParticles);
    } else {
      this.activeTear = null;
    }

    // 2. Draw displaced shards & amber sparks
    this.updateAndDrawShards(ctx, now, dt);

    // 3. Draw the living perched Photorealistic Braille Harpy
    const breathY = Math.sin(sinceMount * 0.0023) * 2.4;
    const baseAlpha = hasResults ? 0.06 : 0.17;
    const matAge = sinceMount < 1100 ? sinceMount : null;

    this.drawPerchedBrailleHarpy(
      ctx,
      isBlinking ? this.poses.perch_blink : this.poses.perch,
      anchor.x + surgeX,
      anchor.y + breathY + surgeY,
      surgeScale,
      baseAlpha,
      matAge,
      sinceMount * 0.0026,
      this.headLeanSpring,
      hasResults ? 0 : eyeGlint
    );
  }
}
