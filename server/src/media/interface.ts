export type MediaStorageDriver = 'local' | 'postgres' | 's3';

export interface MediaBlobPayload {
  data: Buffer;
  contentType: string;
}

export interface DirectPresignedMediaUrls {
  uploadUrl: string;
  downloadUrl: string;
}

/**
 * Pluggable encrypted media storage abstraction for Friend Grove.
 * All voice notes, photos, and videos are AES-256-GCM encrypted client-side before upload.
 *
 * Switch seamlessly between:
 * - 'local'    -> Local disk directory (`server/data/media/`) for fast PC demo & dev
 * - 'postgres' -> PostgreSQL BYTEA column (`media_objects.encrypted_bytes`) on Neon / RDS / Cloud SQL
 * - 's3'       -> AWS S3, GCP Cloud Storage (HMAC S3-compatible), or Cloudflare R2 via SigV4
 */
export interface MediaStorageAdapter {
  readonly driver: MediaStorageDriver;
  putObject(objectKey: string, data: Buffer, contentType: string): Promise<void>;
  getObject(objectKey: string): Promise<MediaBlobPayload | null>;
  deleteObject(objectKey: string): Promise<void>;
  createDirectPresignedUrls?(
    objectKey: string,
    contentType: string,
    expiresInSec: number
  ): Promise<DirectPresignedMediaUrls | null>;
}
