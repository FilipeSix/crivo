/**
 * Harpy Eagle (Harpia harpyja) art module.
 * - Large background poses are rasterized synchronously from crisp 200x150 vector
 *   silhouettes + feather shading into a brightness-mapped ASCII cell grid (" .·:+*#█").
 * - Sidebar head (4 lines) and Estante sleeping perch are hand-tuned ASCII.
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

/** 4-line Harpy Eagle head for the Sidebar (crested crown + raptor eye + ❯ beak) */
export const SIDEBAR_HARPY_HEAD = [
  " \\\\│/",
  "=(o ❯",
  " /▓\\",
  "  ' '",
].join("\n");

/** Perched sleeping Harpy Eagle for Estante empty state (closed eye `-`, branch, barred tail) */
export const ESTANTE_SLEEPING_HARPY = [
  "        \\\\│/      z ",
  "       =( - ❯      Z",
  "        /▓▓▓\\       ",
  "       │▓▓█▓▓│      ",
  "       │▒▒▒▒▒│      ",
  "        \\░░░/       ",
  "  ───────┴─┴─────── ",
  "         │▓│        ",
  "         │░│        ",
  "         └─┘        ",
].join("\n");

function hashSeed(col: number, row: number): number {
  const n = Math.sin(col * 127.1 + row * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function drawCrest(
  ctx: CanvasRenderingContext2D,
  hx: number,
  hy: number,
  angleOffset = 0
) {
  // Iconic Harpy double-fanned erectile crown crest feathers
  const feathers = [
    { ang: -2.45, len: 24, w: 4.5, tone: "#d8d8d8" },
    { ang: -2.18, len: 29, w: 5.0, tone: "#f0f0f0" },
    { ang: -1.92, len: 26, w: 4.8, tone: "#cccccc" },
    { ang: -1.62, len: 21, w: 4.5, tone: "#b8b8b8" },
    { ang: -1.32, len: 24, w: 4.6, tone: "#e8e8e8" },
    { ang: -1.04, len: 19, w: 4.0, tone: "#c8c8c8" },
  ];

  for (const f of feathers) {
    const a = f.ang + angleOffset;
    const tx = hx + Math.cos(a) * f.len;
    const ty = hy + Math.sin(a) * f.len;
    const px = -Math.sin(a) * f.w;
    const py = Math.cos(a) * f.w;

    ctx.fillStyle = f.tone;
    ctx.beginPath();
    ctx.moveTo(hx - px * 0.5, hy - py * 0.5);
    ctx.quadraticCurveTo(
      hx + Math.cos(a) * f.len * 0.55 - px * 0.7,
      hy + Math.sin(a) * f.len * 0.55 - py * 0.7,
      tx,
      ty
    );
    ctx.quadraticCurveTo(
      hx + Math.cos(a) * f.len * 0.55 + px * 0.7,
      hy + Math.sin(a) * f.len * 0.55 + py * 0.7,
      hx + px * 0.5,
      hy + py * 0.5
    );
    ctx.closePath();
    ctx.fill();
  }
}

function drawBeakAndEye(
  ctx: CanvasRenderingContext2D,
  hx: number,
  hy: number,
  blink: boolean,
  lookLeft = false
) {
  const dir = lookLeft ? -1 : 1;

  // Facial disc ruff (owl-like Harpy ruff)
  ctx.fillStyle = "#c8c8c8";
  ctx.beginPath();
  ctx.ellipse(hx, hy, 14, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle crown shadow
  ctx.fillStyle = "#949494";
  ctx.beginPath();
  ctx.ellipse(hx - dir * 2, hy + 4, 11, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hooked raptor beak
  ctx.fillStyle = "#f2f2f2";
  ctx.beginPath();
  ctx.moveTo(hx + dir * 10, hy - 4);
  ctx.quadraticCurveTo(hx + dir * 25, hy - 5, hx + dir * 27, hy + 6);
  ctx.quadraticCurveTo(hx + dir * 21, hy + 2, hx + dir * 14, hy + 4);
  ctx.lineTo(hx + dir * 9, hy + 3);
  ctx.closePath();
  ctx.fill();

  // Lower mandible
  ctx.fillStyle = "#a0a0a0";
  ctx.beginPath();
  ctx.moveTo(hx + dir * 10, hy + 3);
  ctx.lineTo(hx + dir * 20, hy + 4);
  ctx.lineTo(hx + dir * 11, hy + 7);
  ctx.closePath();
  ctx.fill();

  // Eye
  const ex = hx + dir * 6;
  const ey = hy - 2;
  if (blink) {
    ctx.fillStyle = "#181818";
    ctx.fillRect(ex - 4, ey - 1, 8, 2.5);
  } else {
    ctx.fillStyle = "#141414";
    ctx.beginPath();
    ctx.arc(ex, ey, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(ex + dir * 0.8, ey - 0.8, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBranch(ctx: CanvasRenderingContext2D, y: number) {
  ctx.fillStyle = "#7a7a7a";
  ctx.beginPath();
  ctx.moveTo(36, y + 4);
  ctx.quadraticCurveTo(100, y - 3, 168, y + 3);
  ctx.lineTo(166, y + 10);
  ctx.quadraticCurveTo(100, y + 4, 38, y + 11);
  ctx.closePath();
  ctx.fill();

  // Small twig fork on right
  ctx.fillStyle = "#626262";
  ctx.beginPath();
  ctx.moveTo(138, y + 2);
  ctx.lineTo(156, y - 8);
  ctx.lineTo(158, y - 4);
  ctx.lineTo(143, y + 5);
  ctx.closePath();
  ctx.fill();
}

function drawSpreadWing(
  ctx: CanvasRenderingContext2D,
  side: -1 | 1,
  shoulderX: number,
  shoulderY: number,
  upward: boolean
) {
  // Broad rounded forest-eagle wing with slotted fingered primaries
  ctx.save();
  ctx.translate(shoulderX, shoulderY);
  if (side === -1) ctx.scale(-1, 1);

  const tipY = upward ? -44 : 18;
  const midY = upward ? -34 : -10;
  const trailY = upward ? 12 : 42;

  // Main wing covert mass
  const grad = ctx.createLinearGradient(0, midY, 82, trailY);
  grad.addColorStop(0, "#d4d4d4");
  grad.addColorStop(0.55, "#9c9c9c");
  grad.addColorStop(1, "#6e6e6e");
  ctx.fillStyle = grad;

  ctx.beginPath();
  ctx.moveTo(0, -6);
  ctx.bezierCurveTo(28, midY - 12, 62, tipY - 6, 84, tipY);
  ctx.bezierCurveTo(78, tipY + 18, 66, trailY + 4, 38, trailY);
  ctx.bezierCurveTo(20, trailY + 2, 8, 18, 0, 16);
  ctx.closePath();
  ctx.fill();

  // 6 distinct splayed primary flight feathers ("fingers")
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const bx = 66 - t * 14;
    const by = tipY + 2 + t * (trailY - tipY - 8);
    const angle = (upward ? -0.45 : 0.12) + t * 0.65;
    const len = 22 - t * 4;

    ctx.fillStyle = i % 2 === 0 ? "#ededed" : "#b8b8b8";
    ctx.beginPath();
    ctx.moveTo(bx, by - 2.6);
    ctx.lineTo(bx + Math.cos(angle) * len, by + Math.sin(angle) * len);
    ctx.lineTo(bx - 2, by + 3.2);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle wing covert feather bar
  ctx.fillStyle = "#5a5a5a";
  ctx.beginPath();
  ctx.moveTo(8, 2);
  ctx.quadraticCurveTo(38, (midY + trailY) * 0.35, 64, (tipY + trailY) * 0.45);
  ctx.lineTo(60, (tipY + trailY) * 0.45 + 6);
  ctx.quadraticCurveTo(36, (midY + trailY) * 0.35 + 7, 6, 9);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawPerchBody(
  ctx: CanvasRenderingContext2D,
  yOffset: number,
  foldedWings: boolean
) {
  const cy = 78 + yOffset;

  // Long barred Harpy tail below branch
  ctx.fillStyle = "#969696";
  ctx.beginPath();
  ctx.moveTo(80, cy + 28);
  ctx.lineTo(100, cy + 28);
  ctx.lineTo(95, cy + 66);
  ctx.lineTo(74, cy + 66);
  ctx.closePath();
  ctx.fill();

  // Dark horizontal Harpy tail bars
  ctx.fillStyle = "#484848";
  ctx.fillRect(76, cy + 38, 22, 5);
  ctx.fillRect(75, cy + 50, 21, 5);

  if (foldedWings) {
    // Broad folded left wing/back mantle
    const wingGrad = ctx.createLinearGradient(66, cy - 30, 96, cy + 32);
    wingGrad.addColorStop(0, "#b8b8b8");
    wingGrad.addColorStop(0.5, "#828282");
    wingGrad.addColorStop(1, "#5c5c5c");
    ctx.fillStyle = wingGrad;
    ctx.beginPath();
    ctx.moveTo(92, cy - 30);
    ctx.bezierCurveTo(66, cy - 20, 62, cy + 10, 74, cy + 36);
    ctx.lineTo(94, cy + 28);
    ctx.closePath();
    ctx.fill();
  }

  // Powerful bright chest & belly
  const bellyGrad = ctx.createLinearGradient(86, cy - 12, 122, cy + 26);
  bellyGrad.addColorStop(0, "#f2f2f2");
  bellyGrad.addColorStop(0.7, "#d0d0d0");
  bellyGrad.addColorStop(1, "#9a9a9a");
  ctx.fillStyle = bellyGrad;
  ctx.beginPath();
  ctx.ellipse(104, cy + 5, 19, 27, -0.1, 0, Math.PI * 2);
  ctx.fill();

  // Iconic bold dark Harpy chest band
  ctx.fillStyle = "#4a4a4a";
  ctx.beginPath();
  ctx.moveTo(84, cy - 22);
  ctx.quadraticCurveTo(104, cy - 13, 122, cy - 20);
  ctx.lineTo(123, cy - 7);
  ctx.quadraticCurveTo(104, cy + 1, 83, cy - 8);
  ctx.closePath();
  ctx.fill();

  // Feathered upper legs (tarsi) & strong curved talons
  ctx.fillStyle = "#d8d8d8";
  ctx.fillRect(92, cy + 24, 9, 12);
  ctx.fillRect(108, cy + 24, 9, 12);

  ctx.fillStyle = "#f0f0f0";
  for (const tx of [96, 112]) {
    ctx.beginPath();
    ctx.moveTo(tx - 5, cy + 36);
    ctx.lineTo(tx + 5, cy + 36);
    ctx.lineTo(tx + 7, cy + 42);
    ctx.lineTo(tx - 6, cy + 42);
    ctx.closePath();
    ctx.fill();
  }
}

function drawFlyingProfile(ctx: CanvasRenderingContext2D, glide: boolean) {
  // Soaring Harpy in side profile (facing right)
  const wingTilt = glide ? 12 : 0;

  // Fanned barred tail streaming left
  ctx.fillStyle = "#a8a8a8";
  ctx.beginPath();
  ctx.moveTo(68, 72);
  ctx.lineTo(18, 60);
  ctx.lineTo(14, 76);
  ctx.lineTo(22, 92);
  ctx.lineTo(68, 86);
  ctx.closePath();
  ctx.fill();

  // Tail bars
  ctx.fillStyle = "#525252";
  ctx.fillRect(28, 64, 7, 25);
  ctx.fillRect(44, 67, 7, 22);

  // Far (upper) wing sweeping high up-back
  const upGrad = ctx.createLinearGradient(86, 16 + wingTilt, 122, 68);
  upGrad.addColorStop(0, "#ededed");
  upGrad.addColorStop(0.55, "#b0b0b0");
  upGrad.addColorStop(1, "#707070");
  ctx.fillStyle = upGrad;
  ctx.beginPath();
  ctx.moveTo(80, 68);
  ctx.bezierCurveTo(72, 36 + wingTilt, 96, 12 + wingTilt, 134, 14 + wingTilt);
  ctx.bezierCurveTo(136, 36 + wingTilt, 128, 56, 112, 68);
  ctx.closePath();
  ctx.fill();

  // Upper wing fingered primary tips
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const bx = 128 + t * 8;
    const by = 16 + wingTilt + t * 24;
    ctx.fillStyle = i % 2 === 0 ? "#ffffff" : "#c6c6c6";
    ctx.beginPath();
    ctx.moveTo(bx - 4, by - 2);
    ctx.lineTo(bx + 20 - t * 4, by - 8 + t * 14);
    ctx.lineTo(bx - 2, by + 3.5);
    ctx.closePath();
    ctx.fill();
  }

  // Streamlined torso
  const bodyGrad = ctx.createLinearGradient(64, 64, 134, 90);
  bodyGrad.addColorStop(0, "#9c9c9c");
  bodyGrad.addColorStop(0.5, "#e2e2e2");
  bodyGrad.addColorStop(1, "#b4b4b4");
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.ellipse(100, 77, 34, 13, -0.08, 0, Math.PI * 2);
  ctx.fill();

  // Dark Harpy breast band in flight
  ctx.fillStyle = "#484848";
  ctx.beginPath();
  ctx.ellipse(116, 75, 9, 12, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Tucked talons beneath belly
  ctx.fillStyle = "#d8d8d8";
  ctx.beginPath();
  ctx.moveTo(86, 86);
  ctx.lineTo(100, 96);
  ctx.lineTo(106, 91);
  ctx.lineTo(96, 85);
  ctx.closePath();
  ctx.fill();

  // Near (lower) wing sweeping down & back
  const lowGrad = ctx.createLinearGradient(88, 76, 52, 136 - wingTilt);
  lowGrad.addColorStop(0, "#e6e6e6");
  lowGrad.addColorStop(0.55, "#a6a6a6");
  lowGrad.addColorStop(1, "#666666");
  ctx.fillStyle = lowGrad;
  ctx.beginPath();
  ctx.moveTo(110, 78);
  ctx.bezierCurveTo(106, 108 - wingTilt, 84, 132 - wingTilt, 50, 134 - wingTilt);
  ctx.bezierCurveTo(46, 114 - wingTilt, 58, 92, 76, 80);
  ctx.closePath();
  ctx.fill();

  // Lower wing splayed primary tips
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const bx = 54 + t * 14;
    const by = 132 - wingTilt - t * 22;
    ctx.fillStyle = i % 2 === 0 ? "#f4f4f4" : "#b8b8b8";
    ctx.beginPath();
    ctx.moveTo(bx + 3, by - 2);
    ctx.lineTo(bx - 18 + t * 4, by + 10 - t * 8);
    ctx.lineTo(bx + 4, by + 3.5);
    ctx.closePath();
    ctx.fill();
  }

  // Head + streaming Harpy crest + hooked beak
  drawCrest(ctx, 132, 62, -0.35);
  drawBeakAndEye(ctx, 136, 68, false, false);
}

function drawVectorPose(ctx: CanvasRenderingContext2D, pose: HarpyPose) {
  ctx.clearRect(0, 0, 200, 150);

  switch (pose) {
    case "perch":
    case "perch_blink":
    case "perch_look": {
      drawBranch(ctx, 114);
      drawPerchBody(ctx, 0, true);
      const lookLeft = pose === "perch_look";
      drawCrest(ctx, 105, 34, lookLeft ? 0.25 : 0);
      drawBeakAndEye(ctx, 106, 40, pose === "perch_blink", lookLeft);
      break;
    }
    case "wings_up": {
      drawBranch(ctx, 116);
      drawSpreadWing(ctx, -1, 90, 58, true);
      drawSpreadWing(ctx, 1, 114, 58, true);
      drawPerchBody(ctx, -2, false);
      drawCrest(ctx, 105, 32, -0.05);
      drawBeakAndEye(ctx, 106, 38, false, false);
      break;
    }
    case "wings_down": {
      drawBranch(ctx, 120);
      drawSpreadWing(ctx, -1, 90, 56, false);
      drawSpreadWing(ctx, 1, 114, 56, false);
      drawPerchBody(ctx, -7, false);
      drawCrest(ctx, 105, 27, 0.05);
      drawBeakAndEye(ctx, 106, 33, false, false);
      break;
    }
    case "fly_side": {
      drawFlyingProfile(ctx, false);
      break;
    }
    case "fly_side_glide": {
      drawFlyingProfile(ctx, true);
      break;
    }
  }
}

/**
 * Fallback cell generator when HTMLCanvasElement 2D context is unavailable (e.g. jsdom).
 */
function fallbackRaster(
  pose: HarpyPose,
  cols: number,
  rows: number
): RasterizedPose {
  const artLines = ESTANTE_SLEEPING_HARPY.split("\n");
  const cells: HarpyCell[] = [];
  const startCol = Math.floor((cols - 20) / 2);
  const startRow = Math.floor((rows - artLines.length) / 2);

  artLines.forEach((line, rIdx) => {
    Array.from(line).forEach((ch, cIdx) => {
      if (ch.trim()) {
        const col = Math.max(0, Math.min(cols - 1, startCol + cIdx));
        const row = Math.max(0, Math.min(rows - 1, startRow + rIdx));
        cells.push({
          col,
          row,
          nx: col / Math.max(1, cols - 1) - 0.5,
          ny: row / Math.max(1, rows - 1) - 0.5,
          ch,
          bright: 0.8,
          seed: hashSeed(col, row),
        });
      }
    });
  });

  return { pose, cols, rows, cells };
}

/**
 * Synchronously rasterizes a Harpy vector pose into a `cols × rows` ASCII grid
 * capped at <= 1500 non-empty cells for smooth 30fps performance on modest GPUs.
 */
export function rasterizeHarpyPose(
  pose: HarpyPose,
  cols = 68,
  rows = 32,
  maxCells = 1450
): RasterizedPose {
  if (typeof document === "undefined") {
    return fallbackRaster(pose, cols, rows);
  }

  const canvas = document.createElement("canvas");
  canvas.width = cols;
  canvas.height = rows;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  } catch {
    return fallbackRaster(pose, cols, rows);
  }
  if (!ctx) return fallbackRaster(pose, cols, rows);

  ctx.save();
  ctx.scale(cols / 200, rows / 150);
  drawVectorPose(ctx, pose);
  ctx.restore();

  const img = ctx.getImageData(0, 0, cols, rows).data;
  const cells: HarpyCell[] = [];
  const rampLen = BRIGHTNESS_RAMP.length;

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const idx = (row * cols + col) * 4;
      const r = img[idx];
      const g = img[idx + 1];
      const b = img[idx + 2];
      const a = img[idx + 3];
      if (a < 38) continue;

      const lum = ((0.299 * r + 0.587 * g + 0.114 * b) / 255) * (a / 255);
      const rampIdx = Math.min(
        rampLen - 1,
        Math.max(1, Math.round(lum * (rampLen - 1)))
      );
      const ch = BRIGHTNESS_RAMP[rampIdx];
      if (ch === " ") continue;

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

  // Enforce GPU budget (<= 1500 animated cells)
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
