import type { Friend } from '../types';
import { daysUntilAnnualDate } from '../lib/dates';

export type CoinPillPlacement =
  | 'top'
  | 'bottom'
  | 'bottomLeft'
  | 'bottomRight';

export interface BuddedCoinSlotSpec {
  slotIndex: number;
  clockLabel: string;
  branchName: string;
  /** Exact sub-pixel measured center on 720x1280 wreath-studio-final.jpg */
  xPct: number;
  yPct: number;
  /** Exact measured outer brass coin diameter as % of 720px width */
  outerDiamPct: number;
  /** Exact measured recessed inner dish diameter as % of outer brass coin diameter */
  innerRatioPct: number;
  /** Smart non-clipping radial pill anchor */
  pillPlacement: CoinPillPlacement;
  /** Precomputed native 1080x1920 normal-blend backlit branch & razor-thin coin rim PNG */
  glowSrc: string;
  /** Traced centerline points (in 720x1280 viewBox coords) along the real sculpted branch stem */
  stemPoints: ReadonlyArray<readonly [number, number]>;
}

/** Native 1080x1920 razor-sharp settled studio plate (0px shift from frame 359) */
export const SETTLED_PLATE_1080P_SRC = '/assets/wreath-studio-1080p.jpg?v=hd5';

/** Exact sub-pixel measured center Tree-of-Life medallion on 9:16 plate */
export const CENTER_MEDALLION = {
  xPct: 50.0,
  yPct: 48.63,
  outerDiamPct: 32.78,
  glowSrc: '/assets/branch-glows/center_tree_glow.png?v=hd5',
} as const;

export const BUDDED_COIN_SLOTS: readonly BuddedCoinSlotSpec[] = [
  {
    slotIndex: 0,
    clockLabel: '12:00',
    branchName: 'North Crown',
    xPct: 50.83,
    yPct: 26.99,
    outerDiamPct: 13.33,
    innerRatioPct: 71.9,
    pillPlacement: 'top',
    glowSrc: '/assets/branch-glows/branch_0.png?v=hd5',
    stemPoints: [
      [362.5, 506.5],
      [369.3, 492.0],
      [368.4, 477.4],
      [362.6, 462.6],
      [367.0, 448.1],
      [377.2, 433.7],
      [371.4, 418.9],
      [363.9, 404.1],
      [365.0, 389.5],
    ],
  },
  {
    slotIndex: 1,
    clockLabel: '1:30',
    branchName: 'Northeast',
    xPct: 79.1,
    yPct: 33.44,
    outerDiamPct: 13.75,
    innerRatioPct: 72.2,
    pillPlacement: 'top',
    glowSrc: '/assets/branch-glows/branch_1.png?v=hd5',
    stemPoints: [
      [445.0, 543.6],
      [458.1, 534.8],
      [468.8, 523.5],
      [476.8, 509.3],
      [491.4, 502.2],
      [507.8, 497.0],
      [519.0, 486.2],
      [525.3, 470.1],
      [536.2, 459.0],
    ],
  },
  {
    slotIndex: 2,
    clockLabel: '3:00',
    branchName: 'East',
    xPct: 91.04,
    yPct: 49.38,
    outerDiamPct: 14.17,
    innerRatioPct: 74.0,
    pillPlacement: 'bottomRight',
    glowSrc: '/assets/branch-glows/branch_2.png?v=hd5',
    stemPoints: [
      [475.9, 626.2],
      [492.6, 623.7],
      [509.4, 618.7],
      [526.1, 614.8],
      [542.3, 627.5],
      [558.6, 635.9],
      [575.3, 630.7],
      [592.1, 624.8],
      [608.5, 630.5],
    ],
  },
  {
    slotIndex: 3,
    clockLabel: '4:30',
    branchName: 'Southeast',
    xPct: 78.47,
    yPct: 65.78,
    outerDiamPct: 14.44,
    innerRatioPct: 74.5,
    pillPlacement: 'bottom',
    glowSrc: '/assets/branch-glows/branch_3.png?v=hd5',
    stemPoints: [
      [439.2, 707.3],
      [450.7, 719.9],
      [465.6, 729.2],
      [482.6, 736.7],
      [485.0, 757.8],
      [488.6, 777.7],
      [503.2, 787.4],
      [520.9, 794.2],
      [532.2, 806.9],
    ],
  },
  {
    slotIndex: 4,
    clockLabel: '6:00',
    branchName: 'South Ember',
    xPct: 49.38,
    yPct: 72.15,
    outerDiamPct: 14.03,
    innerRatioPct: 71.8,
    pillPlacement: 'bottom',
    glowSrc: '/assets/branch-glows/branch_4.png?v=hd5',
    stemPoints: [
      [358.3, 738.5],
      [349.8, 755.7],
      [360.9, 773.2],
      [366.5, 790.6],
      [351.2, 807.7],
      [345.3, 824.9],
      [348.1, 842.2],
      [356.5, 859.7],
      [356.2, 877.0],
    ],
  },
  {
    slotIndex: 5,
    clockLabel: '7:30',
    branchName: 'Southwest',
    xPct: 21.32,
    yPct: 65.0,
    outerDiamPct: 13.61,
    innerRatioPct: 70.4,
    pillPlacement: 'bottom',
    glowSrc: '/assets/branch-glows/branch_5.png?v=hd5',
    stemPoints: [
      [278.6, 705.1],
      [263.9, 714.1],
      [256.4, 730.0],
      [246.6, 743.7],
      [224.5, 745.3],
      [208.7, 753.1],
      [203.4, 771.2],
      [198.3, 789.6],
      [185.1, 800.0],
    ],
  },
  {
    slotIndex: 6,
    clockLabel: '9:00',
    branchName: 'West',
    xPct: 10.97,
    yPct: 48.95,
    outerDiamPct: 13.33,
    innerRatioPct: 72.9,
    pillPlacement: 'bottomLeft',
    glowSrc: '/assets/branch-glows/branch_6.png?v=hd5',
    stemPoints: [
      [244.0, 624.2],
      [228.8, 618.9],
      [213.8, 626.7],
      [198.7, 631.2],
      [183.4, 616.4],
      [168.2, 611.5],
      [153.2, 620.2],
      [138.1, 625.8],
      [123.0, 625.9],
    ],
  },
  {
    slotIndex: 7,
    clockLabel: '10:30',
    branchName: 'Northwest',
    xPct: 23.4,
    yPct: 33.44,
    outerDiamPct: 12.92,
    innerRatioPct: 74.2,
    pillPlacement: 'top',
    glowSrc: '/assets/branch-glows/branch_7.png?v=hd5',
    stemPoints: [
      [278.6, 539.8],
      [275.9, 522.5],
      [258.2, 519.8],
      [242.8, 514.9],
      [240.4, 497.2],
      [239.1, 478.4],
      [223.9, 473.2],
      [207.8, 469.1],
      [198.3, 458.3],
    ],
  },
] as const;

