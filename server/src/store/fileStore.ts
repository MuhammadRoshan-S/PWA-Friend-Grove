import fs from 'node:fs/promises';
import path from 'node:path';
import { computeEtag } from '../lib/security.js';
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
import type { DataStore } from './interface.js';

interface PersistedState {
  members: Record<string, MemberRecord>;
  sessions: Record<string, SessionRecord>;
  snapshots: Record<string, CircleSnapshotRecord>;
  invites: Record<string, InviteRecord>;
  connections: Record<string, ConnectionRecord>;
  rejoinCodes: Record<string, RejoinCodeRecord>;
  messages: Record<string, EncryptedMessageRecord>;
  capsules: Record<string, TimeCapsuleRecord>;
  mediaObjects: Record<string, MediaObjectRecord>;
  mediaBlobsBase64?: Record<string, { data: string; contentType: string }>;
  wishes: Record<string, WishRecord>;
  giftOrders: Record<string, GiftOrderRecord>;
}

const EMPTY_STATE: PersistedState = {
  members: {},
  sessions: {},
  snapshots: {},
  invites: {},
  connections: {},
  rejoinCodes: {},
  messages: {},
  capsules: {},
  mediaObjects: {},
  wishes: {},
  giftOrders: {},
};

const RECEIPT_RANK: Record<ServerDeliveryStatus, number> = {
  sent: 1,
  delivered: 2,
  read: 3,
};

/**
 * Zero-configuration atomic JSON store used automatically when DATABASE_URL is omitted.
 * Ideal for local development and employer evaluation with zero external dependencies.
 */
export class JsonFileStore implements DataStore {
  readonly driver = 'json-file' as const;
  private state: PersistedState = structuredClone(EMPTY_STATE);
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {}

