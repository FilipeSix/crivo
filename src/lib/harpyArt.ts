import {
  ESTANTE_SLEEPING_HARPY_BRAILLE,
  HARPY_BRAILLE_POSES,
  SIDEBAR_HARPY_BRAILLE,
  type BraillePoseData,
} from "./harpyBrailleData";

/**
 * Harpy Eagle (Harpia harpyja) high-detail Unicode Braille art module.
 * Each cell packs 2x4 subpixels (8x higher resolution than classic ASCII)
 * generated from the reference Harpy Eagle photographs with Atkinson dithering
 * and silhouette edge enhancement.
 */

export type HarpyPose = keyof typeof HARPY_BRAILLE_POSES;

export interface HarpyCell {
  /** Grid column (0..cols-1) */
  col: number;
  /** Grid row (0..rows-1) */
  row: number;
  /** Normalized position -0.5..0.5 relative to pose center */
  nx: number;
  ny: number;
  /** Unicode Braille glyph (U+2800..U+28FF) */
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

export const MATERIALIZE_RAMP = ["⠁", "⠃", "⠇", "⠏", "⠟", "⠿"];
export const DISSOLVE_RAMP = ["⣿", "⣷", "⣶", "⣤", "⣀", "⠄", " "];

/** 6-line photorealistic Braille Harpy Eagle head for the Sidebar */
export const SIDEBAR_HARPY_HEAD = SIDEBAR_HARPY_BRAILLE;

/** Photorealistic Braille perched sleeping Harpy Eagle for Estante empty state */
export const ESTANTE_SLEEPING_HARPY = ESTANTE_SLEEPING_HARPY_BRAILLE;

/**
 * Mirrors a Unicode Braille character horizontally (swapping left & right dot columns)
 * so flipped poses preserve exact 2x4 subpixel fidelity.
 */
export function mirrorBrailleChar(ch: string): string {
  const code = ch.charCodeAt(0);
  if (code < 0x2800 || code > 0x28ff) return ch;
  const b = code - 0x2800;
  const mirrored =
    ((b & 0x01) << 3) |
    ((b & 0x08) >> 3) |
    ((b & 0x02) << 3) |
    ((b & 0x10) >> 3) |
    ((b & 0x04) << 3) |
    ((b & 0x20) >> 3) |
    ((b & 0x40) << 1) |
    ((b & 0x80) >> 1);
  return String.fromCharCode(0x2800 + mirrored);
}

function hashSeed(col: number, row: number): number {
  const n = Math.sin(col * 127.1 + row * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function parseBraillePose(
  pose: HarpyPose,
  data: BraillePoseData,
  maxCells = 1450
): RasterizedPose {
  const cells: HarpyCell[] = [];
  const { cols, rows, chars, bright } = data;

  for (let row = 0; row < rows; row++) {
    const line = chars[row] ?? "";
    const bLine = bright[row] ?? "";
    for (let col = 0; col < cols; col++) {
      const ch = line[col];
      if (!ch || ch === " " || ch === "\u2800") continue;
      const bDigit = Number(bLine[col] ?? "6");
      const lum = Math.max(0.25, Math.min(1, (Number.isFinite(bDigit) ? bDigit : 6) / 9));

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

/**
 * Returns a parsed high-detail Braille Harpy pose capped at <= 1450 cells.
 */
export function rasterizeHarpyPose(
  pose: HarpyPose,
  _cols?: number,
  _rows?: number,
  maxCells = 1450
): RasterizedPose {
  return parseBraillePose(pose, HARPY_BRAILLE_POSES[pose], maxCells);
}

export function buildAllHarpyPoses(): Record<HarpyPose, RasterizedPose> {
  return {
    perch: rasterizeHarpyPose("perch"),
    perch_blink: rasterizeHarpyPose("perch_blink"),
    perch_look: rasterizeHarpyPose("perch_look"),
    wings_up: rasterizeHarpyPose("wings_up"),
    wings_down: rasterizeHarpyPose("wings_down"),
    fly_side: rasterizeHarpyPose("fly_side"),
    fly_side_glide: rasterizeHarpyPose("fly_side_glide"),
  };
}
