import type { FastifyReply, FastifyRequest } from 'fastify';
import type { DataStore } from '../store/interface.js';
import type { MemberRecord } from '../types.js';
import { sha256Hex } from './security.js';

export const SESSION_COOKIE_NAME = 'fg_session';

declare module 'fastify' {
  interface FastifyRequest {
    member?: MemberRecord;
    sessionTokenHash?: string;
  }
}

export function extractRawSessionToken(request: FastifyRequest): string | null {
  const cookieToken = request.cookies?.[SESSION_COOKIE_NAME];
  if (cookieToken && cookieToken.trim().length > 0) {
    return cookieToken.trim();
  }
  const authHeader = request.headers.authorization;
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.length > 0) return token;
  }
  return null;
}

export function createRequireAuth(store: DataStore) {
  return async function requireAuth(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    const rawToken = extractRawSessionToken(request);
    if (!rawToken) {
      await reply.code(401).send({ error: 'Authentication required' });
      return;
    }

    const tokenHash = sha256Hex(rawToken);
    const session = await store.getSession(tokenHash);
    if (!session) {
      await reply.code(401).send({ error: 'Session expired or invalid' });
      return;
    }

    const member = await store.getMember(session.memberId);
    if (!member) {
      await reply.code(401).send({ error: 'Member not found' });
      return;
    }

    request.member = member;
    request.sessionTokenHash = tokenHash;
  };
}
