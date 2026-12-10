import { config } from '../config.js';
import type { DataStore } from '../store/interface.js';
import type { MediaStorageAdapter } from './interface.js';
import { LocalDiskMediaStore } from './localMediaStore.js';
import { PostgresMediaStore } from './pgMediaStore.js';
import { S3CompatibleMediaStore } from './s3MediaStore.js';

export type { MediaBlobPayload, MediaStorageAdapter, MediaStorageDriver } from './interface.js';

/**
 * Resolves the active encrypted media storage adapter purely from environment variables:
 * - S3/GCS/R2 (`MEDIA_STORAGE_DRIVER=s3`, or `auto` when S3_BUCKET + S3 credentials are configured)
 * - PostgreSQL BYTEA (`MEDIA_STORAGE_DRIVER=postgres` when DATABASE_URL is configured)
 * - Local disk (`MEDIA_STORAGE_DRIVER=local` or default fallback)
 */
export function createMediaStorage(
  store: DataStore,
  overrideLocalDir?: string
): MediaStorageAdapter {
  if (overrideLocalDir) {
    return new LocalDiskMediaStore(overrideLocalDir);
  }

  const hasS3Creds = Boolean(
    config.S3_BUCKET &&
      config.resolvedS3Endpoint &&
      config.S3_ACCESS_KEY_ID &&
      config.S3_SECRET_ACCESS_KEY
  );

  if (config.MEDIA_STORAGE_DRIVER === 's3' || (config.MEDIA_STORAGE_DRIVER === 'auto' && hasS3Creds)) {
    if (!hasS3Creds) {
      throw new Error(
        'MEDIA_STORAGE_DRIVER=s3 requires S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, and either S3_ENDPOINT or an AWS S3_REGION (e.g. ap-south-1)'
      );
    }
    return new S3CompatibleMediaStore({
      endpoint: config.resolvedS3Endpoint,
      bucket: config.S3_BUCKET,
      region: config.S3_REGION,
      accessKeyId: config.S3_ACCESS_KEY_ID,
      secretAccessKey: config.S3_SECRET_ACCESS_KEY,
      sessionToken: config.S3_SESSION_TOKEN || undefined,
      forcePathStyle: config.resolvedS3ForcePathStyle,
      directPresign: config.S3_DIRECT_PRESIGN,
    });
  }

  if (config.MEDIA_STORAGE_DRIVER === 'postgres') {
    return new PostgresMediaStore(store);
  }

  return new LocalDiskMediaStore(config.mediaStorageDir);
}
