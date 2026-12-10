import type { WebSocket } from '@fastify/websocket';
import type { RealtimeEvent } from '../types.js';

/**
 * In-memory WebSocket connection hub powering:
 * - Real-time online/offline presence dots
 * - Instant encrypted message delivery
 * - Automatic single-tick (sent) -> double-tick (delivered) -> blue double-tick (read) updates
 */
export class RealtimeHub {
  private readonly socketsByMember = new Map<string, Set<WebSocket>>();

  register(memberId: string, socket: WebSocket): boolean {
    let set = this.socketsByMember.get(memberId);
    const becameOnline = !set || set.size === 0;
    if (!set) {
      set = new Set();
      this.socketsByMember.set(memberId, set);
    }
    set.add(socket);
    return becameOnline;
  }

  unregister(memberId: string, socket: WebSocket): boolean {
    const set = this.socketsByMember.get(memberId);
    if (!set) return false;
    set.delete(socket);
    if (set.size === 0) {
      this.socketsByMember.delete(memberId);
      return true;
    }
    return false;
  }

  isOnline(memberId: string): boolean {
    const set = this.socketsByMember.get(memberId);
    return Boolean(set && set.size > 0);
  }

  onlineMemberIds(): string[] {
    return Array.from(this.socketsByMember.keys());
  }

  sendToMember(memberId: string, event: RealtimeEvent): boolean {
    const set = this.socketsByMember.get(memberId);
    if (!set || set.size === 0) return false;

    const payload = JSON.stringify(event);
    let delivered = false;
    for (const ws of set) {
      if (ws.readyState === ws.OPEN) {
        ws.send(payload);
        delivered = true;
      }
    }
    return delivered;
  }

  broadcastPresence(memberId: string, online: boolean, lastSeenAt: string): void {
    const payload = JSON.stringify({
      type: 'presence',
      memberId,
      online,
      lastSeenAt,
    } satisfies RealtimeEvent);

    for (const [id, set] of this.socketsByMember.entries()) {
      if (id === memberId) continue;
      for (const ws of set) {
        if (ws.readyState === ws.OPEN) {
          ws.send(payload);
        }
      }
    }
  }
}
