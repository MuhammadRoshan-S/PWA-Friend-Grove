import type { Friend, VoiceWish } from '../types';
import { createIllustratedAvatar } from './catalog';

export const WISH_PROMPTS: readonly string[] = [
  'A favorite moment we shared this year...',
  'What I appreciate most about you...',
  'My wish for your next chapter...',
] as const;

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

export function getStarterWishes(friends: Friend[]): VoiceWish[] {
  const byName = (name: string) =>
    friends.find((f) => f.name.toLowerCase().includes(name.toLowerCase()));

  const ananya = byName('ananya');
  const alex = byName('alex');
  const arjun = byName('arjun');
  const nidhin = byName('nidhin');
  const now = Date.now();

  return [
    {
      id: 'wish-ananya-1',
      senderId: ananya?.id ?? 'ananya',
      senderName: ananya?.name ?? 'Ananya',
      senderPhoto:
        ananya?.photo ??
        createIllustratedAvatar('#2D6A4F', '#1B4332', '#E0B088', '#1F1B18', '#D6B15E'),
      recipientId: 'me',
      recipientName: 'You',
      prompt: WISH_PROMPTS[0],
      transcript:
        'Still smiling about our late-night rooftop chai & playlists — wishing you a calm, golden year ahead!',
      durationSec: 28,
      hasVideoReel: true,
      slotIndex: 0,
      createdAt: new Date(now - 1000 * 60 * 60 * 6).toISOString(),
    },
    {
      id: 'wish-alex-1',
      senderId: alex?.id ?? 'alex',
      senderName: alex?.name ?? 'Alex',
      senderPhoto:
        alex?.photo ??
        createIllustratedAvatar('#2B5876', '#1B364A', '#F1C6A4', '#3B2818', '#52B07A'),
      recipientId: 'me',
      recipientName: 'You',
      prompt: WISH_PROMPTS[1],
      transcript:
        'Thank you for always showing up without hesitation — no feed, just real friendship.',
      durationSec: 19,
      hasVideoReel: false,
      slotIndex: 1,
      createdAt: new Date(now - 1000 * 60 * 60 * 22).toISOString(),
    },
    {
      id: 'wish-arjun-1',
      senderId: arjun?.id ?? 'arjun',
      senderName: arjun?.name ?? 'Arjun',
      senderPhoto:
        arjun?.photo ??
        createIllustratedAvatar('#C85A28', '#7A3012', '#D99E73', '#1A1614', '#E5C472'),
      recipientId: 'me',
      recipientName: 'You',
      prompt: WISH_PROMPTS[2],
      transcript:
        'Here is to building bold things this year — saved this little celebration reel for you!',
      durationSec: 22,
      hasVideoReel: true,
      slotIndex: 2,
      createdAt: new Date(now - 1000 * 60 * 60 * 44).toISOString(),
    },
    {
      id: 'wish-nidhin-1',
      senderId: nidhin?.id ?? 'nidhin',
      senderName: nidhin?.name ?? 'nidhin',
      senderPhoto:
        nidhin?.photo ??
        createIllustratedAvatar('#168065', '#0D4A3B', '#DBA379', '#191919', '#D6B15E'),
      recipientId: 'me',
      recipientName: 'You',
      prompt: WISH_PROMPTS[0],
      transcript:
        'That unplanned weekend drive is still my favorite memory of the year. Stay legendary!',
      durationSec: 24,
      hasVideoReel: false,
      slotIndex: 3,
      createdAt: new Date(now - 1000 * 60 * 60 * 70).toISOString(),
    },
  ];
}
