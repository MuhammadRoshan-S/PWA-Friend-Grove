import { encryptBlobAesGcm } from './crypto';

export interface EncryptedMediaUploadResult {
  s3ObjectKey: string;
  encryptedIv: string;
  previewDataUrl: string;
  byteLength: number;
  syncedToAws: boolean;
}

/**
 * Encrypts photos, videos, or voice notes client-side (AES-256-GCM) before uploading
 * to a private AWS S3 presigned URL (configured via VITE_API_BASE_URL).
 * Falls back gracefully to local encrypted preview when running offline / without AWS keys.
 */
export async function encryptAndUploadMedia(
  file: Blob,
  kind: 'image' | 'video' | 'audio'
): Promise<EncryptedMediaUploadResult> {
  const buffer = await file.arrayBuffer();
  const { ciphertext, ivBase64 } = await encryptBlobAesGcm(buffer);
  const s3ObjectKey = `encrypted/${kind}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.enc`;

  const apiBase = import.meta.env.VITE_API_BASE_URL as string | undefined;
  let syncedToAws = false;

  if (apiBase) {
    try {
      const presignRes = await fetch(`${apiBase}/v1/media/presign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ objectKey: s3ObjectKey, contentType: 'application/octet-stream' }),
      });
      if (presignRes.ok) {
        const { uploadUrl } = (await presignRes.json()) as { uploadUrl: string };
        const putRes = await fetch(uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: ciphertext,
        });
        syncedToAws = putRes.ok;
      }
    } catch {
      syncedToAws = false;
    }
  }

  const previewDataUrl = await blobToDataUrl(file);

  return {
    s3ObjectKey,
    encryptedIv: ivBase64,
    previewDataUrl,
    byteLength: ciphertext.byteLength,
    syncedToAws,
  };
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
