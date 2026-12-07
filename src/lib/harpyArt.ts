/**
 * Harpy Eagle (Harpia harpyja) art module.
 * - Pure-TypeScript 2x supersampled vector rasterizer (works identically in WebView2,
 *   browsers, Node, and jsdom with zero canvas dependency).
 * - Traced directly from Harpy Eagle anatomical proportions:
 *   • Perched poses: proud 35° diagonal stance, fanned rear crest plumes, hooked beak,
 *     puffed chest, massive dark folded wing sweeping down-right, thick feathered legs
 *     with curved talons on a diagonal branch, and long barred tail.
 *   • Flight poses: dramatic raised V-wings with splayed fingered primaries, black chest
 *     collar, bright white belly, fanned barred tail, and streamlined hooked-beak profile.
 */

export type HarpyPose =
  | "perch"
  | "perch_blink"
  | "perch_look"
  | "wings_up"
  | "wings_down"
  | "fly_side"
  | "fly_side_glide";

export interface HarpyCell {
  /** Grid column (0..cols-1) */
  col: number;
  /** Grid row (0..rows-1) */
  row: number;
  /** Normalized position -0.5..0.5 relative to pose center */
  nx: number;
  ny: number;
  /** Final ASCII glyph from brightness ramp */
  ch: string;
  /** Normalized brightness 0..1 */
  bright: number;
  /** Deterministic pseudo-random seed 0..1 for materialization order */
  seed: number;
}

export interface RasterizedPose {
  pose: HarpyPose;
  cols: number;
  rows: number;
  cells: HarpyCell[];
}

export const BRIGHTNESS_RAMP = " .·:+*#█";
export const MATERIALIZE_RAMP = ["·", "░", "▒", "▓", "█"];
export const DISSOLVE_RAMP = ["█", "▓", "▒", "░", "·", " "];

/** 4-line Harpy Eagle head for the Sidebar (flared crown crest + fierce eye + ❯ beak) */
export const SIDEBAR_HARPY_HEAD = [
  " \\\\│/",
  "=(o ❯",
  " /▓\\",
  "  ' '",
].join("\n");

/** Perched sleeping Harpy Eagle for Estante empty state (closed eye `-`, diagonal wing, branch, barred tail) */
export const ESTANTE_SLEEPING_HARPY = [
  "       \\│//      z ",
  "      ❮ - )=      Z",
  "       /▓▓▓▓\\      ",
  "      /█▓▓▓▓▓\\     ",
  "      │██▓▓▓▓▓\\    ",
  "       \\██▒▒▒▒│    ",
  "   ─────┴─┴────\\── ",
  "            \\▓█▓\\  ",
  "             \\░░/  ",
].join("\n");

type Pt = [number, number];

