import type { DataStore } from '../store/interface.js';
import type { MediaBlobPayload, MediaStorageAdapter } from './interface.js';

/**
 * PostgreSQL BYTEA adapter (works with Neon, AWS RDS, and GCP Cloud SQL).
 * Useful when deploying a stateless backend container before provisioning an S3/GCS bucket.
 */
export class PostgresMediaStore implements MediaStorageAdapter {
  readonly driver = 'postgres' as const;

  constructor(private readonly store: DataStore) {}

  async putObject(objectKey: string, data: Buffer, contentType: string): Promise<void> {
    await this.store.saveMediaBytes(objectKey, data, contentType);
  }

  async getObject(objectKey: string): Promise<MediaBlobPayload | null> {
    return this.store.getMediaBytes(objectKey);
  }

  async deleteObject(objectKey: string): Promise<void> {
    await this.store.deleteMediaBytes(objectKey);
  }
}
