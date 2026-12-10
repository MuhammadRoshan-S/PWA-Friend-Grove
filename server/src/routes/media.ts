import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { createRequireAuth } from '../lib/authGuard.js';
import {
  sanitizeObjectKey,
  signMediaUploadToken,
  verifyMediaUploadToken,
} from '../lib/security.js';
import type { MediaStorageAdapter } from '../media/interface.js';
import type { DataStore } from '../store/interface.js';

const presignSchema = z.object({
  objectKey: z.string().min(3).max(240),
  contentType: z.string().default('application/octet-stream'),
  byteLength: z.number().int().min(1).optional(),
});

// Allow 64 KiB encryption/framing overhead above the configured media MB cap
const ENCRYPTION_OVERHEAD_BYTES = 64 * 1024;

function getLimitForObjectKey(safeKey: string): { kind: 'video' | 'image' | 'audio'; maxMb: number; maxBytes: number } {
  if (safeKey.startsWith('encrypted/video/')) {
    return {
      kind: 'video',
      maxMb: config.MAX_VIDEO_UPLOAD_MB,
      maxBytes: config.maxVideoUploadBytes,
    };
  }
  if (safeKey.startsWith('encrypted/image/')) {
    return {
      kind: 'image',
      maxMb: config.MAX_IMAGE_UPLOAD_MB,
      maxBytes: config.maxImageUploadBytes,
    };
  }
  return {
    kind: 'audio',
    maxMb: config.MAX_AUDIO_UPLOAD_MB,
    maxBytes: config.maxAudioUploadBytes,
  };
}