class VectorBuffer {
  readonly w: number;
  readonly h: number;
  readonly buf: Float32Array;
  readonly mask: Uint8Array;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.buf = new Float32Array(w * h);
    this.mask = new Uint8Array(w * h);
  }

  private setPx(x: number, y: number, val: number) {
    if (x < 0 || x >= this.w || y < 0 || y >= this.h) return;
    const i = y * this.w + x;
    if (val <= 0) {
      this.buf[i] = 0;
      this.mask[i] = 0;
    } else {
      this.buf[i] = val;
      this.mask[i] = 1;
    }
  }

  /** Fill polygon given in virtual 200x150 coordinates */
  poly(pts: Pt[], val: number) {
    const sx = this.w / 200;
    const sy = this.h / 150;
    const scaled: Pt[] = pts.map(([x, y]) => [x * sx, y * sy]);

    let minY = this.h;
    let maxY = 0;
    for (const [, y] of scaled) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(this.h - 1, Math.ceil(maxY));
    const n = scaled.length;

    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      const xs: number[] = [];
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const [xi, yi] = scaled[i];
        const [xj, yj] = scaled[j];
        if ((yi > py) !== (yj > py)) {
          xs.push(xj + ((py - yj) * (xi - xj)) / (yi - yj));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const xStart = Math.max(0, Math.floor(xs[k]));
        const xEnd = Math.min(this.w - 1, Math.ceil(xs[k + 1]));
        for (let x = xStart; x <= xEnd; x++) {
          this.setPx(x, y, val);
        }
      }
    }
  }

  /** Fill rotated ellipse in virtual 200x150 coordinates */
  ellipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    angleRad: number,
    val: number
  ) {
    const sx = this.w / 200;
    const sy = this.h / 150;
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);
    const rMax = Math.max(rx, ry) + 2;
    const x0 = Math.max(0, Math.floor((cx - rMax) * sx));
    const x1 = Math.min(this.w - 1, Math.ceil((cx + rMax) * sx));
    const y0 = Math.max(0, Math.floor((cy - rMax) * sy));
    const y1 = Math.min(this.h - 1, Math.ceil((cy + rMax) * sy));

    for (let y = y0; y <= y1; y++) {
      const vy = (y + 0.5) / sy - cy;
      for (let x = x0; x <= x1; x++) {
        const vx = (x + 0.5) / sx - cx;
        const lx = vx * cos + vy * sin;
        const ly = -vx * sin + vy * cos;
        if ((lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) <= 1) {
          this.setPx(x, y, val);
        }
      }
    }
  }

  /** Draw tapered curved feather from (x0,y0) to (x1,y1) with mid control point */
  feather(
    x0: number,
    y0: number,
    cx: number,
    cy: number,
    x1: number,
    y1: number,
    baseWidth: number,
    tipWidth: number,
    val: number
  ) {
    const steps = 10;
    const leftPts: Pt[] = [];
    const rightPts: Pt[] = [];

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const inv = 1 - t;
      const px = inv * inv * x0 + 2 * inv * t * cx + t * t * x1;
      const py = inv * inv * y0 + 2 * inv * t * cy + t * t * y1;
      const dx = 2 * inv * (cx - x0) + 2 * t * (x1 - cx);
      const dy = 2 * inv * (cy - y0) + 2 * t * (y1 - cy);
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const halfW = (baseWidth * (1 - t) + tipWidth * t) * 0.5;
      leftPts.push([px + nx * halfW, py + ny * halfW]);
      rightPts.unshift([px - nx * halfW, py - ny * halfW]);
    }
    this.poly([...leftPts, ...rightPts], val);
  }

  /** Draw thick rounded line segment (for branches, talons, bars) */
  capsule(x0: number, y0: number, x1: number, y1: number, radius: number, val: number) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * radius;
    const ny = (dx / len) * radius;
    this.poly(
      [
        [x0 + nx, y0 + ny],
        [x1 + nx, y1 + ny],
        [x1 - nx, y1 - ny],
        [x0 - nx, y0 - ny],
      ],
      val
    );
    this.ellipse(x0, y0, radius, radius, 0, val);
    this.ellipse(x1, y1, radius, radius, 0, val);
  }

  /** Boost silhouette outer contour so dark wings/feathers stay razor-crisp on dark backgrounds */
  enhanceEdges(edgeBoost = 0.24) {
    const out = new Float32Array(this.buf);
    for (let y = 1; y < this.h - 1; y++) {
      for (let x = 1; x < this.w - 1; x++) {
        const i = y * this.w + x;
        if (this.mask[i] === 0) continue;
        const isEdge =
          this.mask[i - 1] === 0 ||
          this.mask[i + 1] === 0 ||
          this.mask[i - this.w] === 0 ||
          this.mask[i + this.w] === 0;
        if (isEdge) {
          out[i] = Math.min(1, Math.max(out[i] + edgeBoost, 0.72));
        }
      }
    }
    this.buf.set(out);
  }
}

