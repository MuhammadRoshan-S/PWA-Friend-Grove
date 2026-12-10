import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createRequireAuth } from '../lib/authGuard.js';
import type { RealtimeHub } from '../realtime/hub.js';
import type { DataStore } from '../store/interface.js';
import type { WishRecord } from '../types.js';

const createWishSchema = z.object({
  id: z.string().min(4).max(80).optional(),
  recipientId: z.string().min(2).max(64),
  recipientName: z.string().trim().min(1).max(60),
  prompt: z.string().trim().max(320).optional().default('Birthday Wish'),
  transcript: z.string().trim().max(1000).optional(),
  mediaType: z.enum(['audio', 'video', 'image']).optional(),
  mediaObjectKey: z.string().max(240).optional(),
  encryptedIv: z.string().max(128).optional(),
  mediaMimeType: z.string().max(120).optional(),
  mediaSizeBytes: z.number().int().min(0).max(524_288_000).optional(),
  durationSec: z.number().int().min(0).max(600).default(0),
  hasVideoReel: z.boolean().optional().default(false),
  scheduledFor: z.string().datetime().optional(),
  slotIndex: z.number().int().min(0).max(12).default(0),
});

export function registerWishRoutes(
  app: FastifyInstance,
  store: DataStore,
  hub: RealtimeHub
): void {
  const requireAuth = createRequireAuth(store);

  app.get('/api/wishes', { preHandler: requireAuth }, async (request) => {
    const member = request.member!;
    const wishes = await store.listWishesForMember(member.memberId);
    return { wishes };
  });

  app.post('/api/wishes', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = createWishSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid wish payload',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const sender = request.member!;
    const record: WishRecord = {
      id: parsed.data.id ?? `wish_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      senderId: sender.memberId,
      senderName: sender.displayName,
      senderPhoto: sender.avatarUrl,
      recipientId: parsed.data.recipientId,
      recipientName: parsed.data.recipientName,
      prompt: parsed.data.prompt || 'Birthday Wish',
      transcript: parsed.data.transcript,
      mediaType:
        parsed.data.mediaType ??
        (parsed.data.mediaObjectKey
          ? parsed.data.mediaObjectKey.includes('/video/')
            ? 'video'
            : parsed.data.mediaObjectKey.includes('/image/')
            ? 'image'
            : 'audio'
          : undefined),
      mediaObjectKey: parsed.data.mediaObjectKey,
      encryptedIv: parsed.data.encryptedIv,
      mediaMimeType: parsed.data.mediaMimeType,
      mediaSizeBytes: parsed.data.mediaSizeBytes,
      durationSec: parsed.data.durationSec,
      hasVideoReel: parsed.data.hasVideoReel,
      scheduledFor: parsed.data.scheduledFor,
      slotIndex: parsed.data.slotIndex,
      createdAt: new Date().toISOString(),
    };

    const saved = await store.createWish(record);
    const scheduledTs = saved.scheduledFor ? Date.parse(saved.scheduledFor) : NaN;
    const isFutureScheduled = !Number.isNaN(scheduledTs) && scheduledTs > Date.now() + 2000;
    if (saved.recipientId !== sender.memberId && !isFutureScheduled) {
      hub.sendToMember(saved.recipientId, { type: 'wish:new', wish: saved });
    }

    return reply.code(201).send({ wish: saved });
  });

  app.delete('/api/wishes/:id', { preHandler: requireAuth }, async (request, reply) => {
    const member = request.member!;
    const { id } = request.params as { id: string };
    const deleted = await store.deleteWish(id, member.memberId);
    if (!deleted) {
      return reply.code(404).send({ error: 'Wish not found' });
    }
    return { ok: true };
  });
}