export function registerMediaRoutes(
  app: FastifyInstance,
  store: DataStore,
  mediaStore: MediaStorageAdapter
): void {
  const requireAuth = createRequireAuth(store);

  const maxBodyLimit =
    Math.max(config.maxVideoUploadBytes, config.maxImageUploadBytes, config.maxAudioUploadBytes) +
    1024 * 1024;

  // Accept raw encrypted ciphertext bytes on PUT /v1/media/upload?token=...
  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer', bodyLimit: maxBodyLimit },
    (_req, body, done) => {
      done(null, body);
    }
  );

  // Matches frontend src/lib/s3Media.ts: POST /v1/media/presign
  app.post('/v1/media/presign', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = presignSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid media presign request' });
    }

    const safeKey = sanitizeObjectKey(parsed.data.objectKey);
    if (!safeKey) {
      return reply.code(400).send({ error: 'Unsafe objectKey path' });
    }

    const limit = getLimitForObjectKey(safeKey);
    if (
      typeof parsed.data.byteLength === 'number' &&
      parsed.data.byteLength > limit.maxBytes + ENCRYPTION_OVERHEAD_BYTES
    ) {
      return reply.code(413).send({
        error: `${limit.kind[0].toUpperCase()}${limit.kind.slice(1)} exceeds the ${limit.maxMb} MB maximum upload limit`,
        maxBytes: limit.maxBytes,
        maxMb: limit.maxMb,
      });
    }

    const member = request.member!;

    // Optional direct browser <-> AWS S3 / GCP Cloud Storage / R2 presigned transfer when S3_DIRECT_PRESIGN=true
    if (mediaStore.createDirectPresignedUrls) {
      const direct = await mediaStore.createDirectPresignedUrls(
        safeKey,
        parsed.data.contentType,
        300
      );
      if (direct) {
        await store.recordMediaObject({
          objectKey: safeKey,
          ownerId: member.memberId,
          contentType: parsed.data.contentType || 'application/octet-stream',
          byteLength: parsed.data.byteLength ?? 0,
          uploadedAt: new Date().toISOString(),
        });
        return {
          objectKey: safeKey,
          mediaDriver: mediaStore.driver,
          directPresign: true,
          uploadUrl: direct.uploadUrl,
          downloadUrl: direct.downloadUrl,
          maxBytes: limit.maxBytes,
          maxMb: limit.maxMb,
          expiresInSec: 300,
        };
      }
    }

    const token = signMediaUploadToken(safeKey, member.memberId, 300);
    const forwardedProto = request.headers['x-forwarded-proto'];
    const protocol =
      (Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto)?.split(',')[0]?.trim() ||
      request.protocol ||
      'http';
    const host =
      (request.headers['x-forwarded-host'] as string | undefined) ||
      request.headers.host ||
      `localhost:${config.PORT}`;

    const uploadPath = `/v1/media/upload?token=${encodeURIComponent(token)}`;
    const downloadPath = `/v1/media/blob/${safeKey}`;

    return {
      objectKey: safeKey,
      mediaDriver: mediaStore.driver,
      uploadPath,
      downloadPath,
      uploadUrl: `${protocol}://${host}${uploadPath}`,
      downloadUrl: `${protocol}://${host}${downloadPath}`,
      maxBytes: limit.maxBytes,
      maxMb: limit.maxMb,
      expiresInSec: 300,
    };
  });

  // Signed PUT upload target storing ONLY client-encrypted AES-256-GCM ciphertext bytes
  // Routed seamlessly into LocalDiskMediaStore, PostgresMediaStore, or S3CompatibleMediaStore (AWS S3 / GCP GCS / R2)
  app.put('/v1/media/upload', async (request, reply) => {
    const { token } = request.query as { token?: string };
    const verified = token ? verifyMediaUploadToken(token) : null;
    if (!verified) {
      return reply.code(401).send({ error: 'Invalid or expired media upload token' });
    }

    const body = request.body;
    const buffer = Buffer.isBuffer(body)
      ? body
      : typeof body === 'string'
      ? Buffer.from(body)
      : null;

    if (!buffer || buffer.byteLength === 0) {
      return reply.code(400).send({ error: 'Empty encrypted media payload' });
    }

    const limit = getLimitForObjectKey(verified.objectKey);
    if (buffer.byteLength > limit.maxBytes + ENCRYPTION_OVERHEAD_BYTES) {
      return reply.code(413).send({
        error: `${limit.kind[0].toUpperCase()}${limit.kind.slice(1)} exceeds the ${limit.maxMb} MB maximum upload limit`,
        maxBytes: limit.maxBytes,
        maxMb: limit.maxMb,
      });
    }

    const contentType = 'application/octet-stream';

    // Record metadata first so PostgresMediaStore can attach BYTEA to the existing row atomically
    await store.recordMediaObject({
      objectKey: verified.objectKey,
      ownerId: verified.ownerId,
      contentType,
      byteLength: buffer.byteLength,
      uploadedAt: new Date().toISOString(),
    });

    await mediaStore.putObject(verified.objectKey, buffer, contentType);

    return reply.code(200).send({
      ok: true,
      objectKey: verified.objectKey,
      mediaDriver: mediaStore.driver,
      byteLength: buffer.byteLength,
    });
  });

  // Authenticated encrypted media blob retrieval (works identically across local disk, PostgreSQL BYTEA, and AWS/GCP/R2 S3)
  app.get('/v1/media/blob/*', { preHandler: requireAuth }, async (request, reply) => {
    const rawKey = (request.params as { '*': string })['*'];
    const safeKey = sanitizeObjectKey(rawKey);
    if (!safeKey) return reply.code(400).send({ error: 'Invalid objectKey' });

    const meta = await store.getMediaObject(safeKey);
    if (!meta) return reply.code(404).send({ error: 'Encrypted media not found' });

    const blob = await mediaStore.getObject(safeKey);
    if (!blob) {
      return reply.code(404).send({ error: 'Encrypted media file unavailable' });
    }

    reply.header('Content-Type', blob.contentType || meta.contentType);
    reply.header('Cache-Control', 'private, max-age=3600');
    return reply.send(blob.data);
  });
}
