import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import { config } from './config.js';
import { createMediaStorage, type MediaStorageAdapter } from './media/index.js';
import { RealtimeHub } from './realtime/hub.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerCapsuleRoutes } from './routes/capsules.js';
import { registerCircleRoutes } from './routes/circle.js';
import { registerGiftRoutes } from './routes/gifts.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerInviteRoutes } from './routes/invites.js';
import { registerMediaRoutes } from './routes/media.js';
import { registerMessageRoutes } from './routes/messages.js';
import { registerRealtimeRoutes } from './routes/realtime.js';
import { registerWishRoutes } from './routes/wishes.js';
import { createDataStore, type DataStore } from './store/index.js';

export interface ServerBundle {
  app: FastifyInstance;
  store: DataStore;
  mediaStore: MediaStorageAdapter;
  hub: RealtimeHub;
}

export interface BuildServerOptions {
  store?: DataStore;
  mediaStore?: MediaStorageAdapter;
  mediaStorageDir?: string;
  silent?: boolean;
}

export async function buildServer(options: BuildServerOptions = {}): Promise<ServerBundle> {
  const store = options.store ?? createDataStore();
  await store.init();
  const mediaStore = options.mediaStore ?? createMediaStorage(store, options.mediaStorageDir);

  const hub = new RealtimeHub();
  const app = Fastify({
    logger:
      options.silent || config.NODE_ENV === 'test'
        ? false
        : { level: config.isProduction ? 'info' : 'debug' },
    trustProxy: true,
    bodyLimit: 2 * 1024 * 1024,
  });

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || !config.isProduction || config.corsOrigins.includes(origin)) {
        cb(null, true);
        return;
      }
      cb(new Error('Origin not allowed by Friend Grove CORS policy'), false);
    },
    credentials: true,
  });

  await app.register(cookie, {
    secret: config.APP_SECRET,
  });

  await app.register(rateLimit, {
    max: 600,
    timeWindow: '1 minute',
  });

  await app.register(websocket);

  registerHealthRoutes(app, store, mediaStore, hub);
  registerAuthRoutes(app, store, hub);
  registerCircleRoutes(app, store);
  registerInviteRoutes(app, store, hub);
  registerMessageRoutes(app, store, hub);
  registerWishRoutes(app, store, hub);
  registerGiftRoutes(app, store, hub);
  registerCapsuleRoutes(app, store);
  registerMediaRoutes(app, store, mediaStore);
  registerRealtimeRoutes(app, store, hub);

  return { app, store, mediaStore, hub };
}
