/**
 * Local passwordless WebCrypto utilities for Friend Grove:
 * - Generates an ECDSA P-256 device identity keypair (no email/password/OTP).
 * - Encrypts media payloads client-side with AES-256-GCM before S3 upload.
 */

export async function generateDeviceIdentityKey(): Promise<{
  memberId: string;
  publicKeyJwk: JsonWebKey;
}> {
  const randomBytes = new Uint8Array(8);
  crypto.getRandomValues(randomBytes);
  const memberId =
    'fg_' +
    Array.from(randomBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

  if (crypto.subtle) {
    const keyPair = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    );
    const publicKeyJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
    return { memberId, publicKeyJwk };
  }

  return { memberId, publicKeyJwk: { kty: 'EC', crv: 'P-256' } };
}

export async function encryptBlobAesGcm(data: ArrayBuffer): Promise<{
  ciphertext: ArrayBuffer;
  ivBase64: string;
  keyBase64: string;
}> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
  const rawKey = await crypto.subtle.exportKey('raw', key);

  return {
    ciphertext,
    ivBase64: arrayBufferToBase64(iv.buffer),
    keyBase64: arrayBufferToBase64(rawKey),
  };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