function hashSeed(col: number, row: number): number {
  const n = Math.sin(col * 127.1 + row * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * Perched Harpy Eagle traced faithfully from Reference Photo #3:
 * Diagonal proud posture facing left, dramatic flared rear crest plumes,
 * fierce hooked beak, bright curved chest, massive diagonal folded wing,
 * thick feathered legs & curved talons on a diagonal branch, long barred tail.
 */
function drawPerchedHarpy(
  vb: VectorBuffer,
  blink: boolean,
  lookForward: boolean
) {
  const headShiftX = lookForward ? -4 : 0;
  const headShiftY = lookForward ? 2 : 0;

  // 1. Clean diagonal forest branch (bottom-left up to mid-right, no blocky post)
  vb.poly(
    [
      [26, 123],
      [176, 98],
      [178, 106],
      [28, 130],
    ],
    0.4
  );
  // Small natural twig on upper-right end of branch
  vb.feather(158, 101, 168, 95, 178, 88, 3.0, 1.0, 0.38);

  // 2. Long barred Harpy tail sweeping diagonally down-right BELOW the perch
  vb.poly(
    [
      [130, 96],
      [152, 92],
      [164, 138],
      [154, 145],
      [142, 142],
    ],
    0.66
  );
  // Iconic dark/bright tail bars
  vb.capsule(139, 114, 155, 110, 3.2, 0.35);
  vb.capsule(143, 127, 159, 123, 3.2, 0.35);
  vb.capsule(146, 137, 160, 134, 2.6, 0.85);

  // 3. Far-side wing edge peeking slightly on the left chest
  vb.poly(
    [
      [74, 46],
      [68, 60],
      [76, 78],
      [86, 72],
    ],
    0.58
  );

  // 4. Proud puffed bright breast & curved diagonal belly (Photo #3 silhouette!)
  vb.poly(
    [
      [76, 42],
      [96, 38],
      [126, 76],
      [144, 96],
      [112, 98],
      [88, 86],
      [74, 68],
      [72, 52],
    ],
    0.92
  );

  // 5. Flecked Harpy neck/chest collar transition
  vb.ellipse(84, 47, 13, 8, -0.35, 0.62);

  // 6. MASSIVE folded dark-slate Harpy wing sweeping diagonally across the back!
  vb.poly(
    [
      [94, 34],
      [114, 34],
      [134, 46],
      [148, 68],
      [156, 98],
      [138, 96],
      [120, 82],
      [102, 62],
      [92, 46],
    ],
    0.58
  );
  // Wing feather layering texture (scalloped secondary/covert rows)
  vb.feather(104, 40, 126, 48, 146, 72, 6, 3, 0.78);
  vb.feather(98, 48, 120, 62, 148, 86, 5.5, 2.5, 0.76);
  vb.feather(108, 64, 128, 76, 152, 95, 5, 2.5, 0.72);

  // 7. Thick feathered legs (tarsi) descending from lower belly onto perch
  vb.poly(
    [
      [94, 82],
      [108, 82],
      [113, 108],
      [102, 110],
    ],
    0.84
  );
  vb.poly(
    [
      [111, 78],
      [128, 80],
      [126, 108],
      [114, 108],
    ],
    0.88
  );
  // Subtle dark horizontal barring on Harpy thighs (signature detail in Photo #3!)
  vb.capsule(113, 86, 124, 85, 1.4, 0.45);
  vb.capsule(114, 92, 124, 91, 1.4, 0.45);
  vb.capsule(115, 98, 123, 97, 1.4, 0.45);

  // 8. Huge curved raptor talons gripping the front of the perch!
  vb.capsule(105, 109, 98, 118, 2.6, 0.92);
  vb.capsule(112, 109, 106, 122, 2.5, 0.96);
  vb.capsule(120, 107, 114, 120, 2.6, 0.94);
  // Curved claw tips wrapping down over beam
  vb.feather(98, 118, 96, 124, 101, 127, 2.8, 1.0, 0.55);
  vb.feather(106, 122, 104, 128, 109, 130, 2.8, 1.0, 0.55);

  // 9. Head + Neck + Signature Fanned Harpy Crest Plumes (upper-left, facing left!)
  const hx = 78 + headShiftX;
  const hy = 26 + headShiftY;

  // Neck connecting head to chest/shoulder
  vb.poly(
    [
      [hx - 4, hy + 8],
      [hx + 18, hy + 6],
      [98, 42],
      [74, 46],
    ],
    0.86
  );

  // Rounded crested eagle head / facial disc
  vb.ellipse(hx + 3, hy, 16, 13, -0.15, 0.92);

  // Iconic Harpy double-fanned crest spikes streaming up & back-right (Photo #3!)
  vb.feather(hx - 2, hy - 9, hx - 2, hy - 20, hx + 4, hy - 24, 4.6, 1.1, 0.96);
  vb.feather(hx + 5, hy - 10, hx + 13, hy - 20, hx + 23, hy - 22, 4.8, 1.1, 1.0);
  vb.feather(hx + 10, hy - 7, hx + 22, hy - 15, hx + 35, hy - 14, 4.4, 1.0, 0.96);
  vb.feather(hx + 12, hy - 2, hx + 25, hy - 6, hx + 38, hy - 3, 4.0, 1.0, 0.92);
  vb.feather(hx + 12, hy + 2, hx + 22, hy + 2, hx + 31, hy + 6, 3.4, 1.0, 0.84);

  // Powerful curved hooked raptor beak pointing LEFT
  vb.poly(
    [
      [hx - 10, hy - 3],
      [hx - 24, hy + 0],
      [hx - 29, hy + 11],
      [hx - 24, hy + 14],
      [hx - 20, hy + 6],
      [hx - 10, hy + 6],
    ],
    0.98
  );
  // Crisp notch under hooked beak tip
  vb.ellipse(hx - 18, hy + 10, 4.8, 3.4, 0, 0);

  // Fierce dark eye mask & piercing eye (or crisp closed slit when blinking)
  if (blink) {
    vb.capsule(hx - 9, hy - 1, hx - 1, hy - 1, 1.6, 0);
  } else {
    vb.ellipse(hx - 5, hy - 1, 4.8, 3.4, -0.15, 0);
    vb.ellipse(hx - 5, hy - 1, 1.6, 1.4, 0, 1.0);
  }
}

/**
 * Takeoff wing-beat poses (wings_up / wings_down):
 * Harpy launching off the perch with huge broad splayed-finger wings!
 */
function drawTakeoffHarpy(vb: VectorBuffer, wingsUp: boolean) {
  const lift = wingsUp ? -4 : -10;

  // Perch branch beneath rising talons
  vb.poly(
    [
      [42, 128],
      [158, 122],
      [160, 129],
      [44, 135],
    ],
    0.36
  );

  // Left massive broad wing
  if (wingsUp) {
    // Swept HIGH up-left (inspired by Photo #2!)
    vb.poly(
      [
        [88, 66 + lift],
        [52, 34 + lift],
        [34, 18 + lift],
        [38, 48 + lift],
        [54, 72 + lift],
        [80, 82 + lift],
      ],
      0.86
    );
    // 6 splayed primary flight feathers fanning up-left
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      const bx = 46 - t * 6;
      const by = 28 + lift + t * 24;
      vb.feather(
        bx,
        by,
        bx - 16 + t * 3,
        by - 14 + t * 10,
        bx - 28 + t * 6,
        by - 20 + t * 18,
        5.0,
        1.2,
        0.95
      );
    }
    // Right massive wing swept HIGH up-right
    vb.poly(
      [
        [108, 64 + lift],
        [136, 36 + lift],
        [158, 22 + lift],
        [154, 52 + lift],
        [134, 74 + lift],
        [114, 80 + lift],
      ],
      0.66
    );
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      const bx = 148 + t * 4;
      const by = 30 + lift + t * 22;
      vb.feather(
        bx,
        by,
        bx + 15 - t * 2,
        by - 12 + t * 9,
        bx + 26 - t * 4,
        by - 16 + t * 16,
        4.8,
        1.2,
        0.82
      );
    }
  } else {
    // Powerful downstroke — broad wings arched wide and sweeping DOWN
    vb.poly(
      [
        [88, 62 + lift],
        [52, 52 + lift],
        [24, 70 + lift],
        [28, 96 + lift],
        [58, 94 + lift],
        [84, 82 + lift],
      ],
      0.82
    );
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      const bx = 32 + t * 8;
      const by = 72 + lift + t * 22;
      vb.feather(
        bx,
        by,
        bx - 12,
        by + 8 + t * 6,
        bx - 22 + t * 4,
        by + 16 + t * 10,
        5.0,
        1.2,
        0.94
      );
    }
    vb.poly(
      [
        [110, 62 + lift],
        [146, 52 + lift],
        [174, 70 + lift],
        [170, 96 + lift],
        [140, 94 + lift],
        [114, 82 + lift],
      ],
      0.66
    );
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      const bx = 166 - t * 8;
      const by = 72 + lift + t * 22;
      vb.feather(
        bx,
        by,
        bx + 12,
        by + 8 + t * 6,
        bx + 22 - t * 4,
        by + 16 + t * 10,
        5.0,
        1.2,
        0.84
      );
    }
  }

  // Fanned barred tail beneath body
  vb.poly(
    [
      [90, 94 + lift],
      [112, 94 + lift],
      [122, 134 + lift],
      [82, 134 + lift],
    ],
    0.66
  );
  vb.capsule(87, 114 + lift, 117, 114 + lift, 3.0, 0.38);
  vb.capsule(85, 125 + lift, 119, 125 + lift, 2.8, 0.88);

  // Strong torso & bright belly + dark Harpy breast band
  vb.ellipse(100, 78 + lift, 17, 23, 0, 0.94);
  vb.ellipse(100, 62 + lift, 16, 7.5, 0, 0.45);

  // Rising feathered legs & open talons
  vb.capsule(93, 98 + lift, 90, 114 + lift, 4.2, 0.86);
  vb.capsule(107, 98 + lift, 110, 114 + lift, 4.2, 0.86);

  // Head + flared crown crest + hooked beak facing right
  const hx = 101;
  const hy = 46 + lift;
  vb.ellipse(hx, hy, 12, 10, 0, 0.94);
  vb.feather(hx - 6, hy - 7, hx - 12, hy - 18, hx - 14, hy - 22, 4.6, 1.2, 0.96);
  vb.feather(hx, hy - 9, hx - 2, hy - 20, hx + 2, hy - 24, 4.6, 1.2, 0.98);
  vb.feather(hx + 6, hy - 7, hx + 10, hy - 17, hx + 14, hy - 20, 4.4, 1.2, 0.94);
  // Hooked beak pointing right
  vb.poly(
    [
      [hx + 8, hy - 3],
      [hx + 21, hy - 2],
      [hx + 23, hy + 6],
      [hx + 17, hy + 3],
      [hx + 8, hy + 4],
    ],
    0.98
  );
  vb.ellipse(hx + 5, hy - 1, 3.0, 2.6, 0, 0);
}

