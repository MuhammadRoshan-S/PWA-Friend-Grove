import { buildAuthHeaders, getApiBaseUrl } from './apiClient';
import { decryptBytesFromPeer, encryptBytesForPeer } from './chatCodec';
import { encryptBlobAesGcm } from './crypto';

export const MAX_VIDEO_UPLOAD_MB = 200;
export const MAX_IMAGE_UPLOAD_MB = 15;
export const MAX_AUDIO_UPLOAD_MB = 15;

export const MAX_VIDEO_UPLOAD_BYTES = MAX_VIDEO_UPLOAD_MB * 1024 * 1024;
export const MAX_IMAGE_UPLOAD_BYTES = MAX_IMAGE_UPLOAD_MB * 1024 * 1024;
export const MAX_AUDIO_UPLOAD_BYTES = MAX_AUDIO_UPLOAD_MB * 1024 * 1024;

/** Files larger than 8 MB use zero-copy Object URLs instead of base64 Data URLs to protect mobile RAM */
const INLINE_DATA_URL_MAX_BYTES = 8 * 1024 * 1024;

export function maxBytesForMediaKind(kind: 'image' | 'video' | 'audio'): {
  maxMb: number;
  maxBytes: number;
} {
  if (kind === 'video') return { maxMb: MAX_VIDEO_UPLOAD_MB, maxBytes: MAX_VIDEO_UPLOAD_BYTES };
  if (kind === 'image') return { maxMb: MAX_IMAGE_UPLOAD_MB, maxBytes: MAX_IMAGE_UPLOAD_BYTES };
  return { maxMb: MAX_AUDIO_UPLOAD_MB, maxBytes: MAX_AUDIO_UPLOAD_BYTES };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb < 10 ? 1 : 1)} MB`;
}

export function validateMediaFileSize(
  file: Blob,
  kind: 'image' | 'video' | 'audio'
): { ok: true; maxMb: number } | { ok: false; maxMb: number; error: string } {
  const { maxMb, maxBytes } = maxBytesForMediaKind(kind);
  if (file.size > maxBytes) {
    const label = kind === 'video' ? 'Video' : kind === 'image' ? 'Photo' : 'Audio';
    return {
      ok: false,
      maxMb,
      error: `${label} is ${formatBytes(file.size)} — maximum allowed is ${maxMb} MB.`,
    };
  }
  return { ok: true, maxMb };
}

export interface EncryptedMediaUploadResult {
  s3ObjectKey: string;
  encryptedIv: string;
  previewDataUrl: string;
  mediaMimeType: string;
  byteLength: number;
  syncedToAws: boolean;
  serverError?: string;
}

function defaultMimeForKind(kind: 'image' | 'video' | 'audio'): string {
  if (kind === 'audio') return 'audio/webm';
  if (kind === 'video') return 'video/mp4';
  return 'image/jpeg';
}

/**
 * Encrypts photos, videos (<= 200 MB), or voice notes client-side (AES-256-GCM) and uploads the
 * encrypted bytes to the active backend media store:
 * - Local dev / Cloudflare Tunnel demo: stored on your PC in `local-media-bucket/` (S3 key layout)
 * - Production cloud: same `/v1/media/presign` endpoint swaps cleanly to AWS S3 / GCP GCS / R2!
 */
export async function encryptAndUploadMedia(
  file: Blob,
  kind: 'image' | 'video' | 'audio',
  pair?: { myId: string; peerId: string }
): Promise<EncryptedMediaUploadResult> {
  const check = validateMediaFileSize(file, kind);
  if (!check.ok) {
    throw new Error(check.error);
  }

  const buffer = await file.arrayBuffer();
  const { ciphertext, ivBase64 } = pair
    ? await encryptBytesForPeer(buffer, pair.myId, pair.peerId)
    : await encryptBlobAesGcm(buffer);

  const mediaMimeType = file.type || defaultMimeForKind(kind);
  const s3ObjectKey = `encrypted/${kind}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.enc`;
  const apiBase = getApiBaseUrl();
  let syncedToAws = false;
  let serverError: string | undefined;

  try {
    const presignRes = await fetch(`${apiBase}/v1/media/presign`, {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        objectKey: s3ObjectKey,
        contentType: 'application/octet-stream',
        byteLength: ciphertext.byteLength,
      }),
    });
    if (presignRes.status === 413) {
      const errBody = (await presignRes.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error || `File exceeds the ${check.maxMb} MB server upload limit.`);
    }
    if (presignRes.ok) {
      const presigned = (await presignRes.json()) as {
        uploadUrl: string;
        uploadPath?: string;
        directPresign?: boolean;
      };
      // Direct presigned AWS S3 / GCP Cloud Storage PUT URLs must omit cookies (`credentials: 'omit'`)
      // because S3/GCS CORS rejects `Access-Control-Allow-Credentials` on presigned uploads.
      const isDirectCloudUpload = Boolean(presigned.directPresign || !presigned.uploadPath);
      const uploadTarget = isDirectCloudUpload
        ? presigned.uploadUrl
        : !apiBase
        ? presigned.uploadPath!
        : `${apiBase}${presigned.uploadPath!}`;

      const putRes = await fetch(uploadTarget, {
        method: 'PUT',
        credentials: isDirectCloudUpload ? 'omit' : 'include',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: ciphertext,
      });
      if (putRes.status === 413) {
        const errBody = (await putRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `File exceeds the ${check.maxMb} MB server upload limit.`);
      }
      syncedToAws = putRes.ok;
      if (!putRes.ok) serverError = `Upload failed (${putRes.status})`;
    } else {
      serverError = `Presign failed (${presignRes.status})`;
    }
  } catch (err) {
    if (err instanceof Error && /exceeds|maximum|limit/i.test(err.message)) {
      throw err;
    }
    syncedToAws = false;
  }

  // Avoid base64-encoding large videos in RAM: use zero-copy Object URLs for videos / >8 MB blobs
  const previewDataUrl =
    kind === 'video' || file.size > INLINE_DATA_URL_MAX_BYTES
      ? URL.createObjectURL(file)
      : await blobToDataUrl(file);

  return {
    s3ObjectKey,
    encryptedIv: ivBase64,
    previewDataUrl,
    mediaMimeType,
    byteLength: ciphertext.byteLength,
    syncedToAws,
    serverError,
  };
}

/**
 * Downloads encrypted media bytes from the PC/cloud server (`/v1/media/blob/*`),
 * decrypts them using the shared pairwise AES-256-GCM key, and returns a playable URL.
 */
