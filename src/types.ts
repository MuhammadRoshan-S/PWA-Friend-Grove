export interface DeviceIdentity {
  memberId: string;
  displayName: string;
  dateOfBirth?: string; // YYYY-MM-DD
  age?: number;
  avatarUrl?: string;
  publicKeyJwk: JsonWebKey;
  createdAt: string;
  primaryFriendId: string | null;
  mutualVisibility: 'hidden' | 'mutuals_only';
  hasStarted: boolean;
}

export interface Friend {
  id: string;
  name: string;
  photo: string;
  birthday: string; // YYYY-MM-DD
  anniversary: string; // YYYY-MM-DD
  joined: boolean;
  isPrimary: boolean;
  cluster?: string;
  note?: string;
}

export interface ChatMessage {
  id: string;
  friendId: string;
  sender: 'me' | 'them';
  text?: string;
  mediaType?: 'image' | 'video' | 'audio';
  mediaDataUrl?: string;
  s3ObjectKey?: string;
  encryptedIv?: string;
  durationSec?: number;
  createdAt: string;
}

export interface GiftItem {
  id: string;
  name: string;
  description: string;
  basePriceInr: number;
  icon: string;
  tag: string;
}

export interface GiftVenue {
  id: string;
  label: string;
  travelAddonInr: number;
  setupNote: string;
}

export interface GiftOrder {
  id: string;
  friendId: string;
  friendName: string;
  giftId: string;
  giftName: string;
  giftIcon: string;
  venueLabel: string;
  deliveryDate: string;
  note: string;
  totalInr: number;
  status: 'scheduled' | 'preparing' | 'delivered';
  createdAt: string;
}

export interface TimeCapsule {
  id: string;
  friendId: string;
  friendName: string;
  title: string;
  unlockDate: string; // YYYY-MM-DD
  notes: { id: string; label: string; durationSec: number; audioUrl?: string }[];
  locked: boolean;
  createdAt: string;
}

export type SwipeAxis = 'horizontal' | 'vertical';

export interface PwaPageMeta {
  index: number;
  route: string;
  shortLabel: string;
  title: string;
}