/** Build a smooth quadratic-midpoint SVG path string from traced branch stem points */
export function buildSmoothBranchSvgPath(
  pts: ReadonlyArray<readonly [number, number]>
): string {
  if (pts.length < 2) return '';
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = ((pts[i][0] + pts[i + 1][0]) / 2).toFixed(1);
    const my = ((pts[i][1] + pts[i + 1][1]) / 2).toFixed(1);
    d += ` Q ${pts[i][0]} ${pts[i][1]} ${mx} ${my}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last[0]} ${last[1]}`;
  return d;
}

/**
 * Deterministically maps Inner Circle friends (where clusterId is unset) onto the 8 branch slots:
 * 1) Friends with an explicit valid `slotIndex` (0..7) stay pinned to their exact branch.
 * 2) Unpinned friend with an upcoming birthday (<= 3d) gets Slot 4 (South Ember coin) if free.
 * 3) Remaining unpinned friends fill free slots in clockwise order (0..7).
 */
export function assignFriendsToSlots(friends: Friend[]): (Friend | undefined)[] {
  const innerFriends = friends.filter((f) => !f.clusterId);
  const slots: (Friend | undefined)[] = new Array(8).fill(undefined);
  const unpinned: Friend[] = [];

  for (const f of innerFriends) {
    if (
      typeof f.slotIndex === 'number' &&
      Number.isInteger(f.slotIndex) &&
      f.slotIndex >= 0 &&
      f.slotIndex < 8 &&
      slots[f.slotIndex] === undefined
    ) {
      slots[f.slotIndex] = f;
    } else {
      unpinned.push(f);
    }
  }

  // Prefer Slot 4 (Copper-Amber Birthday Coin) for an unpinned friend whose birthday is within 3 days
  if (slots[4] === undefined) {
    const bdayIdx = unpinned.findIndex((f) => daysUntilAnnualDate(f.birthday) <= 3);
    if (bdayIdx !== -1) {
      const [bdayFriend] = unpinned.splice(bdayIdx, 1);
      slots[4] = bdayFriend;
    }
  }

  let ptr = 0;
  for (let i = 0; i < 8 && ptr < unpinned.length; i++) {
    if (slots[i] === undefined) {
      slots[i] = unpinned[ptr++];
    }
  }
  return slots;
}

