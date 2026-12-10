import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createRequireAuth } from '../lib/authGuard.js';
import type { DataStore } from '../store/interface.js';

const createCapsuleSchema = z.object({
  id: z.string().min(4).max(80).optional(),
  recipientId: z.string().min(2).max(64),
  title: z.string().trim().min(1).max(80),
  unlockDate: z.string().datetime(),
  encryptedPayload: z.string().min(1).max(1_000_000),
  ivBase64: z.string().min(8).max(128),
});

export function registerCapsuleRoutes(app: FastifyInstance, store: DataStore): void {
  const requireAuth = createRequireAuth(store);

  // Server-clock enforced Time Capsules: ciphertext stays withheld until unlockDate <= server NOW
  app.get('/api/capsules', { preHandler: requireAuth }, async (request) => {
    const member = request.member!;
    const nowMs = Date.now();
    const capsules = await store.listCapsulesForMember(member.memberId);

    return {
      serverTime: new Date(nowMs).toISOString(),
      capsules: capsules.map((c) => {
        const locked = Date.parse(c.unlockDate) > nowMs;
        return {
          id: c.id,
          creatorId: c.creatorId,
          recipientId: c.recipientId,
          title: c.title,
          unlockDate: c.unlockDate,
          locked,
          createdAt: c.createdAt,
          encryptedPayload: locked ? null : c.encryptedPayload,
          ivBase64: locked ? null : c.ivBase64,
        };
      }),
    };
  });

  app.post('/api/capsules', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = createCapsuleSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid time capsule payload',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const member = request.member!;
    const saved = await store.createCapsule({
      id: parsed.data.id ?? `cap_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      creatorId: member.memberId,
      recipientId: parsed.data.recipientId,
      title: parsed.data.title,
      unlockDate: parsed.data.unlockDate,
      encryptedPayload: parsed.data.encryptedPayload,
      ivBase64: parsed.data.ivBase64,
      createdAt: new Date().toISOString(),
    });

    const locked = Date.parse(saved.unlockDate) > Date.now();
    return reply.code(201).send({
      capsule: {
        id: saved.id,
        creatorId: saved.creatorId,
        recipientId: saved.recipientId,
        title: saved.title,
        unlockDate: saved.unlockDate,
        locked,
        createdAt: saved.createdAt,
      },
    });
  });
}
