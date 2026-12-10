import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { createRequireAuth, SESSION_COOKIE_NAME } from '../lib/authGuard.js';
import { generateSessionToken, generateShortCode, sha256Hex } from '../lib/security.js';
import type { RealtimeHub } from '../realtime/hub.js';
import type { DataStore } from '../store/interface.js';

const createInviteSchema = z.object({
  slotIndex: z.number().int().min(0).max(15).optional(),
  clusterId: z.string().max(32).optional(),
  clusterName: z.string().trim().max(40).optional(),
  friendHint: z.string().trim().max(40).optional(),
});

const redeemSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^(FGR|RJN)-[A-Z0-9]{6}$/, 'Code must match FGR-XXXXXX or RJN-XXXXXX'),
  memberId: z.string().min(6).max(64).optional(),
  displayName: z.string().trim().min(1).max(40).optional(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  avatarUrl: z.string().max(260_000).optional(),
  publicKeyJwk: z.record(z.unknown()).optional(),
});

export function registerInviteRoutes(
  app: FastifyInstance,
  store: DataStore,
  hub: RealtimeHub
): void {
  const requireAuth = createRequireAuth(store);

  // Create circle invite code (FGR-XXXXXX) — only SHA-256 hash stored server-side
  app.post('/api/invites', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = createInviteSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid invite options' });
    }

    const member = request.member!;
    const rawCode = generateShortCode('FGR');
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + config.INVITE_TTL_HOURS * 60 * 60 * 1000
    ).toISOString();

    await store.createInvite({
      codeHash: sha256Hex(rawCode),
      creatorId: member.memberId,
      slotIndex: parsed.data.slotIndex,
      clusterId: parsed.data.clusterId,
      clusterName: parsed.data.clusterName,
      friendHint: parsed.data.friendHint,
      expiresAt,
      createdAt: now.toISOString(),
    });

    return reply.code(201).send({
      code: rawCode,
      expiresAt,
      slotIndex: parsed.data.slotIndex ?? null,
      clusterId: parsed.data.clusterId ?? null,
      clusterName: parsed.data.clusterName ?? null,
    });
  });

  // List all accepted mutual circle connections with live latest peer profile pictures, names & birthdays
  app.get('/api/connections', { preHandler: requireAuth }, async (request) => {
    const member = request.member!;
    const connections = await store.listConnectionsForMember(member.memberId);
    return {
      connections: connections.map((c) => ({
        ...c,
        online: hub.isOnline(c.peerId),
      })),
    };
  });

  // Remove a friend everywhere on the server (connections, wishes, private chat messages, time capsules)
  app.delete('/api/connections/:peerId', { preHandler: requireAuth }, async (request, reply) => {
    const member = request.member!;
    const { peerId } = request.params as { peerId?: string };
    const cleanPeerId = peerId?.trim();
    if (!cleanPeerId) {
      return reply.code(400).send({ error: 'Invalid peerId' });
    }

    await store.removeConnection(member.memberId, cleanPeerId);
    hub.sendToMember(cleanPeerId, {
      type: 'peer:removed',
      peerId: member.memberId,
    });

    return { ok: true, removedPeerId: cleanPeerId };
  });

  // Create single-use self-custody device-transfer code (RJN-XXXXXX, 15 min TTL, zero friend access)
  app.post('/api/invites/rejoin', { preHandler: requireAuth }, async (request, reply) => {
    const member = request.member!;
    const rawCode = generateShortCode('RJN');
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + config.REJOIN_TTL_MINUTES * 60 * 1000
    ).toISOString();

    await store.createRejoinCode({
      codeHash: sha256Hex(rawCode),
      memberId: member.memberId,
      expiresAt,
      createdAt: now.toISOString(),
    });

    return reply.code(201).send({
      code: rawCode,
      expiresAt,
      ttlMinutes: config.REJOIN_TTL_MINUTES,
      selfCustodyOnly: true,
    });
  });

  // Redeem either FGR-XXXXXX (join friend's circle) or RJN-XXXXXX (restore on user's own new phone)
  app.post('/api/invites/redeem', async (request, reply) => {
    const parsed = redeemSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid invite or rejoin code format',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const { code, memberId } = parsed.data;
    const codeHash = sha256Hex(code);
    const nowIso = new Date().toISOString();

    if (code.startsWith('RJN-')) {
      const rec = await store.getRejoinCode(codeHash);
      if (!rec) return reply.code(404).send({ error: 'Rejoin code not found' });
      if (rec.usedAt) return reply.code(410).send({ error: 'Rejoin code already used' });
      if (Date.parse(rec.expiresAt) <= Date.now()) {
        return reply.code(410).send({ error: 'Rejoin code expired' });
      }

      const owner = await store.getMember(rec.memberId);
      if (!owner) return reply.code(404).send({ error: 'Sanctuary member not found' });

      await store.markRejoinCodeUsed(codeHash, nowIso);

      const rawToken = generateSessionToken();
      const expiresAt = new Date(
        Date.now() + config.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
      ).toISOString();
      await store.createSession({
        tokenHash: sha256Hex(rawToken),
        memberId: owner.memberId,
        createdAt: nowIso,
        expiresAt,
      });

      reply.setCookie(SESSION_COOKIE_NAME, rawToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.isProduction,
        path: '/',
        maxAge: config.SESSION_TTL_DAYS * 24 * 60 * 60,
      });

      return {
        kind: 'rejoin',
        member: owner,
        sessionToken: rawToken,
        expiresAt,
      };
    }

    const invite = await store.getInvite(codeHash);
    if (!invite) return reply.code(404).send({ error: 'Invite code not found' });
    if (invite.redeemedAt) return reply.code(410).send({ error: 'Invite already redeemed' });
    if (Date.parse(invite.expiresAt) <= Date.now()) {
      return reply.code(410).send({ error: 'Invite expired' });
    }

    const redeemer = memberId ?? 'anonymous_guest';
    if (redeemer === invite.creatorId) {
      return reply.code(400).send({ error: 'You cannot accept your own invite link' });
    }

    // Ensure redeemer member record is registered/updated so the inviter immediately receives their name, DOB & profile photo!
    let redeemerRecord = memberId ? await store.getMember(memberId) : null;
    if (memberId && (parsed.data.displayName || parsed.data.avatarUrl || !redeemerRecord)) {
      redeemerRecord = await store.upsertMember({
        memberId,
        displayName: parsed.data.displayName ?? redeemerRecord?.displayName ?? 'Friend',
        dateOfBirth: parsed.data.dateOfBirth ?? redeemerRecord?.dateOfBirth,
        avatarUrl:
          parsed.data.avatarUrl !== undefined
            ? parsed.data.avatarUrl
            : redeemerRecord?.avatarUrl,
        publicKeyJwk: parsed.data.publicKeyJwk ?? redeemerRecord?.publicKeyJwk ?? {},
        passkeyCredentialId: redeemerRecord?.passkeyCredentialId,
        mutualVisibility: redeemerRecord?.mutualVisibility ?? 'hidden',
        createdAt: redeemerRecord?.createdAt ?? nowIso,
        lastSeenAt: nowIso,
      });
    }

    await store.markInviteRedeemed(codeHash, redeemer, nowIso);
    const creator = await store.getMember(invite.creatorId);

    // Record mutual two-way connections (inviter gets redeemer in exact invited slot/cluster; redeemer gets inviter in their circle!)
    if (memberId && creator) {
      await store.upsertConnection({
        memberId: invite.creatorId,
        peerId: memberId,
        slotIndex: invite.slotIndex,
        clusterId: invite.clusterId,
        clusterName: invite.clusterName,
        createdAt: nowIso,
      });
      await store.upsertConnection({
        memberId,
        peerId: invite.creatorId,
        createdAt: nowIso,
      });

      // Notify inviter in real time over WebSocket if currently online
      hub.sendToMember(invite.creatorId, {
        type: 'invite:accepted',
        peerId: memberId,
        displayName: redeemerRecord?.displayName ?? 'Friend',
        dateOfBirth: redeemerRecord?.dateOfBirth,
        avatarUrl: redeemerRecord?.avatarUrl,
        slotIndex: invite.slotIndex,
        clusterId: invite.clusterId,
        clusterName: invite.clusterName,
      });
    }

    return {
      kind: 'circle_invite',
      inviterId: invite.creatorId,
      inviterName: creator?.displayName ?? 'Friend',
      inviterDateOfBirth: creator?.dateOfBirth ?? null,
      inviterAvatarUrl: creator?.avatarUrl ?? null,
      inviterPublicKeyJwk: creator?.publicKeyJwk ?? null,
      slotIndex: invite.slotIndex ?? null,
      clusterId: invite.clusterId ?? null,
      clusterName: invite.clusterName ?? null,
    };
  });
}
