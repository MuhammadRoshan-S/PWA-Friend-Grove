import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { createRequireAuth, SESSION_COOKIE_NAME } from '../lib/authGuard.js';
import { generateSessionToken, sha256Hex } from '../lib/security.js';
import type { RealtimeHub } from '../realtime/hub.js';
import type { DataStore } from '../store/interface.js';

const joinSchema = z.object({
  memberId: z
    .string()
    .min(6)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/),
  displayName: z.string().trim().min(1).max(40),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  avatarUrl: z.string().max(260_000).optional(),
  publicKeyJwk: z.record(z.unknown()),
  passkeyCredentialId: z.string().min(8).max(512).optional(),
  mutualVisibility: z.enum(['hidden', 'mutuals_only']).optional().default('hidden'),
});

const passkeyLoginSchema = z.object({
  credentialId: z.string().min(8).max(512),
  memberId: z.string().min(6).max(64).optional(),
});

export function registerAuthRoutes(
  app: FastifyInstance,
  store: DataStore,
  hub: RealtimeHub
): void {
  const requireAuth = createRequireAuth(store);

  // Passwordless ECDSA device-identity registration / sign-in (PRD §8)
  app.post('/api/auth/join', async (request, reply) => {
    const parsed = joinSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid join payload',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const member = await store.upsertMember({
      memberId: parsed.data.memberId,
      displayName: parsed.data.displayName,
      dateOfBirth: parsed.data.dateOfBirth,
      avatarUrl: parsed.data.avatarUrl,
      publicKeyJwk: parsed.data.publicKeyJwk,
      passkeyCredentialId: parsed.data.passkeyCredentialId,
      mutualVisibility: parsed.data.mutualVisibility,
      createdAt: nowIso,
      lastSeenAt: nowIso,
    });

    // Notify all connected circle friends in real time whenever Name, Date of Birth, or Profile Photo updates
    const peers = await store.listConnectionsForMember(member.memberId);
    for (const peer of peers) {
      hub.sendToMember(peer.peerId, {
        type: 'peer:updated',
        peerId: member.memberId,
        displayName: member.displayName,
        dateOfBirth: member.dateOfBirth,
        avatarUrl: member.avatarUrl,
      });
    }

    const rawToken = generateSessionToken();
    const expiresAt = new Date(
      now.getTime() + config.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
    ).toISOString();

    await store.createSession({
      tokenHash: sha256Hex(rawToken),
      memberId: member.memberId,
      createdAt: nowIso,
      expiresAt,
    });

    const cookieSecure = config.isProduction || config.COOKIE_SAME_SITE === 'none';
    reply.setCookie(SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true,
      sameSite: config.COOKIE_SAME_SITE,
      secure: cookieSecure,
      path: '/',
      maxAge: config.SESSION_TTL_DAYS * 24 * 60 * 60,
    });

    return reply.code(200).send({
      member,
      sessionToken: rawToken,
      expiresAt,
    });
  });

  // Restore session after PWA uninstall/reinstall or fresh Chrome visit via Google/Apple Passkey
  app.post('/api/auth/passkey-login', async (request, reply) => {
    const parsed = passkeyLoginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid passkey login payload' });
    }

    let member = await store.getMemberByPasskeyCredentialId(parsed.data.credentialId);
    if (!member && parsed.data.memberId) {
      const byId = await store.getMember(parsed.data.memberId);
      if (
        byId &&
        (!byId.passkeyCredentialId || byId.passkeyCredentialId === parsed.data.credentialId)
      ) {
        member = byId;
      }
    }

    if (!member) {
      return reply.code(404).send({
        error: 'No synced sanctuary backup found for this Passkey on this server',
      });
    }

    const now = new Date();
    const nowIso = now.toISOString();
    await store.touchMemberLastSeen(member.memberId, nowIso);

    const rawToken = generateSessionToken();
    const expiresAt = new Date(
      now.getTime() + config.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
    ).toISOString();

    await store.createSession({
      tokenHash: sha256Hex(rawToken),
      memberId: member.memberId,
      createdAt: nowIso,
      expiresAt,
    });

    const cookieSecure = config.isProduction || config.COOKIE_SAME_SITE === 'none';
    reply.setCookie(SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true,
      sameSite: config.COOKIE_SAME_SITE,
      secure: cookieSecure,
      path: '/',
      maxAge: config.SESSION_TTL_DAYS * 24 * 60 * 60,
    });

    return reply.code(200).send({
      member,
      sessionToken: rawToken,
      expiresAt,
    });
  });

  app.get('/api/auth/session', { preHandler: requireAuth }, async (request) => ({
    member: request.member,
    onlineMembers: hub.onlineMemberIds(),
  }));

  app.post('/api/auth/logout', { preHandler: requireAuth }, async (request, reply) => {
    if (request.sessionTokenHash) {
      await store.deleteSession(request.sessionTokenHash);
    }
    reply.clearCookie(SESSION_COOKIE_NAME, {
      path: '/',
      sameSite: config.COOKIE_SAME_SITE,
      secure: config.isProduction || config.COOKIE_SAME_SITE === 'none',
    });
    return { ok: true };
  });
}
