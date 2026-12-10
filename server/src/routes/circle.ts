import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createRequireAuth } from '../lib/authGuard.js';
import type { DataStore } from '../store/interface.js';

const putSnapshotSchema = z.object({
  encryptedPayload: z.string().min(1).max(2_000_000),
  ivBase64: z.string().min(8).max(128),
  expectedUpdatedAt: z.string().datetime().optional(),
});

export function registerCircleRoutes(app: FastifyInstance, store: DataStore): void {
  const requireAuth = createRequireAuth(store);

  // GET /api/circle/me — supports ETag / 304 Not Modified & ?metaOnly=1 (PRD §8)
  app.get('/api/circle/me', { preHandler: requireAuth }, async (request, reply) => {
    const member = request.member!;
    const snapshot = await store.getSnapshot(member.memberId);

    if (!snapshot) {
      return reply.code(200).send({
        exists: false,
        version: 0,
        updatedAt: null,
        etag: null,
        encryptedPayload: null,
        ivBase64: null,
      });
    }

    reply.header('ETag', snapshot.etag);
    const ifNoneMatch = request.headers['if-none-match'];
    if (ifNoneMatch && ifNoneMatch.trim() === snapshot.etag) {
      return reply.code(304).send();
    }

    const query = request.query as { metaOnly?: string };
    if (query.metaOnly === '1' || query.metaOnly === 'true') {
      return {
        exists: true,
        version: snapshot.version,
        updatedAt: snapshot.updatedAt,
        etag: snapshot.etag,
      };
    }

    return {
      exists: true,
      version: snapshot.version,
      updatedAt: snapshot.updatedAt,
      etag: snapshot.etag,
      encryptedPayload: snapshot.encryptedPayload,
      ivBase64: snapshot.ivBase64,
    };
  });

  // PUT /api/circle/snapshot — optimistic concurrency guard with 409 Conflict (PRD §8)
  app.put('/api/circle/snapshot', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = putSnapshotSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid encrypted snapshot payload',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const member = request.member!;
    const result = await store.putSnapshot(member.memberId, parsed.data);
    if (result.conflict) {
      return reply.code(409).send({
        error: 'Snapshot version conflict — fetch latest before retrying',
        currentVersion: result.current.version,
        currentUpdatedAt: result.current.updatedAt,
        currentEtag: result.current.etag,
      });
    }

    reply.header('ETag', result.snapshot.etag);
    return reply.code(200).send({
      version: result.snapshot.version,
      updatedAt: result.snapshot.updatedAt,
      etag: result.snapshot.etag,
    });
  });
}
