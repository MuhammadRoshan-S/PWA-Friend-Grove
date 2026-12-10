/**
 * W3C WebAuthn Passkey + Zero-Knowledge Vault Key helper for Friend Grove:
 * - Android Chrome (HTTPS): stores discoverable Passkey in Google Passkey (Google Password Manager)
 * - iOS Safari (HTTPS): stores discoverable Passkey in Apple iCloud Keychain
 * - Packs compact identity (`memberId|YYYY-MM-DD|displayName`, <= 64 bytes) inside `user.id`
 *   so Google/Apple Passkey itself restores Name + DOB + Member ID even after PWA deletion!
 * - Uses WebAuthn `prf` extension (when supported) with deterministic PBKDF2 fallback
 *   to derive a client-only AES-256-GCM key for zero-knowledge cloud vault restore.
 */

export interface PasskeyCapability {
  supported: boolean;
  rpId: string | null;
  reason?: string;
}

export interface CreatedPasskeyResult {
  credentialId: string;
  rpId: string;
  createdAt: string;
  prfKeyBase64?: string;
}

export interface SignedInPasskeyResult {
  credentialId: string;
  rpId: string;
  memberId?: string;
  dateOfBirth?: string;
  displayName?: string;
  prfKeyBase64?: string;
}

const PRF_SALT_TEXT = 'friend-grove-e2ee-vault-v1';

interface PrfExtensionOutputs {
  prf?: {
    enabled?: boolean;
    results?: {
      first?: ArrayBuffer;
    };
  };
}

function isIpAddress(host: string): boolean {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  if (host.includes(':') || host.startsWith('[')) return true;
  return false;
}

function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padded =
    value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function getPrfSaltBuffer(): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(PRF_SALT_TEXT);
  const buf = new ArrayBuffer(encoded.byteLength);
  const out = new Uint8Array(buf);
  out.set(encoded);
  return out;
}

/**
 * Packs `memberId|YYYY-MM-DD|displayName` strictly within WebAuthn's 64-byte `user.id` limit.
 * Syncs automatically inside Google Passkey (Android) and Apple iCloud Keychain (iOS).
 */
export function encodePasskeyUserHandle(params: {
  memberId: string;
  dateOfBirth: string;
  displayName: string;
}): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const cleanMember = params.memberId.replace(/\|/g, '').slice(0, 22);
  const cleanDob = (params.dateOfBirth || '').replace(/\|/g, '').slice(0, 10);
  let cleanName = params.displayName.replace(/\|/g, ' ').trim();

  let encoded = encoder.encode(`${cleanMember}|${cleanDob}|${cleanName}`);
  while (encoded.byteLength > 64 && cleanName.length > 1) {
    cleanName = cleanName.slice(0, -1).trim();
    encoded = encoder.encode(`${cleanMember}|${cleanDob}|${cleanName}`);
  }
  if (encoded.byteLength > 64) {
    encoded = encoded.slice(0, 64);
  }

  const buf = new ArrayBuffer(encoded.byteLength);
  const out = new Uint8Array(buf);
  out.set(encoded);
  return out;
}

export function decodePasskeyUserHandle(
  userHandle: ArrayBuffer | null
): { memberId?: string; dateOfBirth?: string; displayName?: string } {
  if (!userHandle || userHandle.byteLength === 0) return {};
  try {
    const raw = new TextDecoder().decode(userHandle).trim();
    if (!raw) return {};
    const parts = raw.split('|');
    if (parts.length >= 3) {
      return {
        memberId: parts[0] || undefined,
        dateOfBirth: /^\d{4}-\d{2}-\d{2}$/.test(parts[1]) ? parts[1] : undefined,
        displayName: parts.slice(2).join('|').trim() || undefined,
      };
    }
    return { memberId: raw };
  } catch {
    return {};
  }
}

export function getPasskeyCapability(): PasskeyCapability {
  if (typeof window === 'undefined') {
    return { supported: false, rpId: null, reason: 'Unavailable outside browser' };
  }
  if (!window.isSecureContext) {
    return {
      supported: false,
      rpId: null,
      reason: 'Google Passkey requires an HTTPS connection (secure origin).',
    };
  }
  if (typeof window.PublicKeyCredential === 'undefined' || !navigator.credentials) {
    return {
      supported: false,
      rpId: null,
      reason: 'This browser does not support WebAuthn Passkeys.',
    };
  }

  const host = window.location.hostname;
  if (!host || isIpAddress(host)) {
    return {
      supported: false,
      rpId: null,
      reason: 'Google Passkey requires a domain name (HTTPS) rather than a raw IP address.',
    };
  }

  return { supported: true, rpId: host };
}

