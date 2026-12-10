export const LANTERN_SPIN_SPRITE_SRC = '/assets/lantern-spin-sprite.webp?v=lan1';
export const LANTERN_SPIN_SPRITE_META = {
  frames: 24,
  cols: 6,
  rows: 4,
  tileW: 224,
  tileH: 288,
} as const;

/** Exact 120-frame (3°/step) phase-locked 4K-sourced 360° 7-forged-medallion golden Wish Tree turntable */
export const WISH_TREE_STUDIO_SRC = '/assets/wish-tree-studio.webp?v=vd7_120';
export const WISH_TREE_TURNTABLE_BIN = '/assets/wish-tree-360.bin?v=vd7_120';
export const WISH_TREE_TURNTABLE_FRAMES = 120;

/** Exact measured turntable vertical axis X (%) across front & back faces of wish-tree-360.bin */
export const WISH_TREE_PIVOT_X_PCT = 50.5;

/** Exact measured recessed inner portrait dish diameter as % of the forged brass coin's outer diameter */
export const FORGED_COIN_INNER_RATIO_PCT = 76.5;

export interface TreeBranchMedallionSlot {
  slotIndex: number;
  label: string;
  /** Exact sub-pixel calibrated center of the real forged brass coin on 720x1280 plate */
  xPct: number;
  yPct: number;
  /** Exact measured outer brass rim diameter (% of 720px width) */
  diamPct: number;
}

/** 7 sub-pixel calibrated forged brushed-brass medallions on 0° Front Face (k=0) */
export const WISH_TREE_FRONT_SLOTS: readonly TreeBranchMedallionSlot[] = [
  { slotIndex: 0, label: 'Crown',       xPct: 50.35, yPct: 21.88, diamPct: 11.53 },
  { slotIndex: 1, label: 'Upper Left',  xPct: 27.99, yPct: 29.14, diamPct: 11.81 },
  { slotIndex: 2, label: 'Upper Right', xPct: 73.26, yPct: 29.30, diamPct: 11.81 },
  { slotIndex: 3, label: 'Mid Left',    xPct: 14.31, yPct: 42.70, diamPct: 11.67 },
  { slotIndex: 4, label: 'Mid Right',   xPct: 86.04, yPct: 43.36, diamPct: 11.81 },
  { slotIndex: 5, label: 'Lower Left',  xPct: 27.78, yPct: 57.62, diamPct: 11.67 },
  { slotIndex: 6, label: 'Lower Right', xPct: 73.33, yPct: 57.73, diamPct: 11.53 },
] as const;

/** 7 sub-pixel calibrated forged brushed-brass medallions on 180° Back Face (k=60) */
export const WISH_TREE_BACK_SLOTS: readonly TreeBranchMedallionSlot[] = [
  { slotIndex: 0, label: 'Crown',       xPct: 50.97, yPct: 21.95, diamPct: 11.67 },
  { slotIndex: 1, label: 'Upper Left',  xPct: 27.01, yPct: 29.18, diamPct: 11.67 },
  { slotIndex: 2, label: 'Upper Right', xPct: 74.24, yPct: 29.34, diamPct: 11.39 },
  { slotIndex: 3, label: 'Mid Left',    xPct: 13.75, yPct: 43.12, diamPct: 11.53 },
  { slotIndex: 4, label: 'Mid Right',   xPct: 86.60, yPct: 42.93, diamPct: 11.25 },
  { slotIndex: 5, label: 'Lower Left',  xPct: 27.01, yPct: 57.58, diamPct: 11.11 },
  { slotIndex: 6, label: 'Lower Right', xPct: 73.96, yPct: 57.66, diamPct: 10.83 },
] as const;

export const WISH_TREE_SLOTS_PER_SIDE = WISH_TREE_FRONT_SLOTS.length;