/**
 * Soaring Harpy Eagle traced faithfully from Reference Photo #2 (without prey!):
 * Dramatic upturned heroic V-wings with splayed fingered primaries, black chest collar,
 * bright white belly, fanned barred tail trailing left, streamlined head facing right.
 */
function drawFlyingHarpy(vb: VectorBuffer, glide: boolean) {
  const wingDrop = glide ? 14 : 0;

  // 1. Fanned barred tail sweeping back-left (lower-left of Photo #2)
  vb.poly(
    [
      [88, 92],
      [42, 108],
      [48, 122],
      [66, 124],
      [94, 106],
    ],
    0.72
  );
  // Tail bars
  vb.capsule(54, 106, 62, 121, 3.2, 0.36);
  vb.capsule(68, 101, 76, 116, 3.2, 0.36);
  vb.capsule(47, 112, 54, 121, 2.4, 0.92);

  // 2. FAR (right) wing sweeping HIGH UP-AND-RIGHT behind the head (Photo #2!)
  vb.poly(
    [
      [102, 78],
      [112, 46 + wingDrop * 0.5],
      [130, 24 + wingDrop],
      [148, 34 + wingDrop],
      [144, 62 + wingDrop * 0.6],
      [126, 82],
    ],
    0.62
  );
  // 6 bold dark-to-bright finger feathers fanning out along the upper-right wingtip!
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const bx = 128 + t * 14;
    const by = 32 + wingDrop + t * 24;
    vb.feather(
      bx,
      by,
      bx + 12 - t * 2,
      by - 16 + t * 10,
      bx + 18 - t * 4,
      by - 26 + t * 18,
      5.2,
      1.3,
      0.84
    );
  }

  // 3. NEAR (left) HUGE broad wing sweeping HIGH UP-AND-LEFT (Photo #2 signature!)
  vb.poly(
    [
      [98, 86],
      [64, 52 + wingDrop * 0.4],
      [46, 26 + wingDrop],
      [34, 42 + wingDrop * 0.8],
      [46, 72 + wingDrop * 0.5],
      [68, 92 + wingDrop * 0.3],
      [94, 96],
    ],
    0.9
  );
  // Subtle underwing feather barring (Photo #2 pale barred underwing!)
  vb.capsule(54, 54 + wingDrop * 0.4, 78, 84 + wingDrop * 0.2, 2.2, 0.55);
  vb.capsule(45, 62 + wingDrop * 0.5, 68, 86 + wingDrop * 0.3, 2.0, 0.55);

  // 7 dramatic splayed primary "finger" feathers fanning high up-left!
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const bx = 48 - t * 10;
    const by = 32 + wingDrop + t * 28;
    vb.feather(
      bx,
      by,
      bx - 16 + t * 4,
      by - 18 + t * 14,
      bx - 30 + t * 8,
      by - 26 + t * 24,
      4.6,
      1.1,
      0.98
    );
  }

  // 4. Muscular soaring torso & bright white belly
  vb.poly(
    [
      [88, 84],
      [116, 76],
      [126, 86],
      [112, 108],
      [92, 108],
      [84, 96],
    ],
    0.96
  );

  // 5. Iconic BOLD DARK Harpy chest collar separating white belly from pale head!
  vb.poly(
    [
      [108, 74],
      [126, 76],
      [130, 88],
      [118, 92],
      [106, 84],
    ],
    0.44
  );

  // 6. Feathered thighs & tucked talons (flying free, clean silhouette!)
  vb.capsule(95, 106, 98, 120, 4.4, 0.88);
  vb.capsule(107, 104, 112, 118, 4.2, 0.88);
  vb.feather(98, 120, 103, 125, 107, 124, 3.0, 1.0, 0.72);
  vb.feather(112, 118, 116, 123, 120, 121, 3.0, 1.0, 0.72);

  // 7. Streamlined Harpy head thrust forward to the right + crest + hooked beak
  const hx = 132;
  const hy = 78;
  vb.ellipse(hx, hy, 12, 9, -0.1, 0.94);
  // Swept-back crest plumes in airflow
  vb.feather(hx - 4, hy - 6, hx - 12, hy - 12, hx - 18, hy - 14, 4.2, 1.1, 0.94);
  vb.feather(hx - 2, hy - 4, hx - 10, hy - 8, hx - 16, hy - 9, 3.8, 1.0, 0.88);
  // Sharp hooked eagle beak pointing right
  vb.poly(
    [
      [hx + 8, hy - 3],
      [hx + 20, hy - 1],
      [hx + 22, hy + 6],
      [hx + 16, hy + 3],
      [hx + 8, hy + 4],
    ],
    0.98
  );
  // Piercing dark eye
  vb.ellipse(hx + 5, hy - 1, 3.0, 2.4, 0, 0);
}

