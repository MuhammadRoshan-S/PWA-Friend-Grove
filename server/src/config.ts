import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRootDir = path.resolve(__dirname, '..');

// Load server/.env reliably regardless of which working directory starts Node.js
dotenv.config({ path: path.join(serverRootDir, '.env') });
dotenv.config();

const boolFromEnv = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((v) => {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') return /^(1|true|yes|on)$/i.test(v.trim());
    return false;
  });

const optionalBoolFromEnv = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((v) => {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') {
      const trimmed = v.trim();
      if (!trimmed) return undefined;
      return /^(1|true|yes|on)$/i.test(trimmed);
    }
    return undefined;
  });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173,http://localhost:4173'),
  COOKIE_SAME_SITE: z.enum(['lax', 'none', 'strict']).default('lax'),
  APP_SECRET: z
    .string()
    .min(16)
    .default('friend-grove-dev-secret-replace-in-production'),

  // Database: PostgreSQL (Neon, AWS RDS, AWS Aurora, GCP Cloud SQL) when set; local JSON fallback when empty
  DATABASE_URL: z.string().optional().default(''),
  PG_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DATA_FILE_PATH: z.string().default('./data/vault-store.json'),

  // Pluggable encrypted media storage: 'auto' | 'local' | 'postgres' | 's3' (AWS S3 / GCP GCS / Cloudflare R2)
  MEDIA_STORAGE_DRIVER: z.enum(['auto', 'local', 'postgres', 's3']).default('auto'),
  MEDIA_STORAGE_DIR: z.string().default('./data/media'),

  // Cloud S3-compatible bucket settings (AWS S3, GCP Cloud Storage HMAC, or Cloudflare R2)
  // On AWS S3, S3_ENDPOINT may be left blank and is auto-derived from S3_REGION (https://s3.<region>.amazonaws.com).
  S3_ENDPOINT: z.string().optional().default(''),
  S3_BUCKET: z.string().optional().default(''),
  S3_REGION: z.string().optional().default('auto'),
  S3_ACCESS_KEY_ID: z.string().optional().default(''),
  S3_SECRET_ACCESS_KEY: z.string().optional().default(''),
  S3_SESSION_TOKEN: z.string().optional().default(''),
  S3_FORCE_PATH_STYLE: optionalBoolFromEnv,
  S3_DIRECT_PRESIGN: boolFromEnv.default(false),

  // Upload size ceilings (protects AWS S3 / GCP GCS / R2 storage & egress bills)
  MAX_VIDEO_UPLOAD_MB: z.coerce.number().int().min(5).max(500).default(200),
  MAX_IMAGE_UPLOAD_MB: z.coerce.number().int().min(1).max(100).default(15),
  MAX_AUDIO_UPLOAD_MB: z.coerce.number().int().min(1).max(100).default(15),

  // Session & token lifetimes
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  INVITE_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
  REJOIN_TTL_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
});

const parsed = envSchema.parse(process.env);

const resolvedS3Endpoint =
  parsed.S3_ENDPOINT.trim() ||
  (parsed.S3_BUCKET.trim() && parsed.S3_REGION.trim() && parsed.S3_REGION.trim() !== 'auto'
    ? `https://s3.${parsed.S3_REGION.trim()}.amazonaws.com`
    : '');

// AWS S3 prefers virtual-hosted style (<bucket>.s3.<region>.amazonaws.com); GCS / R2 / MinIO prefer path-style
const resolvedS3ForcePathStyle =
  parsed.S3_FORCE_PATH_STYLE !== undefined
    ? parsed.S3_FORCE_PATH_STYLE
    : !/\.amazonaws\.com(?:\/|$)/i.test(resolvedS3Endpoint);

export const config = {
  ...parsed,
  isProduction: parsed.NODE_ENV === 'production',
  corsOrigins: parsed.CORS_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  resolvedS3Endpoint,
  resolvedS3ForcePathStyle,
  mediaStorageDir: path.resolve(serverRootDir, parsed.MEDIA_STORAGE_DIR),
  dataFilePath: path.resolve(serverRootDir, parsed.DATA_FILE_PATH),
  maxVideoUploadBytes: parsed.MAX_VIDEO_UPLOAD_MB * 1024 * 1024,
  maxImageUploadBytes: parsed.MAX_IMAGE_UPLOAD_MB * 1024 * 1024,
  maxAudioUploadBytes: parsed.MAX_AUDIO_UPLOAD_MB * 1024 * 1024,
};
