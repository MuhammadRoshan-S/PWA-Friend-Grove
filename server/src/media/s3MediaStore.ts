import crypto from 'node:crypto';
import type {
  DirectPresignedMediaUrls,
  MediaBlobPayload,
  MediaStorageAdapter,
} from './interface.js';

export interface S3StorageConfig {
  endpoint: string; // e.g. https://s3.ap-south-1.amazonaws.com | https://storage.googleapis.com | https://<acct>.r2.cloudflarestorage.com
  bucket: string;
  region: string; // e.g. ap-south-1 | us-east-1 | auto
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string; // Optional AWS STS temporary security token (ECS / App Runner / IAM roles)
  forcePathStyle?: boolean;
  directPresign?: boolean;
}

function sha256Hex(payload: Buffer | string): string {
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeObjectPath(key: string): string {
  return key
    .split('/')
    .map((segment) => encodeRfc3986(segment))
    .join('/');
}

function formatAmzDates(date = new Date()): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso, // YYYYMMDDTHHMMSSZ
    dateStamp: iso.slice(0, 8), // YYYYMMDD
  };
}

/**
 * Zero-dependency AWS Signature Version 4 (SigV4) S3-compatible object storage adapter.
 * Works natively with:
 * - AWS S3 (S3_ENDPOINT=https://s3.<region>.amazonaws.com)
 * - Google Cloud Storage S3 Interoperability (S3_ENDPOINT=https://storage.googleapis.com + HMAC keys)
 * - Cloudflare R2 (S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com)
 * - MinIO / DigitalOcean Spaces
 */
export class S3CompatibleMediaStore implements MediaStorageAdapter {
  readonly driver = 's3' as const;

  constructor(private readonly cfg: S3StorageConfig) {}

  private buildObjectUrl(objectKey: string): { url: URL; canonicalUri: string; host: string } {
    const cleanEndpoint = this.cfg.endpoint.replace(/\/+$/, '');
    const base = new URL(cleanEndpoint);
    const encodedKey = encodeObjectPath(objectKey.replace(/^\/+/, ''));

    if (this.cfg.forcePathStyle !== false) {
      const canonicalUri = `/${encodeRfc3986(this.cfg.bucket)}/${encodedKey}`;
      const url = new URL(`${base.origin}${canonicalUri}`);
      return { url, canonicalUri, host: url.host };
    }

    const host = `${this.cfg.bucket}.${base.host}`;
    const canonicalUri = `/${encodedKey}`;
    const url = new URL(`${base.protocol}//${host}${canonicalUri}`);
    return { url, canonicalUri, host };
  }

  private deriveSigningKey(dateStamp: string): Buffer {
    const kDate = hmacSha256(`AWS4${this.cfg.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, this.cfg.region);
    const kService = hmacSha256(kRegion, 's3');
    return hmacSha256(kService, 'aws4_request');
  }

  private signHeaders(
    method: 'PUT' | 'GET' | 'DELETE',
    objectKey: string,
    payload: Buffer | string,
    extraHeaders: Record<string, string> = {}
  ): { url: string; headers: Record<string, string> } {
    const { url, canonicalUri, host } = this.buildObjectUrl(objectKey);
    const { amzDate, dateStamp } = formatAmzDates();
    const payloadHash = sha256Hex(payload);

    const lowerHeaders: Record<string, string> = {
      host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    };
    if (this.cfg.sessionToken) {
      lowerHeaders['x-amz-security-token'] = this.cfg.sessionToken.trim();
    }
    for (const [k, v] of Object.entries(extraHeaders)) {
      lowerHeaders[k.toLowerCase()] = v.trim();
    }

    const sortedKeys = Object.keys(lowerHeaders).sort();
    const canonicalHeaders = sortedKeys.map((k) => `${k}:${lowerHeaders[k]}\n`).join('');
    const signedHeaders = sortedKeys.join(';');

    const canonicalRequest = [
      method,
      canonicalUri,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const scope = `${dateStamp}/${this.cfg.region}/s3/aws4_request`;
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join(
      '\n'
    );
    const signature = hmacSha256(this.deriveSigningKey(dateStamp), stringToSign).toString('hex');

    const headers: Record<string, string> = {
      ...extraHeaders,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      ...(this.cfg.sessionToken ? { 'x-amz-security-token': this.cfg.sessionToken.trim() } : {}),
      Authorization: `AWS4-HMAC-SHA256 Credential=${this.cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    };

    return { url: url.toString(), headers };
  }

  private createPresignedUrl(
    method: 'PUT' | 'GET',
    objectKey: string,
    expiresInSec: number
  ): string {
    const { url, canonicalUri, host } = this.buildObjectUrl(objectKey);
    const { amzDate, dateStamp } = formatAmzDates();
    const scope = `${dateStamp}/${this.cfg.region}/s3/aws4_request`;

    const queryPairs: Array<[string, string]> = [
      ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
      ['X-Amz-Credential', `${this.cfg.accessKeyId}/${scope}`],
      ['X-Amz-Date', amzDate],
      ['X-Amz-Expires', String(Math.max(60, Math.min(86400, expiresInSec)))],
      ['X-Amz-SignedHeaders', 'host'],
    ];
    if (this.cfg.sessionToken) {
      queryPairs.push(['X-Amz-Security-Token', this.cfg.sessionToken.trim()]);
    }
    queryPairs.sort((a, b) => a[0].localeCompare(b[0]));

    const canonicalQuery = queryPairs
      .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
      .join('&');
    const canonicalRequest = [
      method,
      canonicalUri,
      canonicalQuery,
      `host:${host}\n`,
      'host',
      'UNSIGNED-PAYLOAD',
    ].join('\n');

    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join(
      '\n'
    );
    const signature = hmacSha256(this.deriveSigningKey(dateStamp), stringToSign).toString('hex');

    return `${url.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  }

  async putObject(objectKey: string, data: Buffer, contentType: string): Promise<void> {
    const { url, headers } = this.signHeaders('PUT', objectKey, data, {
      'Content-Type': contentType || 'application/octet-stream',
    });
    const res = await fetch(url, {
      method: 'PUT',
      headers,
      body: new Uint8Array(data),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => res.statusText);
      throw new Error(`S3 PUT failed (${res.status}): ${body.slice(0, 200)}`);
    }
  }

  async getObject(objectKey: string): Promise<MediaBlobPayload | null> {
    const { url, headers } = this.signHeaders('GET', objectKey, '');
    const res = await fetch(url, { method: 'GET', headers });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`S3 GET failed (${res.status})`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return {
      data: buf,
      contentType: res.headers.get('content-type') || 'application/octet-stream',
    };
  }

  async deleteObject(objectKey: string): Promise<void> {
    const { url, headers } = this.signHeaders('DELETE', objectKey, '');
    const res = await fetch(url, { method: 'DELETE', headers });
    if (!res.ok && res.status !== 404) {
      throw new Error(`S3 DELETE failed (${res.status})`);
    }
  }

  async createDirectPresignedUrls(
    objectKey: string,
    _contentType: string,
    expiresInSec: number
  ): Promise<DirectPresignedMediaUrls | null> {
    if (!this.cfg.directPresign) return null;
    return {
      uploadUrl: this.createPresignedUrl('PUT', objectKey, expiresInSec),
      downloadUrl: this.createPresignedUrl('GET', objectKey, Math.max(expiresInSec, 3600)),
    };
  }
}