/** Returns true when a branch has someone assigned (named) or invited — triggering steady branch glow! */
export function isBranchLit(friend: Friend | undefined): boolean {
  if (!friend) return false;
  return Boolean(friend.name?.trim() || friend.invitedAt || friend.joined);
}

// ============================================================================
// 4 CONSTANT PHOTOREALISTIC CORNER MEDALLIONS (identical to Center Medallion!)
// + OPENING-PAGE RAYTRACED FLIP & RAZOR-SHARP BURST-FREE CLUSTER BLOOM
// ============================================================================

export const CENTER_MEDALLION_STUDIO_PNG = '/assets/center-medallion-studio.webp?v=opt1';
export const COIN_FLIP_SPRITE_SRC = '/assets/coin-flip-sprite.webp?v=studio6';
export const COIN_FLIP_SPRITE_META = {
  frames: 32,
  cols: 8,
  rows: 4,
  tileSize: 288,
  fillRatio: 0.96,
} as const;
export const CLUSTER_BLOOM_VIDEO_SRC = '/assets/cluster-bloom.mp4?v=opt1';
export const CLUSTER_BLOOM_START_SRC = '/assets/cluster-bloom-start.jpg?v=studio5';
export const CLUSTER_STUDIO_1080P_SRC = '/assets/cluster-studio-1080p.jpg?v=studio5';

/** Exact landing canvas size (accounting for 96% sprite fillRatio) matching 400px medallion on cluster-bloom-start.jpg */
export const CLUSTER_FLIP_START_MEDALLION = {
  xPct: 50.0,
  yPct: 48.85,
  diamPct: 38.58,
} as const;

export interface ClusterCornerSlotSpec {
  cornerIndex: 0 | 1 | 2 | 3;
  /** Clean non-overlapping 4-corner placement on 9:16 Home frame (never collides with inner friend pills!) */
  xPct: number;
  yPct: number;
  /** Constant photorealistic medallion diameter as % of 9:16 width */
  diamPct: number;
  /** Off-screen glide-in start vector */
  enterOffsetX: number;
  enterOffsetY: number;
}

export const CLUSTER_CORNER_SLOTS: readonly ClusterCornerSlotSpec[] = [
  {
    cornerIndex: 0, // Top-Left (cleanly above Invite pill)
    xPct: 14.5,
    yPct: 13.8,
    diamPct: 16.6,
    enterOffsetX: -74,
    enterOffsetY: -54,
  },
  {
    cornerIndex: 1, // Top-Right (cleanly above Ananya pill)
    xPct: 85.5,
    yPct: 13.8,
    diamPct: 16.6,
    enterOffsetX: 74,
    enterOffsetY: -54,
  },
  {
    cornerIndex: 2, // Bottom-Left (cleanly below Invite pill)
    xPct: 14.5,
    yPct: 84.0,
    diamPct: 16.6,
    enterOffsetX: -74,
    enterOffsetY: 54,
  },
  {
    cornerIndex: 3, // Bottom-Right (cleanly below nidhin pill)
    xPct: 85.5,
    yPct: 84.0,
    diamPct: 16.6,
    enterOffsetX: 74,
    enterOffsetY: 54,
  },
] as const;

export const CLUSTER_CENTER_MEDALLION = {
  xPct: 50.0,
  yPct: 48.85,
  /** Exact measured outer brass diameter on settled 8.61s cluster-studio-1080p.jpg */
  outerDiamPct: 36.2,
  glowSrc: '/assets/cluster-glows/cluster_center_tree_glow.webp?v=opt1',
} as const;

export interface ClusterCoinSlotSpec {
  slotIndex: number;
  xPct: number;
  yPct: number;
  outerDiamPct: number;
  innerRatioPct: number;
  pillPlacement: CoinPillPlacement;
  glowSrc: string;
}

