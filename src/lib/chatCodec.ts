/**
 * Shared Pairwise AES-256-GCM Encryption Codec for Friend Grove Private Chat & Voice Wishes.
 * Encrypts message text, voice notes, photos, and videos client-side before storing on the
 * local PC server (`server/data/media/` & `server/data/vault.json`) or cloud storage (AWS/GCP),
 * allowing both connected friends to decrypt and play each other's messages & voice notes cleanly.
 */

const pairKeyCache = new Map<string, Promise<CryptoKey>>();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunk, bytes.length)));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function hasWebCrypto(): boolean {
  return typeof crypto !== 'undefined' && Boolean(crypto.subtle);
}

function getPairCacheId(memberA: string, memberB: string): string {
  return [memberA.trim(), memberB.trim()].sort().join('|');
}

export function derivePairAesKey(memberA: string, memberB: string): Promise<CryptoKey> {
  const pairId = getPairCacheId(memberA, memberB);
  const cached = pairKeyCache.get(pairId);
  if (cached) return cached;

  const promise = (async () => {
    const material = new TextEncoder().encode(`friend-grove-pair-e2ee-v1|${pairId}`);
    const digest = await crypto.subtle.digest('SHA-256', material);
    return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]);
  })();

  pairKeyCache.set(pairId, promise);
  return promise;
}

export async function encryptTextForPeer(
  plaintext: string,
  myMemberId: string,
  peerMemberId: string
): Promise<{ ciphertext: string; ivBase64: string }> {
  const encoded = new TextEncoder().encode(plaintext);
  if (!hasWebCrypto()) {
    return { ciphertext: bytesToBase64(encoded), ivBase64: 'plain' };
  }
  const key = await derivePairAesKey(myMemberId, peerMemberId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    ivBase64: bytesToBase64(iv),
  };
}

export async function decryptTextFromPeer(
  ciphertext: string,
  ivBase64: string | undefined,
  myMemberId: string,
  peerMemberId: string
): Promise<string> {
  if (!ciphertext) return '';
  if (!ivBase64 || ivBase64 === 'plain' || !hasWebCrypto()) {
    try {
      return new TextDecoder().decode(base64ToBytes(ciphertext));
    } catch {
      return ciphertext;
    }
  }
  try {
    const key = await derivePairAesKey(myMemberId, peerMemberId);
    const iv = base64ToBytes(ivBase64);
    const cipherBytes = base64ToBytes(ciphertext);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      cipherBytes as BufferSource
    );
    return new TextDecoder().decode(decrypted);
  } catch {
    return '[Encrypted message]';
  }
}

export async function encryptBytesForPeer(
  buffer: ArrayBuffer,
  myMemberId: string,
  peerMemberId: string
): Promise<{ ciphertext: ArrayBuffer; ivBase64: string }> {
  if (!hasWebCrypto()) {
    return { ciphertext: buffer, ivBase64: 'plain' };
  }
  const key = await derivePairAesKey(myMemberId, peerMemberId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, buffer);
  return {
    ciphertext,
    ivBase64: bytesToBase64(iv),
  };
}

export async function decryptBytesFromPeer(
  cipherBuffer: ArrayBuffer,
  ivBase64: string | undefined,
  myMemberId: string,
  peerMemberId: string
): Promise<ArrayBuffer> {
  if (!ivBase64 || ivBase64 === 'plain' || !hasWebCrypto()) {
    return cipherBuffer;
  }
  const key = await derivePairAesKey(myMemberId, peerMemberId);
  const iv = base64ToBytes(ivBase64);
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    cipherBuffer
  );
}
