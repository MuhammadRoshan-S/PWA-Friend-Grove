import { buildServer } from './app.js';
import { config } from './config.js';

async function main() {
  const { app, store, mediaStore } = await buildServer();

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down Friend Grove server');
    await app.close();
    await store.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  if (
    config.isProduction &&
    config.APP_SECRET === 'friend-grove-dev-secret-replace-in-production'
  ) {
    app.log.warn(
      'SECURITY WARNING: APP_SECRET is still set to the development default. Set a 32+ byte random APP_SECRET in production.'
    );
  }

  await app.listen({ host: config.HOST, port: config.PORT });
  app.log.info(
    `Friend Grove Zero-Knowledge Node.js API listening on http://${config.HOST}:${config.PORT} (db: ${store.driver}, media: ${mediaStore.driver}${
      mediaStore.driver === 's3' ? `, bucket: ${config.S3_BUCKET}, region: ${config.S3_REGION}` : ''
    })`
  );
}

main().catch((err) => {
  console.error('Fatal Friend Grove server startup error:', err);
  process.exit(1);
});
