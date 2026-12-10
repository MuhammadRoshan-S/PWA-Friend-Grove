export interface DeviceIdentity {
  memberId: string;
  displayName: string;
  dateOfBirth?: string; // YYYY-MM-DD
  age?: number;
  avatarUrl?: string;
  publicKeyJwk: JsonWebKey;
  passkeyCredentialId?: string;
  passkeyCreatedAt?: string;
  passkeyRpId?: string;
  createdAt: string;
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
  customPhoto?: boolean; // True when user explicitly overrides a synced friend's profile picture locally
  birthday: string; // YYYY-MM-DD
  anniversary: string; // YYYY-MM-DD
  joined: boolean;
  slotIndex?: number; // Explicit branch slot (0..7 inner circle, 0..15 inside a cluster)
  clusterId?: string; // undefined = Inner 8-branch Circle; 'cluster-0'..'cluster-3' = outer group cluster
  invitedAt?: string;
  cluster?: string;
  note?: string;
}

export type MessageDeliveryStatus = 'queued' | 'sent' | 'delivered' | 'read';

export interface ChatMessage {
  id: string;
  friendId: string;
  sender: 'me' | 'them';
  text?: string;
  mediaType?: 'image' | 'video' | 'audio';
  mediaDataUrl?: string;
  mediaMimeType?: string;
  s3ObjectKey?: string;
  encryptedIv?: string;
  durationSec?: number;
  createdAt: string;
  deliveryStatus?: MessageDeliveryStatus;
  deliveredAt?: string;
  readAt?: string;
  isWhisper?: boolean;
  whisperRevealed?: boolean;
  reaction?: string;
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
  mediaType?: 'audio' | 'video' | 'image';
  audioDataUrl?: string;
  mediaDataUrl?: string;
  mediaSizeBytes?: number;
  s3ObjectKey?: string;
  encryptedIv?: string;
  mediaMimeType?: string;
  durationSec: number;
  hasVideoReel?: boolean;
  scheduledFor?: string; // Optional ISO timestamp for scheduled birthday delivery
  slotIndex: number; // Hanging branch slot 0..6 on the 3D Wish Tree
  createdAt: string;
}

export type GiftAddressMode = 'partner_call' | 'provided';

export interface GiftDeliveryAddress {
  line1: string;
  landmark?: string;
  city: string;
  state: string;
  pincode: string;
}

export type GiftOrderStatus =
  | 'booked'
  | 'partner_calling'
  | 'confirmed'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export interface GiftPreset {
  id: string;
  sku: string;
  title: string;
  shortTitle: string;
  priceInr: number;
  popular?: boolean;
  tagline: string;
  contents: string[];
  imageUrl: string;
  deliveryWindow: string;
}

export interface GiftOrder {
  id: string;
  senderId: string;
  senderName: string;
  recipientFriendId?: string;
  recipientName: string;
  recipientPhone: string;
  deliveryDate: string; // YYYY-MM-DD
  deliverySlot?: string;
  addressMode: GiftAddressMode;
  deliveryAddress?: GiftDeliveryAddress;
  giftNote?: string;
  presetId: string;
  presetSku: string;
  presetTitle: string;
  presetImageUrl: string;
  amountInr: number;
  currency: 'INR';
  provider: string;
  providerOrderId: string;
  paymentProvider: 'razorpay_demo' | 'razorpay';
  paymentId: string;
  paymentMethod?: 'upi' | 'card' | 'netbanking';
  status: GiftOrderStatus;
  partnerNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export type LanternHubMode =
  | 'circle'
  | 'wish_tree'
  | 'gifting'
  | 'timeline'
  | 'capsule'
  | 'settings';
