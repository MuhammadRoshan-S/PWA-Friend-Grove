import { buildServer } from '../dist/app.js';

async function main() {
  const { app, store, mediaStore } = await buildServer({ silent: true });
  try {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    const health = res.json();
    console.log('Health check:', JSON.stringify(health));
    if (res.statusCode !== 200) {
      throw new Error(`Health check failed with status ${res.statusCode}`);
    }
    console.log(`Connected cleanly -> db=${store.driver}, media=${mediaStore.driver}`);
  } finally {
    await app.close();
    await store.close();
  }
}

main().catch((err) => {
  console.error('Database verification failed:', err);
  process.exit(1);
});
