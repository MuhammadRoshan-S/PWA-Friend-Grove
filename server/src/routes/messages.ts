import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createRequireAuth } from '../lib/authGuard.js';
import type { RealtimeHub } from '../realtime/hub.js';
import type { DataStore } from '../store/interface.js';
import type { EncryptedMessageRecord } from '../types.js';

const sendMessageSchema = z
  .object({
    id: z.string().min(4).max(80).optional(),
    recipientId: z.string().min(2).max(64),
    ciphertext: z.string().max(120_000).optional(),
    ivBase64: z.string().max(128).optional(),
    mediaType: z.enum(['image', 'video', 'audio']).optional(),
    mediaObjectKey: z.string().max(240).optional(),
    mediaMimeType: z.string().max(120).optional(),
    durationSec: z.number().int().min(0).max(600).optional(),
    isWhisper: z.boolean().optional().default(false),
  })
  .refine((d) => Boolean(d.ciphertext || d.mediaObjectKey), {
    message: 'Either ciphertext or mediaObjectKey is required',
  });

const receiptSchema = z.object({
  status: z.enum(['delivered', 'read']),
});

const interactSchema = z.object({
  whisperRevealed: z.boolean().optional(),
  reaction: z.string().max(8).nullable().optional(),
});

export function registerMessageRoutes(
  app: FastifyInstance,
  store: DataStore,
  hub: RealtimeHub
): void {
  const requireAuth = createRequireAuth(store);

  // List ALL inbox messages across every conversation for the logged-in member.
  // Also promotes any undelivered ('sent') messages addressed to this member -> 'delivered' (2 grey ticks),
  // NEVER to 'read' — blue double ticks only happen when the recipient explicitly opens that chat thread!
  app.get('/api/messages', { preHandler: requireAuth }, async (request) => {
    const member = request.member!;
    const rawMessages = await store.listMessagesForMember(member.memberId, 400);
    const nowIso = new Date().toISOString();
    const updatedMessages: EncryptedMessageRecord[] = [];

    for (const msg of rawMessages) {
      if (msg.recipientId === member.memberId && msg.deliveryStatus === 'sent') {
        const delivered = await store.updateMessageReceipt(msg.id, 'delivered', nowIso);
        if (delivered) {
          updatedMessages.push(delivered);
          hub.sendToMember(delivered.senderId, {
            type: 'message:receipt',
            messageId: delivered.id,
            status: 'delivered',
            deliveredAt: delivered.deliveredAt,
          });
          continue;
        }
      }
      updatedMessages.push(msg);
    }

    return {
      messages: updatedMessages,
      onlineMembers: hub.onlineMemberIds(),
    };
  });

  // List encrypted thread messages with a specific friend + live online presence
  app.get('/api/messages/:peerId', { preHandler: requireAuth }, async (request) => {
    const member = request.member!;
    const { peerId } = request.params as { peerId: string };
    const messages = await store.listThreadMessages(member.memberId, peerId);
    const peer = await store.getMember(peerId);

    return {
      peerId,
      peerOnline: hub.isOnline(peerId),
      peerLastSeenAt: peer?.lastSeenAt ?? null,
      messages,
    };
  });

  // Send encrypted private message (automatic single tick 'sent' vs double tick 'delivered')
  app.post('/api/messages', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = sendMessageSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid message payload',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const sender = request.member!;
    const nowIso = new Date().toISOString();
    const recipientIsOnline = hub.isOnline(parsed.data.recipientId);

    const record: EncryptedMessageRecord = {
      id: parsed.data.id ?? `msg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      senderId: sender.memberId,
      recipientId: parsed.data.recipientId,
      ciphertext: parsed.data.ciphertext,
      ivBase64: parsed.data.ivBase64,
      mediaType: parsed.data.mediaType,
      mediaObjectKey: parsed.data.mediaObjectKey,
      mediaMimeType: parsed.data.mediaMimeType,
      durationSec: parsed.data.durationSec,
      isWhisper: parsed.data.isWhisper,
      whisperRevealed: false,
      deliveryStatus: recipientIsOnline ? 'delivered' : 'sent',
      deliveredAt: recipientIsOnline ? nowIso : undefined,
      createdAt: nowIso,
    };

    const saved = await store.createMessage(record);

    if (recipientIsOnline) {
      hub.sendToMember(parsed.data.recipientId, { type: 'message:new', message: saved });
      hub.sendToMember(sender.memberId, {
        type: 'message:receipt',
        messageId: saved.id,
        status: 'delivered',
        deliveredAt: nowIso,
      });
    }

    return reply.code(201).send({ message: saved });
  });

  // Update delivery receipt ('delivered' -> double tick, 'read' -> blue double tick)
  app.patch('/api/messages/:id/receipt', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = receiptSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid receipt status' });
    }

    const member = request.member!;
    const { id } = request.params as { id: string };
    const existing = await store.getMessageById(id);
    if (!existing) return reply.code(404).send({ error: 'Message not found' });
    if (existing.recipientId !== member.memberId) {
      return reply.code(403).send({ error: 'Only the recipient can acknowledge delivery/read receipts' });
    }

    const updated = await store.updateMessageReceipt(
      id,
      parsed.data.status,
      new Date().toISOString()
    );
    if (!updated) return reply.code(404).send({ error: 'Message not found' });

    hub.sendToMember(updated.senderId, {
      type: 'message:receipt',
      messageId: updated.id,
      status: updated.deliveryStatus,
      deliveredAt: updated.deliveredAt,
      readAt: updated.readAt,
    });

    return { message: updated };
  });

  // Update Brass-Sealed Whisper reveal state or Golden Ember reaction
  app.patch('/api/messages/:id/interact', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = interactSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid interaction patch' });
    }

    const member = request.member!;
    const { id } = request.params as { id: string };
    const existing = await store.getMessageById(id);
    if (!existing) return reply.code(404).send({ error: 'Message not found' });
    if (existing.senderId !== member.memberId && existing.recipientId !== member.memberId) {
      return reply.code(403).send({ error: 'Not a participant of this message' });
    }

    const updated = await store.updateMessageInteraction(id, parsed.data);
    if (!updated) return reply.code(404).send({ error: 'Message not found' });

    const otherPeer =
      existing.senderId === member.memberId ? existing.recipientId : existing.senderId;
    hub.sendToMember(otherPeer, {
      type: 'message:updated',
      messageId: updated.id,
      whisperRevealed: updated.whisperRevealed,
      reaction: updated.reaction,
    });

    return { message: updated };
  });
}
