import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { config } from '../config.js';
import { computeEtag } from '../lib/security.js';
import type {
  CircleSnapshotRecord,
  ConnectionRecord,
  EncryptedMessageRecord,
  GiftDeliveryAddress,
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

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Production PostgreSQL DataStore (works identically on Neon, AWS RDS, and GCP Cloud SQL
 * whenever DATABASE_URL is configured).
 */
export class PostgresStore implements DataStore {
  readonly driver = 'postgres' as const;
  private pool: Pool;
  private readonly rawConnectionString: string;

  constructor(connectionString: string) {
    this.rawConnectionString = connectionString;
    this.pool = buildPgPool(connectionString);
  }

  async init(): Promise<void> {
    const schemaPath = path.resolve(__dirname, '../../sql/schema.sql');
    const ddl = await fs.readFile(schemaPath, 'utf8');

    try {
      await this.pool.query(ddl);
    } catch (err) {
      // Some local ISP DNS resolvers fail to resolve *.neon.tech (ENOTFOUND).
      // Fall back transparently to public DNS (1.1.1.1 / 8.8.8.8) while preserving TLS SNI!
      const code = (err as { code?: string } | null)?.code;
      if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
        const parsed = new URL(this.rawConnectionString);
        const origHost = parsed.hostname;
        const resolver = new dns.Resolver();
        resolver.setServers(['1.1.1.1', '8.8.8.8']);
        const addrs = await resolver.resolve4(origHost);
        if (addrs.length > 0) {
          await this.pool.end().catch(() => {});
          this.pool = buildPgPool(this.rawConnectionString, addrs[0]);
          await this.pool.query(ddl);
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }

    await this.pool.query(
      `ALTER TABLE members ADD COLUMN IF NOT EXISTS date_of_birth TEXT;
       ALTER TABLE members ADD COLUMN IF NOT EXISTS avatar_url TEXT;
       ALTER TABLE members ADD COLUMN IF NOT EXISTS passkey_credential_id TEXT;
       ALTER TABLE invites ADD COLUMN IF NOT EXISTS cluster_name TEXT;
       ALTER TABLE messages ADD COLUMN IF NOT EXISTS media_mime_type TEXT;
       ALTER TABLE media_objects ADD COLUMN IF NOT EXISTS encrypted_bytes BYTEA;
       ALTER TABLE wishes ADD COLUMN IF NOT EXISTS media_type TEXT;
       ALTER TABLE wishes ADD COLUMN IF NOT EXISTS media_size_bytes INTEGER;
       ALTER TABLE wishes ADD COLUMN IF NOT EXISTS scheduled_for TIMESTAMPTZ;`
    );
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async upsertMember(member: MemberRecord): Promise<MemberRecord> {
    const { rows } = await this.pool.query(
      `INSERT INTO members (member_id, display_name, date_of_birth, avatar_url, public_key_jwk, passkey_credential_id, mutual_visibility, created_at, last_seen_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9)
       ON CONFLICT (member_id) DO UPDATE SET
         display_name = EXCLUDED.display_name,
         date_of_birth = COALESCE(EXCLUDED.date_of_birth, members.date_of_birth),
         avatar_url = COALESCE(EXCLUDED.avatar_url, members.avatar_url),
         public_key_jwk = EXCLUDED.public_key_jwk,
         passkey_credential_id = COALESCE(EXCLUDED.passkey_credential_id, members.passkey_credential_id),
         mutual_visibility = EXCLUDED.mutual_visibility,
         last_seen_at = EXCLUDED.last_seen_at
       RETURNING member_id, display_name, date_of_birth, avatar_url, public_key_jwk, passkey_credential_id, mutual_visibility, created_at, last_seen_at`,
      [
        member.memberId,
        member.displayName,
        member.dateOfBirth ?? null,
        member.avatarUrl ?? null,
        JSON.stringify(member.publicKeyJwk),
        member.passkeyCredentialId ?? null,
        member.mutualVisibility,
        member.createdAt,
        member.lastSeenAt,
      ]
    );
    return mapMemberRow(rows[0]);
  }

  async getMember(memberId: string): Promise<MemberRecord | null> {
    const { rows } = await this.pool.query(
      `SELECT member_id, display_name, date_of_birth, avatar_url, public_key_jwk, passkey_credential_id, mutual_visibility, created_at, last_seen_at
       FROM members WHERE member_id = $1`,
      [memberId]
    );
    return rows[0] ? mapMemberRow(rows[0]) : null;
  }

  async getMemberByPasskeyCredentialId(credentialId: string): Promise<MemberRecord | null> {
    const { rows } = await this.pool.query(
      `SELECT member_id, display_name, date_of_birth, avatar_url, public_key_jwk, passkey_credential_id, mutual_visibility, created_at, last_seen_at
       FROM members WHERE passkey_credential_id = $1 LIMIT 1`,
      [credentialId]
    );
    return rows[0] ? mapMemberRow(rows[0]) : null;
  }

  async touchMemberLastSeen(memberId: string, isoTime: string): Promise<void> {
    await this.pool.query(`UPDATE members SET last_seen_at = $2 WHERE member_id = $1`, [
      memberId,
      isoTime,
    ]);
  }

  async createSession(session: SessionRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO sessions (token_hash, member_id, created_at, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [session.tokenHash, session.memberId, session.createdAt, session.expiresAt]
    );
  }

  async getSession(tokenHash: string): Promise<SessionRecord | null> {
    const { rows } = await this.pool.query(
      `SELECT token_hash, member_id, created_at, expires_at
       FROM sessions WHERE token_hash = $1 AND expires_at > NOW()`,
      [tokenHash]
    );
    if (!rows[0]) return null;
    return {
      tokenHash: rows[0].token_hash,
      memberId: rows[0].member_id,
      createdAt: new Date(rows[0].created_at).toISOString(),
      expiresAt: new Date(rows[0].expires_at).toISOString(),
    };
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.pool.query(`DELETE FROM sessions WHERE token_hash = $1`, [tokenHash]);
  }

  async getSnapshot(memberId: string): Promise<CircleSnapshotRecord | null> {
    const { rows } = await this.pool.query(
      `SELECT member_id, encrypted_payload, iv_base64, version, etag, updated_at
       FROM circle_snapshots WHERE member_id = $1`,
      [memberId]
    );
    return rows[0] ? mapSnapshotRow(rows[0]) : null;
  }

  async putSnapshot(
    memberId: string,
    payload: { encryptedPayload: string; ivBase64: string; expectedUpdatedAt?: string }
  ): Promise<
    | { conflict: true; current: CircleSnapshotRecord }
    | { conflict: false; snapshot: CircleSnapshotRecord }
  > {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query(
        `SELECT member_id, encrypted_payload, iv_base64, version, etag, updated_at
         FROM circle_snapshots WHERE member_id = $1 FOR UPDATE`,
        [memberId]
      );
      const current = existing.rows[0] ? mapSnapshotRow(existing.rows[0]) : null;

      if (
        current &&
        payload.expectedUpdatedAt &&
        current.updatedAt !== payload.expectedUpdatedAt
      ) {
        await client.query('ROLLBACK');
        return { conflict: true, current };
      }

      const version = current ? current.version + 1 : 1;
      const updatedAt = new Date().toISOString();
      const etag = computeEtag(memberId, version, updatedAt);

      await client.query(
        `INSERT INTO circle_snapshots (member_id, encrypted_payload, iv_base64, version, etag, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (member_id) DO UPDATE SET
           encrypted_payload = EXCLUDED.encrypted_payload,
           iv_base64 = EXCLUDED.iv_base64,
           version = EXCLUDED.version,
           etag = EXCLUDED.etag,
           updated_at = EXCLUDED.updated_at`,
        [memberId, payload.encryptedPayload, payload.ivBase64, version, etag, updatedAt]
      );

      await client.query('COMMIT');
      return {
        conflict: false,
        snapshot: {
          memberId,
          encryptedPayload: payload.encryptedPayload,
          ivBase64: payload.ivBase64,
          version,
          etag,
          updatedAt,
        },
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async createInvite(invite: InviteRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO invites (code_hash, creator_id, slot_index, cluster_id, cluster_name, friend_hint, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        invite.codeHash,
        invite.creatorId,
        invite.slotIndex ?? null,
        invite.clusterId ?? null,
        invite.clusterName ?? null,
        invite.friendHint ?? null,
        invite.expiresAt,
        invite.createdAt,
      ]
    );
  }

  async getInvite(codeHash: string): Promise<InviteRecord | null> {
    const { rows } = await this.pool.query(`SELECT * FROM invites WHERE code_hash = $1`, [
      codeHash,
    ]);
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      codeHash: r.code_hash,
      creatorId: r.creator_id,
      slotIndex: r.slot_index ?? undefined,
      clusterId: r.cluster_id ?? undefined,
      clusterName: r.cluster_name ?? undefined,
      friendHint: r.friend_hint ?? undefined,
      expiresAt: new Date(r.expires_at).toISOString(),
      redeemedBy: r.redeemed_by ?? undefined,
      redeemedAt: r.redeemed_at ? new Date(r.redeemed_at).toISOString() : undefined,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async markInviteRedeemed(
    codeHash: string,
    redeemedBy: string,
    redeemedAt: string
  ): Promise<void> {
    await this.pool.query(
      `UPDATE invites SET redeemed_by = $2, redeemed_at = $3 WHERE code_hash = $1`,
      [codeHash, redeemedBy, redeemedAt]
    );
  }

  async upsertConnection(connection: ConnectionRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO connections (member_id, peer_id, slot_index, cluster_id, cluster_name, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (member_id, peer_id) DO UPDATE SET
         slot_index = COALESCE(EXCLUDED.slot_index, connections.slot_index),
         cluster_id = COALESCE(EXCLUDED.cluster_id, connections.cluster_id),
         cluster_name = COALESCE(EXCLUDED.cluster_name, connections.cluster_name)`,
      [
        connection.memberId,
        connection.peerId,
        connection.slotIndex ?? null,
        connection.clusterId ?? null,
        connection.clusterName ?? null,
        connection.createdAt,
      ]
    );
  }

  async listConnectionsForMember(memberId: string): Promise<HydratedConnection[]> {
    const { rows } = await this.pool.query(
      `SELECT c.peer_id, c.slot_index, c.cluster_id, c.cluster_name, c.created_at,
              m.display_name, m.date_of_birth, m.avatar_url
       FROM connections c
       JOIN members m ON m.member_id = c.peer_id
       WHERE c.member_id = $1
       ORDER BY c.created_at ASC`,
      [memberId]
    );
    return rows.map((r) => ({
      peerId: String(r.peer_id),
      displayName: String(r.display_name),
      dateOfBirth: r.date_of_birth ? String(r.date_of_birth) : undefined,
      avatarUrl: r.avatar_url ? String(r.avatar_url) : undefined,
      slotIndex: r.slot_index !== null && r.slot_index !== undefined ? Number(r.slot_index) : undefined,
      clusterId: r.cluster_id ? String(r.cluster_id) : undefined,
      clusterName: r.cluster_name ? String(r.cluster_name) : undefined,
      createdAt: new Date(String(r.created_at)).toISOString(),
    }));
  }

  async removeConnection(memberId: string, peerId: string): Promise<boolean> {
    const connRes = await this.pool.query(
      `DELETE FROM connections
       WHERE (member_id = $1 AND peer_id = $2)
          OR (member_id = $2 AND peer_id = $1)`,
      [memberId, peerId]
    );
    await this.pool.query(
      `DELETE FROM wishes
       WHERE (sender_id = $1 AND recipient_id = $2)
          OR (sender_id = $2 AND recipient_id = $1)`,
      [memberId, peerId]
    );
    await this.pool.query(
      `DELETE FROM messages
       WHERE (sender_id = $1 AND recipient_id = $2)
          OR (sender_id = $2 AND recipient_id = $1)`,
      [memberId, peerId]
    );
    await this.pool.query(
      `DELETE FROM time_capsules
       WHERE (creator_id = $1 AND recipient_id = $2)
          OR (creator_id = $2 AND recipient_id = $1)`,
      [memberId, peerId]
    );
    return (connRes.rowCount ?? 0) > 0;
  }

  async createRejoinCode(record: RejoinCodeRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO rejoin_codes (code_hash, member_id, expires_at, created_at)
       VALUES ($1, $2, $3, $4)`,
      [record.codeHash, record.memberId, record.expiresAt, record.createdAt]
    );
  }

  async getRejoinCode(codeHash: string): Promise<RejoinCodeRecord | null> {
    const { rows } = await this.pool.query(`SELECT * FROM rejoin_codes WHERE code_hash = $1`, [
      codeHash,
    ]);
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      codeHash: r.code_hash,
      memberId: r.member_id,
      expiresAt: new Date(r.expires_at).toISOString(),
      usedAt: r.used_at ? new Date(r.used_at).toISOString() : undefined,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async markRejoinCodeUsed(codeHash: string, usedAt: string): Promise<void> {
    await this.pool.query(`UPDATE rejoin_codes SET used_at = $2 WHERE code_hash = $1`, [
      codeHash,
      usedAt,
    ]);
  }

  async createMessage(msg: EncryptedMessageRecord): Promise<EncryptedMessageRecord> {
    await this.pool.query(
      `INSERT INTO messages (
        id, sender_id, recipient_id, ciphertext, iv_base64, media_type, media_object_key, media_mime_type,
        duration_sec, is_whisper, whisper_revealed, reaction, delivery_status, delivered_at, read_at, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        msg.id,
        msg.senderId,
        msg.recipientId,
        msg.ciphertext ?? null,
        msg.ivBase64 ?? null,
        msg.mediaType ?? null,
        msg.mediaObjectKey ?? null,
        msg.mediaMimeType ?? null,
        msg.durationSec ?? null,
        msg.isWhisper,
        msg.whisperRevealed,
        msg.reaction ?? null,
        msg.deliveryStatus,
        msg.deliveredAt ?? null,
        msg.readAt ?? null,
        msg.createdAt,
      ]
    );
    return msg;
  }

  async getMessageById(id: string): Promise<EncryptedMessageRecord | null> {
    const { rows } = await this.pool.query(`SELECT * FROM messages WHERE id = $1`, [id]);
    return rows[0] ? mapMessageRow(rows[0]) : null;
  }

  async listThreadMessages(
    memberId: string,
    peerId: string,
    limit = 100
  ): Promise<EncryptedMessageRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM (
         SELECT * FROM messages
         WHERE (sender_id = $1 AND recipient_id = $2)
            OR (sender_id = $2 AND recipient_id = $1)
         ORDER BY created_at DESC
         LIMIT $3
       ) sub ORDER BY created_at ASC`,
      [memberId, peerId, limit]
    );
    return rows.map(mapMessageRow);
  }

  async listMessagesForMember(
    memberId: string,
    limit = 300
  ): Promise<EncryptedMessageRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM (
         SELECT * FROM messages
         WHERE sender_id = $1 OR recipient_id = $1
         ORDER BY created_at DESC
         LIMIT $2
       ) sub ORDER BY created_at ASC`,
      [memberId, limit]
    );
    return rows.map(mapMessageRow);
  }

  async listUndeliveredForRecipient(recipientId: string): Promise<EncryptedMessageRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM messages WHERE recipient_id = $1 AND delivery_status = 'sent' ORDER BY created_at ASC`,
      [recipientId]
    );
    return rows.map(mapMessageRow);
  }

  async updateMessageReceipt(
    id: string,
    status: ServerDeliveryStatus,
    timestampIso: string
  ): Promise<EncryptedMessageRecord | null> {
    const { rows } = await this.pool.query(
      `UPDATE messages SET
         delivery_status = CASE
           WHEN delivery_status = 'read' THEN 'read'
           WHEN delivery_status = 'delivered' AND $2 = 'sent' THEN 'delivered'
           ELSE $2
         END,
         delivered_at = CASE
           WHEN $2 IN ('delivered', 'read') THEN COALESCE(delivered_at, $3::timestamptz)
           ELSE delivered_at
         END,
         read_at = CASE
           WHEN $2 = 'read' THEN COALESCE(read_at, $3::timestamptz)
           ELSE read_at
         END
       WHERE id = $1
       RETURNING *`,
      [id, status, timestampIso]
    );
    return rows[0] ? mapMessageRow(rows[0]) : null;
  }

  async updateMessageInteraction(
    id: string,
    patch: { whisperRevealed?: boolean; reaction?: string | null }
  ): Promise<EncryptedMessageRecord | null> {
    const existing = await this.getMessageById(id);
    if (!existing) return null;
    const whisperRevealed =
      typeof patch.whisperRevealed === 'boolean' ? patch.whisperRevealed : existing.whisperRevealed;
    const reaction =
      patch.reaction === undefined
        ? existing.reaction ?? null
        : patch.reaction;
    const { rows } = await this.pool.query(
      `UPDATE messages SET whisper_revealed = $2, reaction = $3 WHERE id = $1 RETURNING *`,
      [id, whisperRevealed, reaction]
    );
    return rows[0] ? mapMessageRow(rows[0]) : null;
  }

  async createCapsule(capsule: TimeCapsuleRecord): Promise<TimeCapsuleRecord> {
    await this.pool.query(
      `INSERT INTO time_capsules (id, creator_id, recipient_id, title, unlock_date, encrypted_payload, iv_base64, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        capsule.id,
        capsule.creatorId,
        capsule.recipientId,
        capsule.title,
        capsule.unlockDate,
        capsule.encryptedPayload,
        capsule.ivBase64,
        capsule.createdAt,
      ]
    );
    return capsule;
  }

  async listCapsulesForMember(memberId: string): Promise<TimeCapsuleRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM time_capsules WHERE creator_id = $1 OR recipient_id = $1 ORDER BY unlock_date ASC`,
      [memberId]
    );
    return rows.map((r) => ({
      id: r.id,
      creatorId: r.creator_id,
      recipientId: r.recipient_id,
      title: r.title,
      unlockDate: new Date(r.unlock_date).toISOString(),
      encryptedPayload: r.encrypted_payload,
      ivBase64: r.iv_base64,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async recordMediaObject(record: MediaObjectRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO media_objects (object_key, owner_id, content_type, byte_length, uploaded_at)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (object_key) DO UPDATE SET
         byte_length = EXCLUDED.byte_length,
         uploaded_at = EXCLUDED.uploaded_at`,
      [record.objectKey, record.ownerId, record.contentType, record.byteLength, record.uploadedAt]
    );
  }

  async getMediaObject(objectKey: string): Promise<MediaObjectRecord | null> {
    const { rows } = await this.pool.query(
      `SELECT object_key, owner_id, content_type, byte_length, uploaded_at
       FROM media_objects WHERE object_key = $1`,
      [objectKey]
    );
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      objectKey: r.object_key,
      ownerId: r.owner_id,
      contentType: r.content_type,
      byteLength: Number(r.byte_length),
      uploadedAt: new Date(r.uploaded_at).toISOString(),
    };
  }

  async saveMediaBytes(objectKey: string, data: Buffer, contentType: string): Promise<void> {
    await this.pool.query(
      `UPDATE media_objects
       SET encrypted_bytes = $2, content_type = $3, byte_length = $4
       WHERE object_key = $1`,
      [objectKey, data, contentType, data.byteLength]
    );
  }

  async getMediaBytes(objectKey: string): Promise<{ data: Buffer; contentType: string } | null> {
    const { rows } = await this.pool.query(
      `SELECT encrypted_bytes, content_type FROM media_objects WHERE object_key = $1`,
      [objectKey]
    );
    if (!rows[0] || !rows[0].encrypted_bytes) return null;
    return {
      data: Buffer.isBuffer(rows[0].encrypted_bytes)
        ? rows[0].encrypted_bytes
        : Buffer.from(rows[0].encrypted_bytes),
      contentType: String(rows[0].content_type || 'application/octet-stream'),
    };
  }

  async deleteMediaBytes(objectKey: string): Promise<void> {
    await this.pool.query(`UPDATE media_objects SET encrypted_bytes = NULL WHERE object_key = $1`, [
      objectKey,
    ]);
  }

  async createWish(wish: WishRecord): Promise<WishRecord> {
    await this.pool.query(
      `INSERT INTO wishes (
         id, sender_id, sender_name, sender_photo, recipient_id, recipient_name,
         prompt, transcript, media_type, media_object_key, encrypted_iv, media_mime_type,
         media_size_bytes, duration_sec, has_video_reel, scheduled_for, slot_index, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       ON CONFLICT (id) DO UPDATE SET
         prompt = EXCLUDED.prompt,
         transcript = EXCLUDED.transcript,
         media_type = EXCLUDED.media_type,
         media_object_key = EXCLUDED.media_object_key,
         encrypted_iv = EXCLUDED.encrypted_iv,
         media_mime_type = EXCLUDED.media_mime_type,
         media_size_bytes = EXCLUDED.media_size_bytes,
         duration_sec = EXCLUDED.duration_sec,
         scheduled_for = EXCLUDED.scheduled_for`,
      [
        wish.id,
        wish.senderId,
        wish.senderName,
        wish.senderPhoto ?? null,
        wish.recipientId,
        wish.recipientName,
        wish.prompt,
        wish.transcript ?? null,
        wish.mediaType ?? null,
        wish.mediaObjectKey ?? null,
        wish.encryptedIv ?? null,
        wish.mediaMimeType ?? null,
        wish.mediaSizeBytes ?? null,
        wish.durationSec,
        Boolean(wish.hasVideoReel),
        wish.scheduledFor ?? null,
        wish.slotIndex,
        wish.createdAt,
      ]
    );
    return wish;
  }

  async listWishesForMember(memberId: string): Promise<WishRecord[]> {
    // Senders always see their own scheduled wishes; recipients only receive a scheduled wish once scheduled_for <= NOW()
    const { rows } = await this.pool.query(
      `SELECT * FROM wishes
       WHERE sender_id = $1
          OR (recipient_id = $1 AND (scheduled_for IS NULL OR scheduled_for <= NOW()))
       ORDER BY created_at DESC`,
      [memberId]
    );
    return rows.map((r) => ({
      id: String(r.id),
      senderId: String(r.sender_id),
      senderName: String(r.sender_name),
      senderPhoto: r.sender_photo ? String(r.sender_photo) : undefined,
      recipientId: String(r.recipient_id),
      recipientName: String(r.recipient_name),
      prompt: String(r.prompt ?? ''),
      transcript: r.transcript ? String(r.transcript) : undefined,
      mediaType: (r.media_type as WishRecord['mediaType']) ?? undefined,
      mediaObjectKey: r.media_object_key ? String(r.media_object_key) : undefined,
      encryptedIv: r.encrypted_iv ? String(r.encrypted_iv) : undefined,
      mediaMimeType: r.media_mime_type ? String(r.media_mime_type) : undefined,
      mediaSizeBytes:
        r.media_size_bytes !== null && r.media_size_bytes !== undefined
          ? Number(r.media_size_bytes)
          : undefined,
      durationSec: Number(r.duration_sec ?? 0),
      hasVideoReel: Boolean(r.has_video_reel),
      scheduledFor: r.scheduled_for ? new Date(String(r.scheduled_for)).toISOString() : undefined,
      slotIndex: Number(r.slot_index ?? 0),
      createdAt: new Date(String(r.created_at)).toISOString(),
    }));
  }

  async deleteWish(id: string, requesterId: string): Promise<boolean> {
    const res = await this.pool.query(
      `DELETE FROM wishes WHERE id = $1 AND (sender_id = $2 OR recipient_id = $2)`,
      [id, requesterId]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async createGiftOrder(order: GiftOrderRecord): Promise<GiftOrderRecord> {
    const { rows } = await this.pool.query(
      `INSERT INTO gift_orders (
        id, sender_id, sender_name, recipient_friend_id, recipient_name, recipient_phone,
        delivery_date, delivery_slot, address_mode, delivery_address, gift_note,
        preset_id, preset_sku, preset_title, preset_image_url, amount_inr, currency,
        provider, provider_order_id, payment_provider, payment_id, payment_method,
        status, partner_notes, created_at, updated_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10::jsonb, $11,
        $12, $13, $14, $15, $16, $17,
        $18, $19, $20, $21, $22,
        $23, $24, $25, $26
      )
      ON CONFLICT (id) DO NOTHING
      RETURNING *`,
      [
        order.id,
        order.senderId,
        order.senderName,
        order.recipientFriendId ?? null,
        order.recipientName,
        order.recipientPhone,
        order.deliveryDate,
        order.deliverySlot ?? null,
        order.addressMode,
        order.deliveryAddress ? JSON.stringify(order.deliveryAddress) : null,
        order.giftNote ?? null,
        order.presetId,
        order.presetSku,
        order.presetTitle,
        order.presetImageUrl,
        order.amountInr,
        order.currency,
        order.provider,
        order.providerOrderId,
        order.paymentProvider,
        order.paymentId,
        order.paymentMethod ?? null,
        order.status,
        order.partnerNotes ?? null,
        order.createdAt,
        order.updatedAt,
      ]
    );
    if (rows[0]) return mapGiftOrderRow(rows[0]);
    const existing = await this.getGiftOrderById(order.id);
    return existing ?? order;
  }

  async listGiftOrdersForMember(memberId: string): Promise<GiftOrderRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM gift_orders WHERE sender_id = $1 ORDER BY created_at DESC`,
      [memberId]
    );
    return rows.map((r) => mapGiftOrderRow(r));
  }

  async getGiftOrderById(id: string): Promise<GiftOrderRecord | null> {
    const { rows } = await this.pool.query(`SELECT * FROM gift_orders WHERE id = $1`, [id]);
    return rows[0] ? mapGiftOrderRow(rows[0]) : null;
  }

  async updateGiftOrderStatus(
    id: string,
    status: GiftOrderStatus,
    partnerNotes: string | undefined,
    updatedAt: string
  ): Promise<GiftOrderRecord | null> {
    const { rows } = await this.pool.query(
      `UPDATE gift_orders
       SET status = $2,
           partner_notes = COALESCE($3, partner_notes),
           updated_at = $4
       WHERE id = $1
       RETURNING *`,
      [id, status, partnerNotes ?? null, updatedAt]
    );
    return rows[0] ? mapGiftOrderRow(rows[0]) : null;
  }
}

function buildPgPool(connectionString: string, overrideHostIp?: string): Pool {
  const sslExplicitlyDisabled = /sslmode=disable/i.test(connectionString);
  const needsSsl =
    !sslExplicitlyDisabled &&
    (/sslmode=(require|verify-ca|verify-full)/i.test(connectionString) ||
      /neon\.tech|rds\.amazonaws\.com|aurora|cloudsql|supabase\.co/i.test(connectionString));
  const parsedUrl = new URL(connectionString);
  const originalHostname = parsedUrl.hostname;
  parsedUrl.searchParams.delete('channel_binding');
  if (needsSsl) {
    parsedUrl.searchParams.delete('sslmode');
  }
  if (overrideHostIp) {
    parsedUrl.hostname = overrideHostIp;
  }
  return new Pool({
    connectionString: parsedUrl.toString(),
    ssl: needsSsl
      ? {
          rejectUnauthorized: false,
          servername: originalHostname,
        }
      : undefined,
    max: config.PG_POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
  });
}

function mapMemberRow(r: Record<string, unknown>): MemberRecord {
  return {
    memberId: String(r.member_id),
    displayName: String(r.display_name),
    dateOfBirth: r.date_of_birth ? String(r.date_of_birth) : undefined,
    avatarUrl: r.avatar_url ? String(r.avatar_url) : undefined,
    publicKeyJwk: (r.public_key_jwk ?? {}) as Record<string, unknown>,
    passkeyCredentialId: r.passkey_credential_id ? String(r.passkey_credential_id) : undefined,
    mutualVisibility: (r.mutual_visibility as MemberRecord['mutualVisibility']) ?? 'hidden',
    createdAt: new Date(String(r.created_at)).toISOString(),
    lastSeenAt: new Date(String(r.last_seen_at)).toISOString(),
  };
}

function mapSnapshotRow(r: Record<string, unknown>): CircleSnapshotRecord {
  return {
    memberId: String(r.member_id),
    encryptedPayload: String(r.encrypted_payload),
    ivBase64: String(r.iv_base64),
    version: Number(r.version),
    etag: String(r.etag),
    updatedAt: new Date(String(r.updated_at)).toISOString(),
  };
}

function mapMessageRow(r: Record<string, unknown>): EncryptedMessageRecord {
  return {
    id: String(r.id),
    senderId: String(r.sender_id),
    recipientId: String(r.recipient_id),
    ciphertext: r.ciphertext ? String(r.ciphertext) : undefined,
    ivBase64: r.iv_base64 ? String(r.iv_base64) : undefined,
    mediaType: (r.media_type as EncryptedMessageRecord['mediaType']) ?? undefined,
    mediaObjectKey: r.media_object_key ? String(r.media_object_key) : undefined,
    mediaMimeType: r.media_mime_type ? String(r.media_mime_type) : undefined,
    durationSec: r.duration_sec !== null && r.duration_sec !== undefined ? Number(r.duration_sec) : undefined,
    isWhisper: Boolean(r.is_whisper),
    whisperRevealed: Boolean(r.whisper_revealed),
    reaction: r.reaction ? String(r.reaction) : undefined,
    deliveryStatus: (r.delivery_status as ServerDeliveryStatus) ?? 'sent',
    deliveredAt: r.delivered_at ? new Date(String(r.delivered_at)).toISOString() : undefined,
    readAt: r.read_at ? new Date(String(r.read_at)).toISOString() : undefined,
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

function mapGiftOrderRow(r: Record<string, unknown>): GiftOrderRecord {
  return {
    id: String(r.id),
    senderId: String(r.sender_id),
    senderName: String(r.sender_name),
    recipientFriendId: r.recipient_friend_id ? String(r.recipient_friend_id) : undefined,
    recipientName: String(r.recipient_name),
    recipientPhone: String(r.recipient_phone),
    deliveryDate: String(r.delivery_date),
    deliverySlot: r.delivery_slot ? String(r.delivery_slot) : undefined,
    addressMode: (r.address_mode as GiftOrderRecord['addressMode']) ?? 'partner_call',
    deliveryAddress: r.delivery_address
      ? (r.delivery_address as GiftDeliveryAddress)
      : undefined,
    giftNote: r.gift_note ? String(r.gift_note) : undefined,
    presetId: String(r.preset_id),
    presetSku: String(r.preset_sku),
    presetTitle: String(r.preset_title),
    presetImageUrl: String(r.preset_image_url),
    amountInr: Number(r.amount_inr),
    currency: 'INR',
    provider: String(r.provider),
    providerOrderId: String(r.provider_order_id),
    paymentProvider: (r.payment_provider as GiftOrderRecord['paymentProvider']) ?? 'razorpay_demo',
    paymentId: String(r.payment_id),
    paymentMethod: (r.payment_method as GiftOrderRecord['paymentMethod']) ?? undefined,
    status: (r.status as GiftOrderStatus) ?? 'booked',
    partnerNotes: r.partner_notes ? String(r.partner_notes) : undefined,
    createdAt: new Date(String(r.created_at)).toISOString(),
    updatedAt: new Date(String(r.updated_at)).toISOString(),
  };
}