/**
 * Synchronously rasterizes a Harpy Eagle pose into a `cols × rows` ASCII grid
 * using 2x supersampling + edge contour enhancement, capped at <= 1450 cells.
 */
export function rasterizeHarpyPose(
  pose: HarpyPose,
  cols = 68,
  rows = 32,
  maxCells = 1450
): RasterizedPose {
  const ss = 2;
  const vb = new VectorBuffer(cols * ss, rows * ss);

  switch (pose) {
    case "perch":
      drawPerchedHarpy(vb, false, false);
      break;
    case "perch_blink":
      drawPerchedHarpy(vb, true, false);
      break;
    case "perch_look":
      drawPerchedHarpy(vb, false, true);
      break;
    case "wings_up":
      drawTakeoffHarpy(vb, true);
      break;
    case "wings_down":
      drawTakeoffHarpy(vb, false);
      break;
    case "fly_side":
      drawFlyingHarpy(vb, false);
      break;
    case "fly_side_glide":
      drawFlyingHarpy(vb, true);
      break;
  }

  vb.enhanceEdges(0.22);

  const cells: HarpyCell[] = [];
  const rampLen = BRIGHTNESS_RAMP.length;

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      let sum = 0;
      let cov = 0;
      for (let dy = 0; dy < ss; dy++) {
        for (let dx = 0; dx < ss; dx++) {
          const idx = (row * ss + dy) * vb.w + (col * ss + dx);
          if (vb.mask[idx]) {
            sum += vb.buf[idx];
            cov++;
          }
        }
      }
      if (cov === 0) continue;

      const avg = sum / (ss * ss);
      // Keep silhouette pixels clearly legible (at least `:`/`+`, never vanishing dust)
      const lum = Math.min(1, Math.max(0.32, avg));
      const rampIdx = Math.min(
        rampLen - 1,
        Math.max(2, Math.round(lum * (rampLen - 1)))
      );
      const ch = BRIGHTNESS_RAMP[rampIdx];

      cells.push({
        col,
        row,
        nx: col / Math.max(1, cols - 1) - 0.5,
        ny: row / Math.max(1, rows - 1) - 0.5,
        ch,
        bright: lum,
        seed: hashSeed(col, row),
      });
    }
  }

  if (cells.length > maxCells) {
    const step = cells.length / maxCells;
    const sampled: HarpyCell[] = [];
    for (let i = 0; i < maxCells; i++) {
      sampled.push(cells[Math.floor(i * step)]);
    }
    return { pose, cols, rows, cells: sampled };
  }

  return { pose, cols, rows, cells };
}

export function buildAllHarpyPoses(
  cols = 68,
  rows = 32
): Record<HarpyPose, RasterizedPose> {
  return {
    perch: rasterizeHarpyPose("perch", cols, rows),
    perch_blink: rasterizeHarpyPose("perch_blink", cols, rows),
    perch_look: rasterizeHarpyPose("perch_look", cols, rows),
    wings_up: rasterizeHarpyPose("wings_up", cols, rows),
    wings_down: rasterizeHarpyPose("wings_down", cols, rows),
    fly_side: rasterizeHarpyPose("fly_side", cols, rows),
    fly_side_glide: rasterizeHarpyPose("fly_side_glide", cols, rows),
  };
}