/** All 16 sub-pixel bullseye-verified outer brass coins measured directly on clean 8.61s cluster-studio-1080p.jpg */
export const CLUSTER_16_COIN_SLOTS: readonly ClusterCoinSlotSpec[] = [
  { slotIndex: 0,  xPct: 50.77, yPct: 25.82, outerDiamPct: 12.78, innerRatioPct: 72.1, pillPlacement: 'top',         glowSrc: '/assets/cluster-glows/cluster_branch_0.png?v=studio3' },
  { slotIndex: 1,  xPct: 66.55, yPct: 27.08, outerDiamPct: 11.94, innerRatioPct: 70.9, pillPlacement: 'top',         glowSrc: '/assets/cluster-glows/cluster_branch_1.png?v=studio3' },
  { slotIndex: 2,  xPct: 79.70, yPct: 32.64, outerDiamPct: 12.96, innerRatioPct: 72.7, pillPlacement: 'top',         glowSrc: '/assets/cluster-glows/cluster_branch_2.png?v=studio3' },
  { slotIndex: 3,  xPct: 89.52, yPct: 40.15, outerDiamPct: 12.22, innerRatioPct: 72.3, pillPlacement: 'bottomRight', glowSrc: '/assets/cluster-glows/cluster_branch_3.png?v=studio3' },
  { slotIndex: 4,  xPct: 91.31, yPct: 49.31, outerDiamPct: 13.43, innerRatioPct: 73.9, pillPlacement: 'bottomRight', glowSrc: '/assets/cluster-glows/cluster_branch_4.png?v=studio3' },
  { slotIndex: 5,  xPct: 89.38, yPct: 58.42, outerDiamPct: 12.22, innerRatioPct: 72.3, pillPlacement: 'bottomRight', glowSrc: '/assets/cluster-glows/cluster_branch_5.png?v=studio3' },
  { slotIndex: 6,  xPct: 79.00, yPct: 65.77, outerDiamPct: 13.80, innerRatioPct: 73.0, pillPlacement: 'bottom',      glowSrc: '/assets/cluster-glows/cluster_branch_6.png?v=studio3' },
  { slotIndex: 7,  xPct: 66.23, yPct: 71.42, outerDiamPct: 12.22, innerRatioPct: 73.1, pillPlacement: 'bottom',      glowSrc: '/assets/cluster-glows/cluster_branch_7.png?v=studio3' },
  { slotIndex: 8,  xPct: 50.05, yPct: 72.29, outerDiamPct: 13.43, innerRatioPct: 71.8, pillPlacement: 'bottom',      glowSrc: '/assets/cluster-glows/cluster_branch_8.png?v=studio3' },
  { slotIndex: 9,  xPct: 34.17, yPct: 71.18, outerDiamPct: 11.94, innerRatioPct: 74.8, pillPlacement: 'bottom',      glowSrc: '/assets/cluster-glows/cluster_branch_9.png?v=studio3' },
  { slotIndex: 10, xPct: 21.29, yPct: 65.52, outerDiamPct: 13.15, innerRatioPct: 74.7, pillPlacement: 'bottom',      glowSrc: '/assets/cluster-glows/cluster_branch_10.png?v=studio3' },
  { slotIndex: 11, xPct: 11.23, yPct: 58.16, outerDiamPct: 11.94, innerRatioPct: 74.8, pillPlacement: 'bottomLeft',  glowSrc: '/assets/cluster-glows/cluster_branch_11.png?v=studio3' },
  { slotIndex: 12, xPct:  9.25, yPct: 49.07, outerDiamPct: 12.31, innerRatioPct: 75.3, pillPlacement: 'bottomLeft',  glowSrc: '/assets/cluster-glows/cluster_branch_12.png?v=studio3' },
  { slotIndex: 13, xPct: 11.38, yPct: 39.99, outerDiamPct: 11.48, innerRatioPct: 74.3, pillPlacement: 'bottomLeft',  glowSrc: '/assets/cluster-glows/cluster_branch_13.png?v=studio3' },
  { slotIndex: 14, xPct: 21.92, yPct: 32.61, outerDiamPct: 12.96, innerRatioPct: 73.4, pillPlacement: 'top',         glowSrc: '/assets/cluster-glows/cluster_branch_14.png?v=studio3' },
  { slotIndex: 15, xPct: 34.43, yPct: 27.10, outerDiamPct: 11.94, innerRatioPct: 73.2, pillPlacement: 'top',         glowSrc: '/assets/cluster-glows/cluster_branch_15.png?v=studio3' },
] as const;

/** Deterministically maps friends belonging to a specific cluster onto its 16 brass coin slots */
export function assignFriendsToClusterSlots(friends: Friend[], clusterId: string): (Friend | undefined)[] {
  const members = friends.filter((f) => f.clusterId === clusterId);
  const slots: (Friend | undefined)[] = new Array(16).fill(undefined);
  const unpinned: Friend[] = [];

  for (const f of members) {
    if (
      typeof f.slotIndex === 'number' &&
      Number.isInteger(f.slotIndex) &&
      f.slotIndex >= 0 &&
      f.slotIndex < 16 &&
      slots[f.slotIndex] === undefined
    ) {
      slots[f.slotIndex] = f;
    } else {
      unpinned.push(f);
    }
  }

  let ptr = 0;
  for (let i = 0; i < 16 && ptr < unpinned.length; i++) {
    if (slots[i] === undefined) {
      slots[i] = unpinned[ptr++];
    }
  }
  return slots;
}
