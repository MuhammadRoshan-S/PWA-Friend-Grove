import { WISH_TREE_STUDIO_SRC, WISH_TREE_TURNTABLE_BIN } from '../data/wishes';

// Module-level caches that survive mode switches with zero re-downloads and zero main-bundle bloat.
let posterDecoded = false;
let posterPreloadPromise: Promise<boolean> | null = null;
// Keep a strong reference to the decoded Image so Android/iOS browser image cache keeps Frame 0 hot.
let pinnedPosterImg: HTMLImageElement | null = null;

let cachedTreeBlobs: Blob[] | null = null;
let cachedTreeBlobsPromise: Promise<Blob[]> | null = null;

export function isWishTreePosterDecoded(): boolean {
  return posterDecoded;
}

export function markWishTreePosterDecoded(): void {
  posterDecoded = true;
}

export function getCachedWishTreeBlobs(): Blob[] | null {
  return cachedTreeBlobs;
}

/**
 * Fetch and decode the 61 KB Frame 0 Wish Tree studio poster ahead of time so
 * navigating to Wish Tree reveals the tree + portraits atomically on Frame 1.
 */
export function preloadWishTreePoster(): Promise<boolean> {
  if (posterDecoded) return Promise.resolve(true);
  if (!posterPreloadPromise) {
    posterPreloadPromise = new Promise<boolean>((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      pinnedPosterImg = img;

      const finish = (ok: boolean) => {
        if (ok) posterDecoded = true;
        else posterPreloadPromise = null;
        resolve(ok);
      };

      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(() => finish(true)).catch(() => finish(true));
        } else {
          finish(true);
        }
      };
      img.onerror = () => finish(false);
      img.src = WISH_TREE_STUDIO_SRC;

      if (img.complete && img.naturalWidth > 0) {
        if (typeof img.decode === 'function') {
          img.decode().then(() => finish(true)).catch(() => finish(true));
        } else {
          finish(true);
        }
      }
    });
  }
  return posterPreloadPromise;
}

/**
 * Fetch and unpack the compressed 120-frame WebP turntable binary (~4.9 MB compressed,
 * zero decoded ImageBitmaps kept in RAM until WishTreeView is mounted).
 */
export async function fetchWishTreeBlobs(): Promise<Blob[]> {
  if (cachedTreeBlobs) return cachedTreeBlobs;
  if (!cachedTreeBlobsPromise) {
    cachedTreeBlobsPromise = (async () => {
      const res = await fetch(WISH_TREE_TURNTABLE_BIN);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      const view = new DataView(buf);
      const count = view.getUint32(0, true);
      let offset = 4 + count * 4;
      const blobs: Blob[] = [];
      for (let i = 0; i < count; i++) {
        const len = view.getUint32(4 + i * 4, true);
        blobs.push(new Blob([new Uint8Array(buf, offset, len)], { type: 'image/webp' }));
        offset += len;
      }
      cachedTreeBlobs = blobs;
      return blobs;
    })().catch(() => {
      cachedTreeBlobsPromise = null;
      return [];
    });
  }
  return cachedTreeBlobsPromise;
}

let idleWarmStarted = false;

/**
 * Quietly warm the Wish Tree route chunk, Frame 0 poster (61 KB), and turntable blobs
 * ONLY once the user has settled on the Inner Circle and the browser is idle.
 */
export function warmWishTreeDuringIdle(): void {
  if (idleWarmStarted) return;
  idleWarmStarted = true;

  // 1) Immediately warm the lightweight JS chunks + 61 KB Wish Tree poster + sculpted Timeline/Capsule sprites
  void preloadWishTreePoster();
  void import('../components/WishTreeView').catch(() => {});
  void import('../components/views/TimelineView').catch(() => {});
  void import('../components/views/TimeCapsulesView').catch(() => {});
  for (const src of [
    '/assets/timeline-vine-segment.webp?v=1',
    '/assets/timeline-vine-lit.webp?v=1',
    '/assets/timeline-coin-frame.webp?v=1',
    '/assets/time-capsule-relic.webp?v=8',
    '/assets/time-capsule-360-q0.webp?v=1',
    '/assets/time-capsule-360-q1.webp?v=1',
    '/assets/time-capsule-360-q2.webp?v=1',
    '/assets/time-capsule-360-q3.webp?v=1',
  ]) {
    const im = new Image();
    im.decoding = 'async';
    im.src = src;
  }

  // 2) Warm the compressed 120-frame Wish Tree turntable binary lazily unless user enabled Data Saver
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (!conn?.saveData) {
    window.setTimeout(() => {
      void fetchWishTreeBlobs();
    }, 1200);
  }
}

export function getPinnedWishTreePoster(): HTMLImageElement | null {
  return pinnedPosterImg;
}
