import type { FastifyInstance } from 'fastify';
import { SESSION_COOKIE_NAME } from '../lib/authGuard.js';
import { sha256Hex } from '../lib/security.js';
import type { RealtimeHub } from '../realtime/hub.js';
import type { DataStore } from '../store/interface.js';

/**
 * Real-time WebSocket channel (/ws):
 * - Authenticates via HttpOnly cookie or ?token=<sessionToken>
 * - Tracks online presence across connected phones
 * - Automatically promotes pending 'sent' (1 tick) messages to 'delivered' (2 ticks) on connect
 * - Accepts live { type: 'receipt:read', messageId } events to flip sender ticks to blue
 */
export function registerRealtimeRoutes(
  app: FastifyInstance,
  store: DataStore,
  hub: RealtimeHub
): void {
  app.get('/ws', { websocket: true }, async (socket, request) => {
    const query = request.query as { token?: string };
    const rawToken =
      query.token?.trim() || request.cookies?.[SESSION_COOKIE_NAME]?.trim() || null;

    if (!rawToken) {
      socket.close(4001, 'Missing session token');
      return;
    }

    const session = await store.getSession(sha256Hex(rawToken));
    if (!session) {
      socket.close(4001, 'Invalid or expired session');
      return;
    }

    const memberId = session.memberId;
    const nowIso = new Date().toISOString();
    const becameOnline = hub.register(memberId, socket);
    await store.touchMemberLastSeen(memberId, nowIso);

    if (becameOnline) {
      hub.broadcastPresence(memberId, true, nowIso);
    }

    // Flush any messages that waited at single-tick ('sent') while this phone was offline -> double-tick ('delivered')
    const undelivered = await store.listUndeliveredForRecipient(memberId);
    for (const pendingMsg of undelivered) {
      const delivered = await store.updateMessageReceipt(
        pendingMsg.id,
        'delivered',
        new Date().toISOString()
      );
      if (delivered) {
        hub.sendToMember(memberId, { type: 'message:new', message: delivered });
        hub.sendToMember(delivered.senderId, {
          type: 'message:receipt',
          messageId: delivered.id,
          status: 'delivered',
          deliveredAt: delivered.deliveredAt,
        });
      }
    }

    socket.on('message', async (raw: Buffer | ArrayBuffer | Buffer[]) => {
      try {
        const text = Array.isArray(raw)
          ? Buffer.concat(raw).toString('utf8')
          : Buffer.isBuffer(raw)
          ? raw.toString('utf8')
          : Buffer.from(raw).toString('utf8');
        const evt = JSON.parse(text) as { type?: string; messageId?: string };

        if (evt.type === 'receipt:read' && evt.messageId) {
          const existing = await store.getMessageById(evt.messageId);
          if (existing && existing.recipientId === memberId) {
            const readMsg = await store.updateMessageReceipt(
              existing.id,
              'read',
              new Date().toISOString()
            );
            if (readMsg) {
              hub.sendToMember(readMsg.senderId, {
                type: 'message:receipt',
                messageId: readMsg.id,
                status: 'read',
                deliveredAt: readMsg.deliveredAt,
                readAt: readMsg.readAt,
              });
            }
          }
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    socket.on('close', () => {
      const wentOffline = hub.unregister(memberId, socket);
      if (wentOffline) {
        const offlineAt = new Date().toISOString();
        void store.touchMemberLastSeen(memberId, offlineAt);
        hub.broadcastPresence(memberId, false, offlineAt);
      }
    });
  });
}