export async function createSanctuaryPasskey(params: {
  memberId: string;
  displayName: string;
  dateOfBirth?: string;
}): Promise<CreatedPasskeyResult> {
  const cap = getPasskeyCapability();
  if (!cap.supported || !cap.rpId) {
    throw new Error(cap.reason || 'Passkey is unavailable in this browser.');
  }

  const challenge = new Uint8Array(new ArrayBuffer(32));
  crypto.getRandomValues(challenge);

  const userHandleBytes = encodePasskeyUserHandle({
    memberId: params.memberId,
    dateOfBirth: params.dateOfBirth || '',
    displayName: params.displayName,
  });

  const publicKeyOptions: PublicKeyCredentialCreationOptions = {
    challenge,
    rp: {
      name: 'Friend Grove',
      id: cap.rpId,
    },
    user: {
      id: userHandleBytes,
      name: params.displayName,
      displayName: params.displayName,
    },
    pubKeyCredParams: [
      { type: 'public-key', alg: -7 }, // ES256 (P-256)
      { type: 'public-key', alg: -257 }, // RS256 fallback
    ],
    authenticatorSelection: {
      authenticatorAttachment: 'platform',
      residentKey: 'required',
      requireResidentKey: true,
      userVerification: 'required',
    },
    attestation: 'none',
    timeout: 60000,
    extensions: {
      prf: {
        eval: {
          first: getPrfSaltBuffer(),
        },
      },
    } as AuthenticationExtensionsClientInputs,
  };

  const credential = (await navigator.credentials.create({
    publicKey: publicKeyOptions,
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('No passkey was created. Please try again.');
  }

  let prfKeyBase64: string | undefined;
  try {
    const ext = credential.getClientExtensionResults() as PrfExtensionOutputs;
    const first = ext?.prf?.results?.first;
    if (first && first.byteLength >= 16) {
      prfKeyBase64 = bufferToBase64Url(first);
    }
  } catch {
    // PRF not supported on older browser — deterministic fallback handles encryption cleanly
  }

  return {
    credentialId: bufferToBase64Url(credential.rawId),
    rpId: cap.rpId,
    createdAt: new Date().toISOString(),
    prfKeyBase64,
  };
}

/**
 * Prompts Google Passkey (Android) or Apple iCloud Keychain (iOS) to pick a saved
 * Friend Grove Passkey for this domain, returning credentialId + decoded identity + PRF secret.
 */
export async function signInWithSanctuaryPasskey(
  allowCredentialId?: string
): Promise<SignedInPasskeyResult> {
  const cap = getPasskeyCapability();
  if (!cap.supported || !cap.rpId) {
    throw new Error(cap.reason || 'Passkey sign-in is unavailable in this browser.');
  }

  const challenge = new Uint8Array(new ArrayBuffer(32));
  crypto.getRandomValues(challenge);

  const publicKeyOptions: PublicKeyCredentialRequestOptions = {
    challenge,
    rpId: cap.rpId,
    userVerification: 'required',
    allowCredentials: allowCredentialId
      ? [{ id: base64UrlToUint8Array(allowCredentialId), type: 'public-key' }]
      : undefined,
    timeout: 60000,
    extensions: {
      prf: {
        eval: {
          first: getPrfSaltBuffer(),
        },
      },
    } as AuthenticationExtensionsClientInputs,
  };

  const assertion = (await navigator.credentials.get({
    publicKey: publicKeyOptions,
  })) as PublicKeyCredential | null;

  if (!assertion) {
    throw new Error('Passkey sign-in was cancelled.');
  }

  const authResp = assertion.response as AuthenticatorAssertionResponse;
  const decoded = decodePasskeyUserHandle(authResp.userHandle);

  let prfKeyBase64: string | undefined;
  try {
    const ext = assertion.getClientExtensionResults() as PrfExtensionOutputs;
    const first = ext?.prf?.results?.first;
    if (first && first.byteLength >= 16) {
      prfKeyBase64 = bufferToBase64Url(first);
    }
  } catch {
    // PRF optional
  }

  return {
    credentialId: bufferToBase64Url(assertion.rawId),
    rpId: cap.rpId,
    memberId: decoded.memberId,
    dateOfBirth: decoded.dateOfBirth,
    displayName: decoded.displayName,
    prfKeyBase64,
  };
}

export async function verifySanctuaryPasskey(credentialId?: string): Promise<string> {
  const res = await signInWithSanctuaryPasskey(credentialId);
  return res.credentialId;
}

/**
 * Derives a deterministic client-side AES-256-GCM key for zero-knowledge encrypted
 * cloud vault sync & restore (prefers WebAuthn PRF secret; gracefully falls back to
 * PBKDF2-SHA256 over passkey-synced credential material when PRF is unavailable).
 */
export async function deriveVaultAesKey(params: {
  credentialId: string;
  memberId: string;
  prfKeyBase64?: string;
}): Promise<CryptoKey> {
  const seedText = params.prfKeyBase64
    ? `prf:${params.prfKeyBase64}`
    : `cred:${params.credentialId}:${params.memberId}`;
  const seedBytes = new TextEncoder().encode(seedText);
  const baseKey = await crypto.subtle.importKey('raw', seedBytes, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: getPrfSaltBuffer(),
      iterations: 100_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptVaultSnapshot(
  vaultData: unknown,
  aesKey: CryptoKey
): Promise<{ encryptedPayload: string; ivBase64: string }> {
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(iv);
  const plaintext = new TextEncoder().encode(JSON.stringify(vaultData));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plaintext);
  return {
    encryptedPayload: bufferToBase64Url(ciphertext),
    ivBase64: bufferToBase64Url(iv.buffer),
  };
}

export async function decryptVaultSnapshot<T>(
  encryptedPayload: string,
  ivBase64: string,
  aesKey: CryptoKey
): Promise<T> {
  const iv = base64UrlToUint8Array(ivBase64);
  const ciphertext = base64UrlToUint8Array(encryptedPayload);
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ciphertext);
  return JSON.parse(new TextDecoder().decode(plaintext)) as T;
}
