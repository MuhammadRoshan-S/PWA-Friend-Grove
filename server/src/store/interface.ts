import type {
  CircleSnapshotRecord,
  ConnectionRecord,
  EncryptedMessageRecord,
  GiftOrderRecord,
  GiftOrderStatus,
  HydratedConnection,
  InviteRecord,
  MediaObjectRecord,
  MemberRecord,
  RejoinCodeRecord,
  ServerDeliveryStatus,
  SessionRecord,
  TimeCapsuleRecord,
  WishRecord,
} from '../types.js';

export interface DataStore {
  readonly driver: 'json-file' | 'postgres';
  init(): Promise<void>;
  ping(): Promise<boolean>;
  close(): Promise<void>;

  // Members & passwordless device sessions
  upsertMember(member: MemberRecord): Promise<MemberRecord>;
  getMember(memberId: string): Promise<MemberRecord | null>;
  getMemberByPasskeyCredentialId(credentialId: string): Promise<MemberRecord | null>;
  touchMemberLastSeen(memberId: string, isoTime: string): Promise<void>;

  createSession(session: SessionRecord): Promise<void>;
  getSession(tokenHash: string): Promise<SessionRecord | null>;
  deleteSession(tokenHash: string): Promise<void>;

  // Encrypted circle snapshots with ETag & optimistic locking
  getSnapshot(memberId: string): Promise<CircleSnapshotRecord | null>;
  putSnapshot(
    memberId: string,
    payload: { encryptedPayload: string; ivBase64: string; expectedUpdatedAt?: string }
  ): Promise<{ conflict: true; current: CircleSnapshotRecord } | { conflict: false; snapshot: CircleSnapshotRecord }>;

  // Circle invites (FGR-XXXXXX) & Self-custody rejoin codes (RJN-XXXXXX)
  createInvite(invite: InviteRecord): Promise<void>;
  getInvite(codeHash: string): Promise<InviteRecord | null>;
  markInviteRedeemed(codeHash: string, redeemedBy: string, redeemedAt: string): Promise<void>;

  // Accepted mutual circle connections & live peer profiles
  upsertConnection(connection: ConnectionRecord): Promise<void>;
  listConnectionsForMember(memberId: string): Promise<HydratedConnection[]>;
  removeConnection(memberId: string, peerId: string): Promise<boolean>;

  createRejoinCode(record: RejoinCodeRecord): Promise<void>;
  getRejoinCode(codeHash: string): Promise<RejoinCodeRecord | null>;
  markRejoinCodeUsed(codeHash: string, usedAt: string): Promise<void>;

  // Encrypted private messages & WhatsApp-style tick validation
  createMessage(msg: EncryptedMessageRecord): Promise<EncryptedMessageRecord>;
  getMessageById(id: string): Promise<EncryptedMessageRecord | null>;
  listThreadMessages(memberId: string, peerId: string, limit?: number): Promise<EncryptedMessageRecord[]>;
  listMessagesForMember(memberId: string, limit?: number): Promise<EncryptedMessageRecord[]>;
  listUndeliveredForRecipient(recipientId: string): Promise<EncryptedMessageRecord[]>;
  updateMessageReceipt(
    id: string,
    status: ServerDeliveryStatus,
    timestampIso: string
  ): Promise<EncryptedMessageRecord | null>;
  updateMessageInteraction(
    id: string,
    patch: { whisperRevealed?: boolean; reaction?: string | null }
  ): Promise<EncryptedMessageRecord | null>;

  // Server-clock Time Capsules
  createCapsule(capsule: TimeCapsuleRecord): Promise<TimeCapsuleRecord>;
  listCapsulesForMember(memberId: string): Promise<TimeCapsuleRecord[]>;

  // Encrypted media metadata & optional DB-stored encrypted blob bytes
  recordMediaObject(record: MediaObjectRecord): Promise<void>;
  getMediaObject(objectKey: string): Promise<MediaObjectRecord | null>;
  saveMediaBytes(objectKey: string, data: Buffer, contentType: string): Promise<void>;
  getMediaBytes(objectKey: string): Promise<{ data: Buffer; contentType: string } | null>;
  deleteMediaBytes(objectKey: string): Promise<void>;

  // 3D Wish Tree voice wishes
  createWish(wish: WishRecord): Promise<WishRecord>;
  listWishesForMember(memberId: string): Promise<WishRecord[]>;
  deleteWish(id: string, requesterId: string): Promise<boolean>;

  // All-India Curated Gift Orders
  createGiftOrder(order: GiftOrderRecord): Promise<GiftOrderRecord>;
  listGiftOrdersForMember(memberId: string): Promise<GiftOrderRecord[]>;
  getGiftOrderById(id: string): Promise<GiftOrderRecord | null>;
  updateGiftOrderStatus(
    id: string,
    status: GiftOrderStatus,
    partnerNotes: string | undefined,
    updatedAt: string
  ): Promise<GiftOrderRecord | null>;
}
