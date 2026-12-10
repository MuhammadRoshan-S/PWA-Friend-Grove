import type { FastifyInstance } from 'fastify';
import type { MediaStorageAdapter } from '../media/interface.js';
import type { RealtimeHub } from '../realtime/hub.js';
import type { DataStore } from '../store/interface.js';

export function registerHealthRoutes(
  app: FastifyInstance,
  store: DataStore,
  mediaStore: MediaStorageAdapter,
  hub: RealtimeHub
): void {
  app.get('/api/health', async () => ({
    status: 'ok',
    service: 'friend-grove-server',
    version: '1.0.0',
    storageDriver: store.driver,
    mediaDriver: mediaStore.driver,
    onlineMembers: hub.onlineMemberIds().length,
    serverTime: new Date().toISOString(),
  }));
}
