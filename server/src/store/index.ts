import { config } from '../config.js';
import type { DataStore } from './interface.js';
import { PostgresStore } from './pgStore.js';

export type { DataStore } from './interface.js';
export { JsonFileStore } from './fileStore.js';
export { PostgresStore } from './pgStore.js';

export function createDataStore(): DataStore {
  const dbUrl = config.DATABASE_URL.trim();
  if (!dbUrl) {
    throw new Error(
      'DATABASE_URL is not configured in server/.env. Refusing to create a local database inside the project — configure PostgreSQL (Neon, AWS RDS, or GCP Cloud SQL).'
    );
  }
  return new PostgresStore(dbUrl);
}
