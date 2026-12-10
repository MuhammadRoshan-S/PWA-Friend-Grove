import fs from 'node:fs/promises';
import path from 'node:path';
import type { MediaBlobPayload, MediaStorageAdapter } from './interface.js';

/**
 * Local filesystem adapter storing encrypted `.enc` voice, photo, and video blobs on disk.
 * Ideal for local development and single-PC Cloudflare Tunnel demos.
 */
export class LocalDiskMediaStore implements MediaStorageAdapter {
  readonly driver = 'local' as const;

  constructor(private readonly baseDir: string) {}

  private resolveSafePath(objectKey: string): string {
    const resolvedBase = path.resolve(this.baseDir);
    const targetPath = path.resolve(resolvedBase, objectKey);
    if (!targetPath.startsWith(resolvedBase + path.sep) && targetPath !== resolvedBase) {
      throw new Error('Invalid local media storage path');
    }
    return targetPath;
  }

  async putObject(objectKey: string, data: Buffer, _contentType: string): Promise<void> {
    const targetPath = this.resolveSafePath(objectKey);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, data);
  }

  async getObject(objectKey: string): Promise<MediaBlobPayload | null> {
    const targetPath = this.resolveSafePath(objectKey);
    try {
      const data = await fs.readFile(targetPath);
      return { data, contentType: 'application/octet-stream' };
    } catch {
      return null;
    }
  }

  async deleteObject(objectKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(objectKey);
    try {
      await fs.unlink(targetPath);
    } catch {
      // Ignore already-deleted files
    }
  }
}
