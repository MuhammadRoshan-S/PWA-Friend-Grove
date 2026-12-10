export type MutualVisibility = 'hidden' | 'mutuals_only';
export type ServerDeliveryStatus = 'sent' | 'delivered' | 'read';

export interface MemberRecord {
  memberId: string;
  displayName: string;
  dateOfBirth?: string;
  avatarUrl?: string;
  publicKeyJwk: Record<string, unknown>;
  passkeyCredentialId?: string;
  mutualVisibility: MutualVisibility;
  createdAt: string;
  lastSeenAt: string;
}

export interface ConnectionRecord {
  memberId: string;
  peerId: string;
  slotIndex?: number;
  clusterId?: string;
  clusterName?: string;
  createdAt: string;
}

export interface HydratedConnection {
  peerId: string;
  displayName: string;
  dateOfBirth?: string;
  avatarUrl?: string;
  slotIndex?: number;
  clusterId?: string;
  clusterName?: string;
  createdAt: string;
}

export interface SessionRecord {
  tokenHash: string;
  memberId: string;
  createdAt: string;
  expiresAt: string;
}

export interface CircleSnapshotRecord {
  memberId: string;
  encryptedPayload: string;
  ivBase64: string;
  version: number;
  etag: string;
  updatedAt: string;
}

export interface InviteRecord {
  codeHash: string;
  creatorId: string;
  slotIndex?: number;
  clusterId?: string;
  clusterName?: string;
  friendHint?: string;
  expiresAt: string;
  redeemedBy?: string;
  redeemedAt?: string;
  createdAt: string;
}

export interface RejoinCodeRecord {
  codeHash: string;
  memberId: string;
  expiresAt: string;
  usedAt?: string;
  createdAt: string;
}

export interface EncryptedMessageRecord {
  id: string;
  senderId: string;
  recipientId: string;
  ciphertext?: string;
  ivBase64?: string;
  mediaType?: 'image' | 'video' | 'audio';
  mediaObjectKey?: string;
  mediaMimeType?: string;
  durationSec?: number;
  isWhisper: boolean;
  whisperRevealed: boolean;
  reaction?: string;
  deliveryStatus: ServerDeliveryStatus;
  deliveredAt?: string;
  readAt?: string;
  createdAt: string;
}

export interface WishRecord {
  id: string;
  senderId: string;
  senderName: string;
  senderPhoto?: string;
  recipientId: string;
  recipientName: string;
  prompt: string;
  transcript?: string;
  mediaType?: 'audio' | 'video' | 'image';
  mediaObjectKey?: string;
  encryptedIv?: string;
  mediaMimeType?: string;
  mediaSizeBytes?: number;
  durationSec: number;
  hasVideoReel?: boolean;
  scheduledFor?: string;
  slotIndex: number;
  createdAt: string;
}

export interface TimeCapsuleRecord {
  id: string;
  creatorId: string;
  recipientId: string;
  title: string;
  unlockDate: string; // ISO timestamp
  encryptedPayload: string;
  ivBase64: string;
  createdAt: string;
}

export interface MediaObjectRecord {
  objectKey: string;
  ownerId: string;
  contentType: string;
  byteLength: number;
  uploadedAt: string;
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

export interface GiftPresetItem {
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

export interface GiftOrderRecord {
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

export type RealtimeEvent =
  | { type: 'presence'; memberId: string; online: boolean; lastSeenAt: string }
  | { type: 'message:new'; message: EncryptedMessageRecord }
  | {
      type: 'message:receipt';
      messageId: string;
      status: ServerDeliveryStatus;
      deliveredAt?: string;
      readAt?: string;
    }
  | {
      type: 'message:updated';
      messageId: string;
      whisperRevealed?: boolean;
      reaction?: string;
    }
  | {
      type: 'invite:accepted';
      peerId: string;
      displayName: string;
      dateOfBirth?: string;
      avatarUrl?: string;
      slotIndex?: number;
      clusterId?: string;
      clusterName?: string;
    }
  | {
      type: 'wish:new';
      wish: WishRecord;
    }
  | {
      type: 'peer:updated';
      peerId: string;
      displayName: string;
      dateOfBirth?: string;
      avatarUrl?: string;
    }
  | {
      type: 'peer:removed';
      peerId: string;
    }
  | {
      type: 'gift:booked';
      order: GiftOrderRecord;
    }
  | {
      type: 'gift:updated';
      order: GiftOrderRecord;
    };
