import crypto from 'node:crypto';
import { config } from '../config.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function generateShortCode(prefix: 'FGR' | 'RJN'): string {
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${prefix}-${suffix}`;
}

export function computeEtag(memberId: string, version: number, updatedAt: string): string {
  const digest = sha256Hex(`${memberId}:${version}:${updatedAt}`).slice(0, 16);
  return `"fg-${version}-${digest}"`;
}

export function signMediaUploadToken(objectKey: string, ownerId: string, ttlSec = 300): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const payload = Buffer.from(JSON.stringify({ objectKey, ownerId, exp })).toString('base64url');
  const sig = crypto
    .createHmac('sha256', config.APP_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyMediaUploadToken(
  token: string
): { objectKey: string; ownerId: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;

  const expectedSig = crypto
    .createHmac('sha256', config.APP_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      objectKey?: string;
      ownerId?: string;
      exp?: number;
    };
    if (!parsed.objectKey || !parsed.ownerId || !parsed.exp) return null;
    if (Math.floor(Date.now() / 1000) > parsed.exp) return null;
    return { objectKey: parsed.objectKey, ownerId: parsed.ownerId };
  } catch {
    return null;
  }
}

export function sanitizeObjectKey(rawKey: string): string | null {
  const normalized = rawKey.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('..') || !/^[a-zA-Z0-9/_\-.]+$/.test(normalized)) {
    return null;
  }
  return normalized;
}