  async init(): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      this.state = {
        members: parsed.members ?? {},
        sessions: parsed.sessions ?? {},
        snapshots: parsed.snapshots ?? {},
        invites: parsed.invites ?? {},
        connections: parsed.connections ?? {},
        rejoinCodes: parsed.rejoinCodes ?? {},
        messages: parsed.messages ?? {},
        capsules: parsed.capsules ?? {},
        mediaObjects: parsed.mediaObjects ?? {},
        wishes: parsed.wishes ?? {},
        giftOrders: parsed.giftOrders ?? {},
      };
    } catch {
      this.state = structuredClone(EMPTY_STATE);
      await this.flush();
    }
  }

  async ping(): Promise<boolean> {
    return true;
  }

  async close(): Promise<void> {
    await this.writeQueue;
  }

  private flush(): Promise<void> {
    const next = this.writeQueue.then(async () => {
      const tmp = `${this.filePath}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      await fs.rename(tmp, this.filePath);
    });
    // Keep internal queue resilient if a single write fails transiently
    this.writeQueue = next.catch(() => {});
    return next;
  }

  async upsertMember(member: MemberRecord): Promise<MemberRecord> {
    const existing = this.state.members[member.memberId];
    const saved: MemberRecord = existing
      ? {
          ...existing,
          displayName: member.displayName,
          dateOfBirth: member.dateOfBirth ?? existing.dateOfBirth,
          avatarUrl: member.avatarUrl !== undefined ? member.avatarUrl : existing.avatarUrl,
          publicKeyJwk: member.publicKeyJwk,
          passkeyCredentialId: member.passkeyCredentialId ?? existing.passkeyCredentialId,
          mutualVisibility: member.mutualVisibility,
          lastSeenAt: member.lastSeenAt,
        }
      : member;
    this.state.members[member.memberId] = saved;
    await this.flush();
    return saved;
  }

  async getMember(memberId: string): Promise<MemberRecord | null> {
    return this.state.members[memberId] ?? null;
  }

  async getMemberByPasskeyCredentialId(credentialId: string): Promise<MemberRecord | null> {
    const found = Object.values(this.state.members).find(
      (m) => m.passkeyCredentialId === credentialId
    );
    return found ?? null;
  }

  async touchMemberLastSeen(memberId: string, isoTime: string): Promise<void> {
    const existing = this.state.members[memberId];
    if (!existing) return;
    existing.lastSeenAt = isoTime;
    await this.flush();
  }

  async createSession(session: SessionRecord): Promise<void> {
    this.state.sessions[session.tokenHash] = session;
    await this.flush();
  }

  async getSession(tokenHash: string): Promise<SessionRecord | null> {
    const session = this.state.sessions[tokenHash];
    if (!session) return null;
    if (Date.parse(session.expiresAt) <= Date.now()) {
      delete this.state.sessions[tokenHash];
      await this.flush();
      return null;
    }
    return session;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    delete this.state.sessions[tokenHash];
    await this.flush();
  }

  async getSnapshot(memberId: string): Promise<CircleSnapshotRecord | null> {
    return this.state.snapshots[memberId] ?? null;
  }

  async putSnapshot(
    memberId: string,
    payload: { encryptedPayload: string; ivBase64: string; expectedUpdatedAt?: string }
  ): Promise<
    | { conflict: true; current: CircleSnapshotRecord }
    | { conflict: false; snapshot: CircleSnapshotRecord }
  > {
    const current = this.state.snapshots[memberId];
    if (
      current &&
      payload.expectedUpdatedAt &&
      current.updatedAt !== payload.expectedUpdatedAt
    ) {
      return { conflict: true, current };
    }

    const version = current ? current.version + 1 : 1;
    const updatedAt = new Date().toISOString();
    const snapshot: CircleSnapshotRecord = {
      memberId,
      encryptedPayload: payload.encryptedPayload,
      ivBase64: payload.ivBase64,
      version,
      etag: computeEtag(memberId, version, updatedAt),
      updatedAt,
    };
    this.state.snapshots[memberId] = snapshot;
    await this.flush();
    return { conflict: false, snapshot };
  }

  async createInvite(invite: InviteRecord): Promise<void> {
    this.state.invites[invite.codeHash] = invite;
    await this.flush();
  }

  async getInvite(codeHash: string): Promise<InviteRecord | null> {
    return this.state.invites[codeHash] ?? null;
  }

  async markInviteRedeemed(
    codeHash: string,
    redeemedBy: string,
    redeemedAt: string
  ): Promise<void> {
    const inv = this.state.invites[codeHash];
    if (!inv) return;
    inv.redeemedBy = redeemedBy;
    inv.redeemedAt = redeemedAt;
    await this.flush();
  }

  async upsertConnection(connection: ConnectionRecord): Promise<void> {
    const key = `${connection.memberId}::${connection.peerId}`;
    const existing = this.state.connections[key];
    this.state.connections[key] = existing
      ? {
          ...existing,
          slotIndex: connection.slotIndex !== undefined ? connection.slotIndex : existing.slotIndex,
          clusterId: connection.clusterId !== undefined ? connection.clusterId : existing.clusterId,
          clusterName:
            connection.clusterName !== undefined ? connection.clusterName : existing.clusterName,
        }
      : connection;
    await this.flush();
  }

  async listConnectionsForMember(memberId: string): Promise<HydratedConnection[]> {
    const list: HydratedConnection[] = [];
    for (const conn of Object.values(this.state.connections)) {
      if (conn.memberId !== memberId) continue;
      const peer = this.state.members[conn.peerId];
      if (!peer) continue;
      list.push({
        peerId: peer.memberId,
        displayName: peer.displayName,
        dateOfBirth: peer.dateOfBirth,
        avatarUrl: peer.avatarUrl,
        slotIndex: conn.slotIndex,
        clusterId: conn.clusterId,
        clusterName: conn.clusterName,
        createdAt: conn.createdAt,
      });
    }
    return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async removeConnection(memberId: string, peerId: string): Promise<boolean> {
    const k1 = `${memberId}::${peerId}`;
    const k2 = `${peerId}::${memberId}`;
    const existed = Boolean(this.state.connections[k1] || this.state.connections[k2]);
    delete this.state.connections[k1];
    delete this.state.connections[k2];

    for (const [id, w] of Object.entries(this.state.wishes)) {
      if (
        (w.senderId === memberId && w.recipientId === peerId) ||
        (w.senderId === peerId && w.recipientId === memberId)
      ) {
        delete this.state.wishes[id];
      }
    }

    for (const [id, m] of Object.entries(this.state.messages)) {
      if (
        (m.senderId === memberId && m.recipientId === peerId) ||
        (m.senderId === peerId && m.recipientId === memberId)
      ) {
        delete this.state.messages[id];
      }
    }

    for (const [id, c] of Object.entries(this.state.capsules)) {
      if (
        (c.creatorId === memberId && c.recipientId === peerId) ||
        (c.creatorId === peerId && c.recipientId === memberId)
      ) {
        delete this.state.capsules[id];
      }
    }

    await this.flush();
    return existed;
  }

  async createRejoinCode(record: RejoinCodeRecord): Promise<void> {
    this.state.rejoinCodes[record.codeHash] = record;
    await this.flush();
  }

  async getRejoinCode(codeHash: string): Promise<RejoinCodeRecord | null> {
    return this.state.rejoinCodes[codeHash] ?? null;
  }

  async markRejoinCodeUsed(codeHash: string, usedAt: string): Promise<void> {
    const rec = this.state.rejoinCodes[codeHash];
    if (!rec) return;
    rec.usedAt = usedAt;
    await this.flush();
  }

  async createMessage(msg: EncryptedMessageRecord): Promise<EncryptedMessageRecord> {
    this.state.messages[msg.id] = msg;
    await this.flush();
    return msg;
  }

  async getMessageById(id: string): Promise<EncryptedMessageRecord | null> {
    return this.state.messages[id] ?? null;
  }

  async listThreadMessages(
    memberId: string,
    peerId: string,
    limit = 100
  ): Promise<EncryptedMessageRecord[]> {
    const all = Object.values(this.state.messages)
      .filter(
        (m) =>
          (m.senderId === memberId && m.recipientId === peerId) ||
          (m.senderId === peerId && m.recipientId === memberId)
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return all.slice(-limit);
  }

  async listMessagesForMember(
    memberId: string,
    limit = 300
  ): Promise<EncryptedMessageRecord[]> {
    const all = Object.values(this.state.messages)
      .filter((m) => m.senderId === memberId || m.recipientId === memberId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return all.slice(-limit);
  }

  async listUndeliveredForRecipient(recipientId: string): Promise<EncryptedMessageRecord[]> {
    return Object.values(this.state.messages).filter(
      (m) => m.recipientId === recipientId && m.deliveryStatus === 'sent'
    );
  }

  async updateMessageReceipt(
    id: string,
    status: ServerDeliveryStatus,
    timestampIso: string
  ): Promise<EncryptedMessageRecord | null> {
    const msg = this.state.messages[id];
    if (!msg) return null;
    if (RECEIPT_RANK[status] < RECEIPT_RANK[msg.deliveryStatus]) {
      return msg;
    }
    msg.deliveryStatus = status;
    if (status === 'delivered' && !msg.deliveredAt) {
      msg.deliveredAt = timestampIso;
    }
    if (status === 'read') {
      msg.deliveredAt = msg.deliveredAt ?? timestampIso;
      msg.readAt = msg.readAt ?? timestampIso;
    }
    await this.flush();
    return msg;
  }

  async updateMessageInteraction(
    id: string,
    patch: { whisperRevealed?: boolean; reaction?: string | null }
  ): Promise<EncryptedMessageRecord | null> {
    const msg = this.state.messages[id];
    if (!msg) return null;
    if (typeof patch.whisperRevealed === 'boolean') {
      msg.whisperRevealed = patch.whisperRevealed;
    }
    if (patch.reaction !== undefined) {
      msg.reaction = patch.reaction === null ? undefined : patch.reaction;
    }
    await this.flush();
    return msg;
  }

  async createCapsule(capsule: TimeCapsuleRecord): Promise<TimeCapsuleRecord> {
    this.state.capsules[capsule.id] = capsule;
    await this.flush();
    return capsule;
  }

  async listCapsulesForMember(memberId: string): Promise<TimeCapsuleRecord[]> {
    return Object.values(this.state.capsules)
      .filter((c) => c.creatorId === memberId || c.recipientId === memberId)
      .sort((a, b) => a.unlockDate.localeCompare(b.unlockDate));
  }

  async recordMediaObject(record: MediaObjectRecord): Promise<void> {
    this.state.mediaObjects[record.objectKey] = record;
    await this.flush();
  }

  async getMediaObject(objectKey: string): Promise<MediaObjectRecord | null> {
    return this.state.mediaObjects[objectKey] ?? null;
  }

  async saveMediaBytes(objectKey: string, data: Buffer, contentType: string): Promise<void> {
    if (!this.state.mediaBlobsBase64) this.state.mediaBlobsBase64 = {};
    this.state.mediaBlobsBase64[objectKey] = {
      data: data.toString('base64'),
      contentType,
    };
    await this.flush();
  }

  async getMediaBytes(objectKey: string): Promise<{ data: Buffer; contentType: string } | null> {
    const rec = this.state.mediaBlobsBase64?.[objectKey];
    if (!rec) return null;
    return { data: Buffer.from(rec.data, 'base64'), contentType: rec.contentType };
  }

  async deleteMediaBytes(objectKey: string): Promise<void> {
    if (this.state.mediaBlobsBase64) {
      delete this.state.mediaBlobsBase64[objectKey];
      await this.flush();
    }
  }

  async createWish(wish: WishRecord): Promise<WishRecord> {
    this.state.wishes[wish.id] = wish;
    await this.flush();
    return wish;
  }

  async listWishesForMember(memberId: string): Promise<WishRecord[]> {
    const nowMs = Date.now();
    return Object.values(this.state.wishes)
      .filter((w) => {
        if (w.senderId === memberId) return true;
        if (w.recipientId !== memberId) return false;
        if (!w.scheduledFor) return true;
        const ts = Date.parse(w.scheduledFor);
        return Number.isNaN(ts) || ts <= nowMs;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async deleteWish(id: string, requesterId: string): Promise<boolean> {
    const existing = this.state.wishes[id];
    if (!existing) return false;
    if (existing.senderId !== requesterId && existing.recipientId !== requesterId) {
      return false;
    }
    delete this.state.wishes[id];
    await this.flush();
    return true;
  }

  async createGiftOrder(order: GiftOrderRecord): Promise<GiftOrderRecord> {
    this.state.giftOrders[order.id] = order;
    await this.flush();
    return order;
  }

  async listGiftOrdersForMember(memberId: string): Promise<GiftOrderRecord[]> {
    return Object.values(this.state.giftOrders)
      .filter((o) => o.senderId === memberId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getGiftOrderById(id: string): Promise<GiftOrderRecord | null> {
    return this.state.giftOrders[id] ?? null;
  }

  async updateGiftOrderStatus(
    id: string,
    status: GiftOrderStatus,
    partnerNotes: string | undefined,
    updatedAt: string
  ): Promise<GiftOrderRecord | null> {
    const existing = this.state.giftOrders[id];
    if (!existing) return null;
    const updated: GiftOrderRecord = {
      ...existing,
      status,
      partnerNotes: partnerNotes !== undefined ? partnerNotes : existing.partnerNotes,
      updatedAt,
    };
    this.state.giftOrders[id] = updated;
    await this.flush();
    return updated;
  }
}