export async function downloadAndDecryptMedia(params: {
  objectKey: string;
  encryptedIv?: string;
  mimeType?: string;
  kind?: 'image' | 'video' | 'audio';
  myId: string;
  peerId: string;
}): Promise<string | null> {
  try {
    const apiBase = getApiBaseUrl();
    const cleanKey = params.objectKey.replace(/^\/+/, '');
    const res = await fetch(`${apiBase}/v1/media/blob/${cleanKey}`, {
      method: 'GET',
      credentials: 'include',
      headers: buildAuthHeaders(),
    });
    if (!res.ok) return null;

    const cipherBuffer = await res.arrayBuffer();
    const plainBuffer = await decryptBytesFromPeer(
      cipherBuffer,
      params.encryptedIv,
      params.myId,
      params.peerId
    );
    const mime = params.mimeType || defaultMimeForKind(params.kind ?? 'audio');
    const blob = new Blob([plainBuffer], { type: mime });
    if (params.kind === 'video' || blob.size > INLINE_DATA_URL_MAX_BYTES) {
      return URL.createObjectURL(blob);
    }
    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const [header, b64] = dataUrl.split(',');
    if (!header || !b64) return null;
    const mimeMatch = /data:([^;]+);base64/i.exec(header);
    const mime = mimeMatch?.[1] || 'application/octet-stream';
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
