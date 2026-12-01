import type { ChatMessage, Friend, GiftItem, GiftVenue, PwaPageMeta, TimeCapsule } from '../types';

export function createIllustratedAvatar(
  bg1: string,
  bg2: string,
  skin: string,
  hair: string,
  shirt: string
): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs>
    <rect width="120" height="120" fill="url(#g)"/>
    <circle cx="60" cy="48" r="22" fill="${skin}"/>
    <path d="M36 46 C36 22, 84 22, 84 46 C78 34, 42 34, 36 46 Z" fill="${hair}"/>
    <circle cx="52" cy="47" r="2.3" fill="#1E293B"/>
    <circle cx="68" cy="47" r="2.3" fill="#1E293B"/>
    <path d="M53 56 Q60 62 67 56" fill="none" stroke="#7C2D12" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M24 120 C26 84, 94 84, 96 120 Z" fill="${shirt}"/>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const PWA_PAGES: PwaPageMeta[] = [
  { index: 0, route: '/circle', shortLabel: 'Circle', title: 'Your Circle' },
  { index: 1, route: '/gifts', shortLabel: 'Gifts', title: 'Surprise Gifts' },
  { index: 2, route: '/chat', shortLabel: 'Chat', title: 'Messages' },
  { index: 3, route: '/capsules', shortLabel: 'Capsules', title: 'Time Capsules' },
  { index: 4, route: '/storage', shortLabel: 'Settings', title: 'Settings' },
];

export const GIFT_VENUES: GiftVenue[] = [
  { id: 'home', label: 'Home Doorstep', travelAddonInr: 0, setupNote: 'Doorstep surprise handover' },
  { id: 'college', label: 'College / Campus', travelAddonInr: 0, setupNote: 'Campus gate or canteen drop' },
  { id: 'office', label: 'Office / Desk', travelAddonInr: 100, setupNote: 'Reception or desk surprise' },
  { id: 'cafe', label: 'Cafe / Restaurant', travelAddonInr: 150, setupNote: 'Coordinated table surprise' },
];

export const GIFT_CATALOG: GiftItem[] = [
  {
    id: 'choco',
    name: 'Artisan Chocolate Box',
    description: 'Handcrafted truffles + handwritten ribbon card',
    basePriceInr: 899,
    icon: '🍫',
    tag: 'Most Popular',
  },
  {
    id: 'cake',
    name: 'Midnight Cake & Candles',
    description: 'Fresh 500g celebration cake + sparkler setup',
    basePriceInr: 1499,
    icon: '🎂',
    tag: 'Birthday Classic',
  },
  {
    id: 'memory',
    name: 'Polaroid Memory Box',
    description: '12 printed circle photos + keepsake letter',
    basePriceInr: 1199,
    icon: '📸',
    tag: 'Deep Bond',
  },
  {
    id: 'bouquet',
    name: 'Fresh Bouquet + Voice QR',
    description: 'Seasonal blooms + scannable 30s voice wish card',
    basePriceInr: 1299,
    icon: '💐',
    tag: 'Voice Included',
  },
  {
    id: 'hamper',
    name: 'Full Celebration Hamper',
    description: 'Chocolates, mini cake, polaroids & custom note',
    basePriceInr: 2199,
    icon: '🎁',
    tag: 'Grand Surprise',
  },
];

function datePlusDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function getStarterFriends(): Friend[] {
  return [
    {
      id: 'maya',
      name: 'Maya',
      birthday: datePlusDays(3), // Always triggers the 3-day birthday alert!
      anniversary: '2021-08-14',
      joined: true,
      isPrimary: false,
      cluster: 'College',
      photo: createIllustratedAvatar('#F59E0B', '#B45309', '#F1C27D', '#291D1A', '#1E3A5F'),
    },
    {
      id: 'alex',
      name: 'Alex',
      birthday: datePlusDays(22),
      anniversary: '2019-06-10',
      joined: true,
      isPrimary: true,
      cluster: 'College',
      photo: createIllustratedAvatar('#22C55E', '#15803D', '#E0AC69', '#1F2937', '#14532D'),
    },
    {
      id: 'arjun',
      name: 'Arjun',
      birthday: datePlusDays(9),
      anniversary: '2022-01-20',
      joined: true,
      isPrimary: false,
      cluster: 'Roadtrip',
      photo: createIllustratedAvatar('#EA580C', '#9A3412', '#C68642', '#1C1917', '#334155'),
    },
    {
      id: 'ananya',
      name: 'Ananya',
      birthday: datePlusDays(58),
      anniversary: '2020-11-05',
      joined: true,
      isPrimary: false,
      cluster: 'Studio',
      photo: createIllustratedAvatar('#8B5CF6', '#5B21B6', '#F1C27D', '#1E1B4B', '#4C1D95'),
    },
    {
      id: 'priya',
      name: 'Priya',
      birthday: datePlusDays(14),
      anniversary: '2023-03-12',
      joined: false,
      isPrimary: false,
      cluster: 'Family',
      photo: createIllustratedAvatar('#EC4899', '#9D174D', '#E0AC69', '#271A19', '#831843'),
    },
    {
      id: 'kabir',
      name: 'Kabir',
      birthday: datePlusDays(85),
      anniversary: '2021-09-30',
      joined: true,
      isPrimary: false,
      cluster: 'Roadtrip',
      photo: createIllustratedAvatar('#14B8A6', '#0F766E', '#C68642', '#111827', '#134E4A'),
    },
  ];
}

export function getStarterMessages(): ChatMessage[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'msg-1',
      friendId: 'maya',
      sender: 'them',
      text: 'Hey! Are we still catching up this weekend?',
      createdAt: now,
    },
    {
      id: 'msg-2',
      friendId: 'maya',
      sender: 'me',
      text: '100%! Also planning a little surprise for your birthday 🌿',
      createdAt: now,
    },
    {
      id: 'msg-3',
      friendId: 'alex',
      sender: 'them',
      text: 'Your Primary-Friend encrypted backup is verified on my phone.',
      createdAt: now,
    },
  ];
}

export function getStarterCapsules(): TimeCapsule[] {
  return [
    {
      id: 'cap-1',
      friendId: 'ananya',
      friendName: 'Ananya',
      title: 'Wedding Day Wishes',
      unlockDate: '2027-02-14',
      locked: true,
      createdAt: new Date().toISOString(),
      notes: [
        { id: 'n-1', label: 'College rooftop memory', durationSec: 24 },
        { id: 'n-2', label: 'Wishes for your new chapter', durationSec: 19 },
      ],
    },
    {
      id: 'cap-2',
      friendId: 'alex',
      friendName: 'Alex',
      title: 'New Year 2027 Check-In',
      unlockDate: '2027-01-01',
      locked: true,
      createdAt: new Date().toISOString(),
      notes: [{ id: 'n-3', label: 'Promise we made this year', durationSec: 28 }],
    },
  ];
}
