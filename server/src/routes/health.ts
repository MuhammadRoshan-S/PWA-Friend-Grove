import type { FastifyInstance } from 'fastify';
import { config } from '../config.js';
import type { MediaStorageAdapter } from '../media/interface.js';
import type { RealtimeHub } from '../realtime/hub.js';
import type { DataStore } from '../store/interface.js';

export function registerHealthRoutes(
  app: FastifyInstance,
  store: DataStore,
  mediaStore: MediaStorageAdapter,
  hub: RealtimeHub
): void {
  // Fast liveness probe (AWS ALB / ECS / App Runner / GCP Cloud Run)
  app.get('/api/health', async () => ({
    status: 'ok',
    service: 'friend-grove-server',
    version: '1.0.0',
    storageDriver: store.driver,
    mediaDriver: mediaStore.driver,
    directPresign: mediaStore.driver === 's3' ? config.S3_DIRECT_PRESIGN : false,
    onlineMembers: hub.onlineMemberIds().length,
    serverTime: new Date().toISOString(),
  }));

  // Deep readiness probe verifying active PostgreSQL connectivity
  app.get('/api/ready', async (_request, reply) => {
    const dbOk = await store.ping();
    const payload = {
      status: dbOk ? 'ready' : 'degraded',
      dbOk,
      storageDriver: store.driver,
      mediaDriver: mediaStore.driver,
      serverTime: new Date().toISOString(),
    };
    return reply.code(dbOk ? 200 : 503).send(payload);
  });
}
