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

export interface ClusterGroup {
  id: string; // 'cluster-0' .. 'cluster-3'
  cornerIndex: 0 | 1 | 2 | 3; // 0=TL, 1=TR, 2=BL, 3=BR
  name: string;
}

export interface Friend {
  id: string;
  name: string;
  photo: string;
  birthday: string; // YYYY-MM-DD
  anniversary: string; // YYYY-MM-DD
  joined: boolean;
  isPrimary: boolean;
  slotIndex?: number; // Explicit branch slot (0..7 inner circle, 0..15 inside a cluster)
  clusterId?: string; // undefined = Inner 8-branch Circle; 'cluster-0'..'cluster-3' = outer group cluster
  invitedAt?: string;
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

export interface VoiceWish {
  id: string;
  senderId: string; // 'me' or friend.id
  senderName: string;
  senderPhoto: string;
  recipientId: string; // 'me' or friend.id
  recipientName: string;
  prompt: string;
  transcript?: string;
  audioDataUrl?: string;
  durationSec: number; // max 30s per PRD §3.3
  hasVideoReel?: boolean;
  slotIndex: number; // Hanging branch slot 0..5 on the 3D Wish Tree
  createdAt: string;
}

export type LanternHubMode = 'circle' | 'wish_tree' | 'timeline' | 'capsule' | 'settings';

export type SwipeAxis = 'horizontal' | 'vertical';

export interface PwaPageMeta {
  index: number;
  route: string;
  shortLabel: string;
  title: string;
}
