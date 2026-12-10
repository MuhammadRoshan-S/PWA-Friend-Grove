import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  Cake,
  Calendar,
  Camera,
  Check,
  Plus,
  Share2,
  Sparkles,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import type { ClusterGroup, DeviceIdentity, Friend } from '../types';
import { daysUntilAnnualDate } from '../lib/dates';
import {
  BUDDED_COIN_SLOTS,
  CENTER_MEDALLION,
  CENTER_MEDALLION_STUDIO_PNG,
  SETTLED_PLATE_1080P_SRC,
  assignFriendsToSlots,
  isBranchLit,
  type CoinPillPlacement,
} from '../data/groveGeometry';
import { BrandLogo } from './BrandLogo';
import { FriendGroveMessengerIcon } from './FriendGroveMessengerIcon';
import { PhotoCropModal } from './PhotoCropModal';
import { Button } from './ui/primitives';
import type { CoinOriginMetrics } from './CoinFlipStage3D';
import { CornerMedallions3DLayer } from './CornerMedallions3DLayer';
import {
  BranchGlowCanvas,
  type BranchGlowCanvasHandle,
  preloadGlowSprites,
} from './BranchGlowCanvas';
import { HOME_BRANCH_GLOW_CROPS, HOME_CENTER_GLOW_CROP } from '../data/glowCrops';
import { LANTERN_SPIN_SPRITE_SRC } from '../data/wishes';
import { createServerInviteCode, joinBackendSession } from '../lib/apiClient';
import { getDevicePerfProfile } from '../lib/perfTier';

// Lazy-load Three.js (CoinFlipStage3D) & GSAP Cluster Stage so initial Android/iOS startup has 0ms 3D/GLB lag!
const LazyCoinFlipStage3D = lazy(() =>
  import('./CoinFlipStage3D').then((m) => ({ default: m.CoinFlipStage3D }))
);
const LazyClusterMedallionStage3D = lazy(() =>
  import('./ClusterMedallionStage3D').then((m) => ({ default: m.ClusterMedallionStage3D }))
);

export interface SplashScreenProps {
  /** False when user swiped bottom lantern to another mode (suspends Home rAF & frees bitmap VRAM!) */
  isActive?: boolean;
  /** True only after user completes mandatory Name + Date of Birth registration */
  isRegistered: boolean;
  /** True while the top-level mandatory RegistrationGateModal is visible */
  registrationOpen?: boolean;
  identity: DeviceIdentity;
  friends: Friend[];
  clusters: ClusterGroup[];
  onSaveProfile: (profile: {
    displayName: string;
    dateOfBirth: string;
    avatarUrl?: string;
    passkeyCredentialId?: string;
    passkeyCreatedAt?: string;
    passkeyRpId?: string;
    prfKeyBase64?: string;
  }) => void;
  onSaveCluster: (cluster: ClusterGroup) => void;
  onSaveFriend: (friend: Friend) => void;
  onDeleteFriend: (id: string) => void;
  onOpenChat: (friendId: string) => void;
  onOpenGifting?: (friendId: string) => void;
  onOpenMessenger: () => void;
  unreadChatCount?: number;
  onSettledChange?: (settled: boolean) => void;
  onFullscreenOverlayChange?: (open: boolean) => void;
  onIntroChunksProgress?: (loaded: number, total: number) => void;
  onToast: (msg: string) => void;
}

const TOTAL_FRAMES = 360;
const CHUNK_SIZE = 30;
const CHUNK_COUNT = 12; // c00.bin .. c11.bin
const MAX_DECODED_BITMAPS = 28; // Strictly <= 103 MB RGBA RAM on iPhone Safari (zero WebKit eviction/crash!)
const POSTER_URL = '/assets/poster-frame0.jpg?v=orig360';
const SEQ_BASE = '/assets/seq';
const SEQ_VER = 'orig360';

const PILL_ANCHOR_CLASS: Record<CoinPillPlacement, string> = {
  top: 'bottom-[calc(100%+5px)] left-1/2 -translate-x-1/2',
  bottom: 'top-[calc(100%+5px)] left-1/2 -translate-x-1/2',
  bottomLeft: 'top-[calc(100%+5px)] left-0',
  bottomRight: 'top-[calc(100%+5px)] right-0',
};

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothWindow(
  p: number,
  enterStart: number,
  enterEnd: number,
  exitStart: number,
  exitEnd: number
): number {
  if (p <= enterStart || p >= exitEnd) return 0;
  if (p >= enterEnd && p <= exitStart) return 1;
  if (p < enterEnd) {
    const t = clamp01((p - enterStart) / Math.max(0.0001, enterEnd - enterStart));
    return t * t * (3 - 2 * t);
  }
  const t = clamp01((exitEnd - p) / Math.max(0.0001, exitEnd - exitStart));
  return t * t * (3 - 2 * t);
}

function smoothIn(p: number, start: number, end: number): number {
  const t = clamp01((p - start) / Math.max(0.0001, end - start));
  return t * t * (3 - 2 * t);
}

export const SplashScreen: React.FC<SplashScreenProps> = ({
  isActive = true,
  isRegistered,
  registrationOpen = false,
  identity,
  friends,
  clusters,
  onSaveProfile,
  onSaveCluster,
  onSaveFriend,
  onDeleteFriend,
  onOpenChat,
  onOpenGifting,
  onOpenMessenger,
  unreadChatCount = 0,
  onSettledChange,
  onFullscreenOverlayChange,
  onIntroChunksProgress,
  onToast,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCoverRef = useRef<HTMLDivElement | null>(null);
  const coinButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const glowCanvasRef = useRef<BranchGlowCanvasHandle | null>(null);
  const isActiveRef = useRef<boolean>(isActive);
  isActiveRef.current = isActive;
  const wakeScrollLoopRef = useRef<() => void>(() => {});
  const releaseBitmapsRef = useRef<() => void>(() => {});

  const [chunksLoaded, setChunksLoaded] = useState(0);
  useEffect(() => {
    onIntroChunksProgress?.(chunksLoaded, CHUNK_COUNT);
  }, [chunksLoaded, onIntroChunksProgress]);
  const [activeChapter, setActiveChapter] = useState<0 | 1 | 2 | 3>(0);
  const [atEndInteractive, setAtEndInteractive] = useState(false);
  const [isAutoScrolling, setIsAutoScrolling] = useState(false);

  // Active 3D Blender Brass Coin Flip & Zoom Editor state
  const [activeCoin, setActiveCoin] = useState<{
    slotIndex: number;
    friend: Friend | null;
    origin: CoinOriginMetrics;
  } | null>(null);
  // Active 3D Cluster Portal (real-time 3D flip-to-center + 12-branch sculpted brass tree bloom!)
  const [activeCluster, setActiveCluster] = useState<{
    clusterId: string;
    origin: CoinOriginMetrics;
    initialRotY: number;
  } | null>(null);
  // Quick inline naming modal when tapping "+ Name" on an unnamed corner 3D medallion
  const [namingCluster, setNamingCluster] = useState<ClusterGroup | null>(null);
  const [namingDraft, setNamingDraft] = useState('');
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null);

  // Phased Mobile-First Asset Preloading (ZERO competition with c00.bin on Frame 0!):
  // Phase A (once user reaches Scene 3 / past halfway): warm inner settled plate, tight-cropped WebP glows & 58KB corner medallion
  const innerAssetsWarmedRef = useRef(false);
  useEffect(() => {
    if (innerAssetsWarmedRef.current || activeChapter < 2) return;
    innerAssetsWarmedRef.current = true;
    const plateIm = new Image();
    plateIm.src = SETTLED_PLATE_1080P_SRC;
    const cornerIm = new Image();
    cornerIm.src = CENTER_MEDALLION_STUDIO_PNG;
    const lanternIm = new Image();
    lanternIm.src = LANTERN_SPIN_SPRITE_SRC;
    preloadGlowSprites([HOME_CENTER_GLOW_CROP, ...HOME_BRANCH_GLOW_CROPS]);
  }, [activeChapter]);

  // Phase B (ONLY after intro settles + idle): lazily warm singleton WebGL brass coin + PMREM shaders & cluster sprite!
  const heavyAssetsWarmedRef = useRef(false);
  useEffect(() => {
    if (!atEndInteractive || heavyAssetsWarmedRef.current) return;
    heavyAssetsWarmedRef.current = true;

    const warmDeferred = () => {
      import('../lib/coinWebGLPool')
        .then((m) => m.warmCoinWebGLStage())
        .catch(() => {});
      import('./ClusterMedallionStage3D')
        .then((m) => m.preloadClusterMedallionModel())
        .catch(() => {});
    };

    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (typeof ric === 'function') {
      const id = ric(warmDeferred, { timeout: 1400 });
      return () => {
        (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(warmDeferred, 650);
    return () => window.clearTimeout(timer);
  }, [atEndInteractive]);

  // Suspend Home intro bitmap RAM when user switches to Wish Tree / Timeline / Capsule / Settings; wake on return!
  useEffect(() => {
    if (!isActive) {
      releaseBitmapsRef.current();
    } else {
      wakeScrollLoopRef.current();
    }
  }, [isActive]);

  // Center Coin Profile & Registration Modal State
  const [centerModalOpen, setCenterModalOpen] = useState(false);
  const [profileName, setProfileName] = useState(
    identity.displayName === 'You' ? '' : identity.displayName
  );
  const [profileDob, setProfileDob] = useState(identity.dateOfBirth || '');
  const [profileAvatar, setProfileAvatar] = useState<string | undefined>(identity.avatarUrl);
  const [pendingProfileCropSrc, setPendingProfileCropSrc] = useState<string | null>(null);
  const [copiedCircleLink, setCopiedCircleLink] = useState(false);

  useEffect(() => {
    setProfileName(identity.displayName === 'You' ? '' : identity.displayName);
    setProfileDob(identity.dateOfBirth || '');
    setProfileAvatar(identity.avatarUrl);
  }, [identity.displayName, identity.dateOfBirth, identity.avatarUrl]);

  // Keep parent synced on whether user reached settled Inner Circle & whether any fullscreen sub-view is open
  useEffect(() => {
    onSettledChange?.(atEndInteractive);
  }, [atEndInteractive, onSettledChange]);

  const anyFullscreenChildOpen = Boolean(
    registrationOpen || activeCoin || activeCluster || centerModalOpen || namingCluster
  );
  useEffect(() => {
    onFullscreenOverlayChange?.(anyFullscreenChildOpen);
  }, [anyFullscreenChildOpen, onFullscreenOverlayChange]);

  // Direct DOM refs for 60-120fps overlays without React re-renders
  const ch1HeadRef = useRef<HTMLDivElement | null>(null);
  const ch1SubRef = useRef<HTMLDivElement | null>(null);
  const ch2HeadRef = useRef<HTMLDivElement | null>(null);
  const ch2FootRef = useRef<HTMLDivElement | null>(null);
  const ch2GlowBorderRef = useRef<HTMLDivElement | null>(null);
  const ch3LabelRef = useRef<HTMLDivElement | null>(null);
  const ch3ReticleRef = useRef<HTMLDivElement | null>(null);
  const interactiveLayerRef = useRef<HTMLDivElement | null>(null);
  const settledPlateRef = useRef<HTMLImageElement | null>(null);
  const scrollPromptRef = useRef<HTMLDivElement | null>(null);
  const autoScrollRafRef = useRef<number | null>(null);
  const autoScrollActiveRef = useRef(false);
  const introTapRef = useRef<{ x: number; y: number } | null>(null);

  // Shared mutable engine state (survives renders, zero GC)
  const targetProgressRef = useRef(0);
  const prioritizeChunkRef = useRef<(chunkIdx: number) => void>(() => {});

  // Deterministic slot assignment preserving explicit branch pins & 3-day birthday coin on Slot 4
  const orderedSlots = useMemo(() => assignFriendsToSlots(friends), [friends]);
  const litMask = useMemo(() => orderedSlots.map((f) => isBranchLit(f)), [orderedSlots]);
  const glowSettledRef = useRef(false);

  // Compute exact screen-space bounding metrics of any branch's brass coin and launch the 3D flip + zoom!
  const launchCoinFlip = (slotIdx: number) => {
    const stageEl = stageBoxRef.current;
    const overlayEl = overlayCoverRef.current;
    if (!stageEl) return;

    const stageRect = stageEl.getBoundingClientRect();
    const btnEl = coinButtonRefs.current[slotIdx];
    const slot = BUDDED_COIN_SLOTS[slotIdx];

    let origin: CoinOriginMetrics;
    if (btnEl) {
      const r = btnEl.getBoundingClientRect();
      origin = {
        cx: r.left - stageRect.left + r.width / 2,
        cy: r.top - stageRect.top + r.height / 2,
        diam: r.width,
      };
    } else if (overlayEl && slot) {
      const ov = overlayEl.getBoundingClientRect();
      origin = {
        cx: ov.left - stageRect.left + (slot.xPct / 100) * ov.width,
        cy: ov.top - stageRect.top + (slot.yPct / 100) * ov.height,
        diam: (slot.outerDiamPct / 100) * ov.width,
      };
    } else {
      origin = {
        cx: stageRect.width / 2,
        cy: stageRect.height / 2,
        diam: 54,
      };
    }

    setHoveredSlot(null);
    setActiveCoin({
      slotIndex: slotIdx,
      friend: orderedSlots[slotIdx] ?? null,
      origin,
    });
  };

  // Launch real-time 3D Cluster Medallion flip-to-center + 12-branch Blender tree blooming!
  const handleSelectCornerCluster = (
    clusterId: string,
    origin: CoinOriginMetrics,
    currentRotY: number
  ) => {
    setHoveredSlot(null);
    setNamingCluster(null);
    setActiveCluster({ clusterId, origin, initialRotY: currentRotY });
  };

  const handleOpenQuickRename = (cluster: ClusterGroup) => {
    setNamingCluster(cluster);
    setNamingDraft(cluster.name);
  };

  const handleSubmitQuickRename = (e: React.FormEvent) => {
    e.preventDefault();
    if (!namingCluster) return;
    const trimmed = namingDraft.trim();
    onSaveCluster({ ...namingCluster, name: trimmed });
    setNamingCluster(null);
    if (trimmed) onToast(`Named circle "${trimmed}"`);
  };

  // Launch 3D flip & invite directly on the first empty branch coin
  const handleQuickInvite = () => {
    const emptyIdx = orderedSlots.findIndex((f) => !f);
    if (emptyIdx === -1) {
      onToast('All 8 branches are lit — tap any coin to edit');
      return;
    }
    launchCoinFlip(emptyIdx);
  };

  // Trigger a fresh one-shot root-to-tip golden charge on a newly assigned/invited branch!
  const triggerBranchIgnition = (slotIdx: number) => {
    glowSettledRef.current = true;
    glowCanvasRef.current?.triggerBranchIgnition(slotIdx, false);
  };

  const isRegisteredRef = useRef<boolean>(isRegistered);
  isRegisteredRef.current = isRegistered;
  const registrationOpenRef = useRef<boolean>(registrationOpen);
  registrationOpenRef.current = registrationOpen;
  const syncContainRectRef = useRef<() => void>(() => {});
  const snapToSettledEndRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (interactiveLayerRef.current) {
      interactiveLayerRef.current.style.pointerEvents =
        atEndInteractive && isRegistered ? 'auto' : 'none';
    }
  }, [atEndInteractive, isRegistered]);

  // Keep interactive coin overlay 100% pixel-aligned with the object-contain 720x1280 canvas so ALL 8 coins stay unclipped on tall iPhones!
  useEffect(() => {
    const stage = stageBoxRef.current;
    const overlay = overlayCoverRef.current;
    if (!stage || !overlay) return;

    const syncContainRect = () => {
      const sw = stage.clientWidth;
      const sh = stage.clientHeight;
      if (sw < 160 || sh < 240) return;
      const scale = Math.min(sw / 720, sh / 1280);
      overlay.style.width = `${(720 * scale).toFixed(1)}px`;
      overlay.style.height = `${(1280 * scale).toFixed(1)}px`;
    };
    syncContainRectRef.current = syncContainRect;

    syncContainRect();
    const ro = new ResizeObserver(syncContainRect);
    ro.observe(stage);
    window.addEventListener('resize', syncContainRect);
    window.visualViewport?.addEventListener('resize', syncContainRect);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', syncContainRect);
      window.visualViewport?.removeEventListener('resize', syncContainRect);
    };
  }, []);

  // Recover full viewport & settled 3D circle cleanly right after mobile Registration / Passkey sheet / keyboard closes
  useEffect(() => {
    if (!isRegistered || registrationOpen) return;
    const recover = () => {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      syncContainRectRef.current();
      if (targetProgressRef.current >= 0.85 || atEndInteractive) {
        snapToSettledEndRef.current();
      }
    };
    recover();
    const t1 = window.setTimeout(recover, 140);
    const t2 = window.setTimeout(recover, 420);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        window.setTimeout(recover, 60);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [isRegistered, registrationOpen, atEndInteractive]);

  // APPLE.COM-STYLE PROGRESSIVE 12-CHUNK + SLIDING-WINDOW HARDWARE-JPEG CANVAS ENGINE
  // - 100% pure original 720x1280 photorealistic frames (ZERO minterpolate blur, ZERO fake 3D plastic!)
  // - Progressive 12 tiny chunks (~1 MB each): chunk 0 loads in ~0.2s so scrubbing starts immediately!
  // - Strict 28-frame sliding ImageBitmap ring buffer with bmp.close() -> <= 103 MB RAM on iPhone Safari (never stalls/evicts!)
  // - Hardware off-main-thread JPEG decoding (createImageBitmap) -> locked 60-120 FPS on iPhone & PC both forward and backward!
  useEffect(() => {
    const scroller = scrollerRef.current;
    const canvas = canvasRef.current;
    if (!scroller || !canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let cancelled = false;
    let rafId = 0;
    const abortCtrl = new AbortController();

    // Compressed JPEG Blobs for all 360 frames (~16.7 MB compressed in memory — tiny!)
    const blobs: Array<Blob | null> = new Array(TOTAL_FRAMES).fill(null);
    const chunkState: Array<'idle' | 'loading' | 'done' | 'failed'> = new Array(CHUNK_COUNT).fill('idle');
    const chunkFailures: number[] = new Array(CHUNK_COUNT).fill(0);

    // Adaptive sliding-window decoded ImageBitmap cache tuned per hardware tier (zero quality loss, zero Android GPU tile thrashing!)
    const perf = getDevicePerfProfile();
    const maxBitmaps = Math.min(MAX_DECODED_BITMAPS, perf.splashMaxBitmaps);
    const bitmaps = new Map<number, ImageBitmap>();
    const decoding = new Set<number>();
    let activeDecodes = 0;
    const MAX_CONCURRENT_DECODES = perf.maxConcurrentDecodes;

    let smoothP = targetProgressRef.current;
    let lastNow = performance.now();
    let lastDrawnFrame = -1;
    let lastDomP = -1;
    let scrollDir = 1; // +1 forward, -1 backward

    const wakeLoop = () => {
      if (cancelled || !isActiveRef.current || rafId !== 0) return;
      lastNow = performance.now();
      rafId = window.requestAnimationFrame(tick);
    };
    wakeScrollLoopRef.current = wakeLoop;

    const evictFarthest = (anchorFrame: number) => {
      while (bitmaps.size > maxBitmaps) {
        let worstIdx = -1;
        let worstDist = -1;
        for (const idx of bitmaps.keys()) {
          if (idx === lastDrawnFrame || idx === anchorFrame) continue;
          const d = Math.abs(idx - anchorFrame);
          if (d > worstDist) {
            worstDist = d;
            worstIdx = idx;
          }
        }
        if (worstIdx === -1) break;
        const old = bitmaps.get(worstIdx);
        bitmaps.delete(worstIdx);
        if (old && typeof old.close === 'function') {
          try {
            old.close();
          } catch {
            // ignore
          }
        }
      }
    };

    releaseBitmapsRef.current = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      for (const bmp of bitmaps.values()) {
        try {
          bmp.close();
        } catch {
          // ignore
        }
      }
      bitmaps.clear();
      lastDrawnFrame = -1;
    };

    const drawFrame = (frameIdx: number) => {
      const bmp = bitmaps.get(frameIdx);
      if (!bmp) return false;
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      lastDrawnFrame = frameIdx;
      return true;
    };

    const decodeOne = (frameIdx: number, anchorFrame: number) => {
      if (cancelled || !isActiveRef.current || bitmaps.has(frameIdx) || decoding.has(frameIdx)) return;
      const blob = blobs[frameIdx];
      if (!blob) return;

      decoding.add(frameIdx);
      activeDecodes++;

      createImageBitmap(blob)
        .then((bmp) => {
          decoding.delete(frameIdx);
          activeDecodes--;
          if (cancelled || !isActiveRef.current) {
            bmp.close?.();
            return;
          }
          bitmaps.set(frameIdx, bmp);
          evictFarthest(anchorFrame);
          // Wake demand-driven loop once the frame we need finishes decoding
          const liveTargetFrame = Math.min(
            TOTAL_FRAMES - 1,
            Math.max(0, Math.round(clamp01(smoothP) * (TOTAL_FRAMES - 1)))
          );
          if (frameIdx === liveTargetFrame || lastDrawnFrame === -1) {
            wakeLoop();
          }
        })
        .catch(() => {
          decoding.delete(frameIdx);
          activeDecodes--;
        });
    };

    // Keep sliding window [-6 .. +12] around current frame continuously decoded off-main-thread
    const pumpDecodeWindow = (centerFrame: number) => {
      if (!isActiveRef.current || activeDecodes >= MAX_CONCURRENT_DECODES) return;

      // 1. Highest priority: exact center frame first!
      if (!bitmaps.has(centerFrame) && !decoding.has(centerFrame) && blobs[centerFrame]) {
        decodeOne(centerFrame, centerFrame);
        if (activeDecodes >= MAX_CONCURRENT_DECODES) return;
      }

      // 2. Decode outward biased in the user's active scroll direction
      const aheadLimit = perf.tier === 'low' ? 6 : 10;
      const behindLimit = perf.tier === 'low' ? 4 : 6;
      for (let step = 1; step <= aheadLimit; step++) {
        if (activeDecodes >= MAX_CONCURRENT_DECODES) break;
        const ahead = centerFrame + step * scrollDir;
        if (ahead >= 0 && ahead < TOTAL_FRAMES && !bitmaps.has(ahead) && !decoding.has(ahead) && blobs[ahead]) {
          decodeOne(ahead, centerFrame);
          if (activeDecodes >= MAX_CONCURRENT_DECODES) break;
        }
        if (step <= behindLimit) {
          const behind = centerFrame - step * scrollDir;
          if (behind >= 0 && behind < TOTAL_FRAMES && !bitmaps.has(behind) && !decoding.has(behind) && blobs[behind]) {
            decodeOne(behind, centerFrame);
          }
        }
      }
    };

    // Progressive 12-chunk fetcher with on-demand priority queue
    const chunkQueue: number[] = Array.from({ length: CHUNK_COUNT }, (_, i) => i);
    let activeFetches = 0;
    const MAX_CONCURRENT_FETCHES = 2;

    const pumpChunkFetches = () => {
      if (cancelled) return;
      while (activeFetches < MAX_CONCURRENT_FETCHES && chunkQueue.length > 0) {
        const nextIdx = chunkQueue.shift()!;
        if (chunkState[nextIdx] !== 'idle') continue;
        chunkState[nextIdx] = 'loading';
        activeFetches++;

        const url = `${SEQ_BASE}/c${String(nextIdx).padStart(2, '0')}.bin?v=${SEQ_VER}`;
        fetch(url, { signal: abortCtrl.signal })
          .then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.arrayBuffer();
          })
          .then((buf) => {
            if (cancelled) return;
            const view = new DataView(buf);
            const count = view.getUint32(0, true);
            let offset = 4 + count * 4;
            const baseFrame = nextIdx * CHUNK_SIZE;
            for (let i = 0; i < count; i++) {
              const len = view.getUint32(4 + i * 4, true);
              const frameIdx = baseFrame + i;
              if (frameIdx < TOTAL_FRAMES) {
                // Zero-copy Uint8Array view avoids 360 separate ArrayBuffer.slice heap copies on mobile!
                blobs[frameIdx] = new Blob([new Uint8Array(buf, offset, len)], { type: 'image/jpeg' });
              }
              offset += len;
            }
            chunkState[nextIdx] = 'done';
            setChunksLoaded((prev) => prev + 1);
            // Immediately warm frame 0 when chunk 0 arrives, or wake loop if current frame was waiting on this chunk
            if (nextIdx === 0) {
              pumpDecodeWindow(0);
              wakeLoop();
            } else if (isActiveRef.current) {
              wakeLoop();
            }
          })
          .catch(() => {
            if (!cancelled) {
              chunkFailures[nextIdx] += 1;
              chunkState[nextIdx] = chunkFailures[nextIdx] >= 2 ? 'failed' : 'idle';
            }
          })
          .finally(() => {
            activeFetches--;
            pumpChunkFetches();
          });
      }
    };

    prioritizeChunkRef.current = (chunkIdx: number) => {
      if (chunkIdx < 0 || chunkIdx >= CHUNK_COUNT || chunkState[chunkIdx] !== 'idle') return;
      const pos = chunkQueue.indexOf(chunkIdx);
      if (pos > 0) {
        chunkQueue.splice(pos, 1);
        chunkQueue.unshift(chunkIdx);
      } else if (pos === -1) {
        chunkQueue.unshift(chunkIdx);
      }
      pumpChunkFetches();
    };

    // Start streaming immediately (chunk 0 + chunk 1 first)
    pumpChunkFetches();

    const updateDOMOverlays = (p: number) => {
      const nextChapter: 0 | 1 | 2 | 3 = p < 0.21 ? 0 : p < 0.48 ? 1 : p < 0.66 ? 2 : 3;
      setActiveChapter((prev) => (prev === nextChapter ? prev : nextChapter));

      const isEndNow = p >= 0.87;
      setAtEndInteractive((prev) => (prev === isEndNow ? prev : isEndNow));

      // Chapter 1 (0%..22%): "ISN'T JUST A CIRCLE."
      const w1 = smoothWindow(p, -0.05, 0.0, 0.14, 0.23);
      if (ch1HeadRef.current) {
        ch1HeadRef.current.style.opacity = w1.toFixed(3);
        ch1HeadRef.current.style.transform = `translate3d(0, ${((1 - w1) * -12).toFixed(1)}px, 0)`;
      }
      if (ch1SubRef.current) {
        ch1SubRef.current.style.opacity = w1.toFixed(3);
        ch1SubRef.current.style.transform = `translate3d(0, ${((1 - w1) * 10).toFixed(1)}px, 0)`;
      }

      // Chapter 2 (20%..49%): "Held by Real Bonds*" + Marble Hand Catch + Glowing Edge Frame
      const w2 = smoothWindow(p, 0.19, 0.26, 0.42, 0.49);
      if (ch2HeadRef.current) {
        ch2HeadRef.current.style.opacity = w2.toFixed(3);
        ch2HeadRef.current.style.transform = `translate3d(0, ${((1 - w2) * 12).toFixed(1)}px, 0)`;
      }
      if (ch2FootRef.current) {
        ch2FootRef.current.style.opacity = w2.toFixed(3);
        ch2FootRef.current.style.transform = `translate3d(0, ${((1 - w2) * 10).toFixed(1)}px, 0)`;
      }
      const w2Glow = smoothWindow(p, 0.27, 0.33, 0.41, 0.47);
      if (ch2GlowBorderRef.current) {
        ch2GlowBorderRef.current.style.opacity = w2Glow.toFixed(3);
      }

      // Chapter 3 (47%..67%): "SO INTIMATE," + Rotating Technical Reticle as Hand Releases & Coin Spins
      const w3 = smoothWindow(p, 0.47, 0.53, 0.62, 0.69);
      if (ch3LabelRef.current) {
        ch3LabelRef.current.style.opacity = w3.toFixed(3);
        ch3LabelRef.current.style.transform = `translate3d(0, ${((1 - w3) * 8).toFixed(1)}px, 0)`;
      }
      if (ch3ReticleRef.current) {
        ch3ReticleRef.current.style.opacity = (w3 * 0.72).toFixed(3);
        ch3ReticleRef.current.style.transform = `translate(-50%, -50%) scale(${(
          0.92 +
          w3 * 0.08
        ).toFixed(3)}) rotate(${(p * 120).toFixed(1)}deg)`;
      }

      // End of Scroll (85%..100%): Direct Interactive Hotspots right on the settled 3D Wreath & 8 Budded Brass Coins!
      const wEnd = smoothIn(p, 0.85, 0.96);
      if (interactiveLayerRef.current) {
        interactiveLayerRef.current.style.opacity = wEnd.toFixed(3);
        interactiveLayerRef.current.style.pointerEvents =
          p >= 0.87 && isRegisteredRef.current ? 'auto' : 'none';
      }
      // Crossfade seamlessly onto the native 1080x1920 settled studio plate once frame 359 locks in
      if (settledPlateRef.current) {
        const wPlate = smoothIn(p, 0.90, 0.965);
        settledPlateRef.current.style.opacity = wPlate.toFixed(3);
      }

      if (scrollPromptRef.current) {
        const spOpacity = 1 - smoothIn(p, 0.04, 0.14);
        scrollPromptRef.current.style.opacity = spOpacity.toFixed(3);
      }
    };

    const tick = (now: number) => {
      rafId = 0;
      if (cancelled || !isActiveRef.current) return;
      const dt = Math.min(0.05, Math.max(0.004, (now - lastNow) / 1000));
      lastNow = now;

      // Frame-rate-independent physical inertia (snappy short swipe, smooth weighted settle, zero front-page jumping!)
      const targetP = targetProgressRef.current;
      const diff = targetP - smoothP;
      let stillMoving = false;
      if (Math.abs(diff) > 0.00004) {
        scrollDir = diff >= 0 ? 1 : -1;
        const rate = autoScrollActiveRef.current ? 15.5 : 9.5;
        const damp = 1 - Math.exp(-rate * dt);
        smoothP += diff * damp;
        stillMoving = true;
      } else {
        smoothP = targetP;
      }

      const p = clamp01(smoothP);
      const desiredFrame = Math.min(TOTAL_FRAMES - 1, Math.max(0, Math.round(p * (TOTAL_FRAMES - 1))));

      // Prioritize downloading this chunk if user jumped ahead before background stream reached it
      const neededChunk = Math.floor(desiredFrame / CHUNK_SIZE);
      if (chunkState[neededChunk] === 'idle') {
        prioritizeChunkRef.current(neededChunk);
      }

      // Keep sliding hardware JPEG window hot around desiredFrame
      pumpDecodeWindow(desiredFrame);

      // Draw exact frame (or closest decoded neighbor within +-18 frames while chunk finishes decoding)
      if (desiredFrame !== lastDrawnFrame) {
        if (!drawFrame(desiredFrame)) {
          for (let offset = 1; offset <= 18; offset++) {
            const fA = desiredFrame - offset * scrollDir;
            if (fA >= 0 && fA < TOTAL_FRAMES && bitmaps.has(fA)) {
              if (fA !== lastDrawnFrame) drawFrame(fA);
              break;
            }
            const fB = desiredFrame + offset * scrollDir;
            if (fB >= 0 && fB < TOTAL_FRAMES && bitmaps.has(fB)) {
              if (fB !== lastDrawnFrame) drawFrame(fB);
              break;
            }
          }
        }
      }

      // Only mutate chapter/HUD overlay DOM nodes when scroll progress actually changed!
      if (Math.abs(p - lastDomP) > 0.0001 || lastDomP < 0) {
        lastDomP = p;
        updateDOMOverlays(p);
      }

      // Trigger single-canvas root-to-tip golden branch glow sweep once settled at circle end!
      if (!glowSettledRef.current && p >= 0.955) {
        glowSettledRef.current = true;
        glowCanvasRef.current?.triggerSettledSweep();
      } else if (glowSettledRef.current && p < 0.82) {
        glowSettledRef.current = false;
        glowCanvasRef.current?.resetAll();
      }

      // Demand-driven rAF: stay awake ONLY while scrolling or waiting for desiredFrame to blit!
      if (stillMoving || (desiredFrame !== lastDrawnFrame && Boolean(blobs[desiredFrame]))) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const snapToSettledEnd = () => {
      const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = maxScroll;
      targetProgressRef.current = 1;
      smoothP = 1;
      lastDomP = 1;
      updateDOMOverlays(1);
      syncContainRectRef.current();
      lastDrawnFrame = -1;
      wakeLoop();
    };
    snapToSettledEndRef.current = snapToSettledEnd;

    let lastClientH = scroller.clientHeight;
    let suppressResizeScrollUntil = 0;

    const onScroll = () => {
      // Ignore synthetic scroll clamping triggered while the mobile keyboard / OS date picker / Passkey sheet resizes the viewport!
      if (registrationOpenRef.current || performance.now() < suppressResizeScrollUntil) {
        if (targetProgressRef.current >= 0.85) {
          const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
          if (Math.abs(scroller.scrollTop - maxScroll) > 2) {
            scroller.scrollTop = maxScroll;
          }
          targetProgressRef.current = 1;
        }
        return;
      }
      const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
      targetProgressRef.current = clamp01(scroller.scrollTop / maxScroll);
      wakeLoop();
    };

    const scrollerResizeObserver = new ResizeObserver(() => {
      const nextH = scroller.clientHeight;
      if (nextH === lastClientH || nextH <= 0) return;
      lastClientH = nextH;
      suppressResizeScrollUntil = performance.now() + 260;
      const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
      // Preserve current scroll progress ratio (especially pinned at 1.0 settled circle) across any mobile viewport resize!
      const pinnedP = targetProgressRef.current >= 0.87 ? 1 : targetProgressRef.current;
      scroller.scrollTop = pinnedP * maxScroll;
      targetProgressRef.current = pinnedP;
      if (pinnedP >= 0.99) {
        smoothP = 1;
        lastDomP = 1;
        updateDOMOverlays(1);
      }
      syncContainRectRef.current();
      wakeLoop();
    });
    scrollerResizeObserver.observe(scroller);

    scroller.addEventListener('scroll', onScroll, { passive: true });
    wakeLoop();

    return () => {
      cancelled = true;
      abortCtrl.abort();
      scrollerResizeObserver.disconnect();
      scroller.removeEventListener('scroll', onScroll);
      window.cancelAnimationFrame(rafId);
      for (const bmp of bitmaps.values()) {
        try {
          bmp.close();
        } catch {
          // ignore
        }
      }
      bitmaps.clear();
    };
  }, []);

  const stopAutoScroll = () => {
    if (autoScrollRafRef.current !== null) {
      window.cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
    if (autoScrollActiveRef.current) {
      autoScrollActiveRef.current = false;
      setIsAutoScrolling(false);
    }
  };

  // Play the 360-frame intro animation smoothly on Press Anywhere:
  // brisk ~2.2x faster opening coin flip (p: 0 -> 0.27 in ~0.85s), normal smooth pace for the rest!
  const startIntroPlayback = () => {
    const scroller = scrollerRef.current;
    if (!scroller || autoScrollActiveRef.current) return;

    const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
    if (scroller.scrollTop >= maxScroll * 0.96) return;

    let lastStepNow = performance.now();
    autoScrollActiveRef.current = true;
    setIsAutoScrolling(true);

    const stepAuto = (now: number) => {
      if (!autoScrollActiveRef.current || !scrollerRef.current) return;
      const dt = Math.min(0.05, Math.max(0.004, (now - lastStepNow) / 1000));
      lastStepNow = now;

      const curP = clamp01(scrollerRef.current.scrollTop / maxScroll);
      // Faster opening coin-flip boost (0..0.28), then smoothly blends into original cinematic pace for rest of video!
      const flipBlend = 1 - smoothIn(curP, 0.16, 0.29);
      const flipBoost = 1 + 1.2 * flipBlend;
      const endDecel = curP > 0.84 ? Math.max(0.24, 1 - 0.76 * smoothIn(curP, 0.84, 1.0)) : 1;
      const nextP = Math.min(1, curP + 0.195 * flipBoost * endDecel * dt);

      scrollerRef.current.scrollTop = nextP * maxScroll;
      const lookAheadChunk = Math.min(
        CHUNK_COUNT - 1,
        Math.floor((nextP * (TOTAL_FRAMES - 1)) / CHUNK_SIZE) + 1
      );
      prioritizeChunkRef.current(lookAheadChunk);

      if (nextP >= 0.999) {
        stopAutoScroll();
        return;
      }
      autoScrollRafRef.current = window.requestAnimationFrame(stepAuto);
    };

    autoScrollRafRef.current = window.requestAnimationFrame(stepAuto);
  };

  // Yield auto-play immediately if user manually scrolls with mouse wheel or vertical touch swipe
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let touchStartY = 0;
    const onWheel = () => {
      if (autoScrollActiveRef.current) stopAutoScroll();
    };
    const onTouchStart = (e: TouchEvent) => {
      touchStartY = e.touches[0]?.clientY ?? 0;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!autoScrollActiveRef.current) return;
      const curY = e.touches[0]?.clientY ?? touchStartY;
      if (Math.abs(curY - touchStartY) > 14) {
        stopAutoScroll();
      }
    };
    scroller.addEventListener('wheel', onWheel, { passive: true });
    scroller.addEventListener('touchstart', onTouchStart, { passive: true });
    scroller.addEventListener('touchmove', onTouchMove, { passive: true });
    return () => {
      scroller.removeEventListener('wheel', onWheel);
      scroller.removeEventListener('touchstart', onTouchStart);
      scroller.removeEventListener('touchmove', onTouchMove);
      if (autoScrollRafRef.current !== null) {
        window.cancelAnimationFrame(autoScrollRafRef.current);
      }
    };
  }, []);

  const handleStageIntroPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (atEndInteractive || anyFullscreenChildOpen) return;
    if ((e.target as HTMLElement | null)?.closest('button, header')) return;
    introTapRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleStageIntroPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const down = introTapRef.current;
    introTapRef.current = null;
    if (!down || atEndInteractive || anyFullscreenChildOpen) return;
    if ((e.target as HTMLElement | null)?.closest('button, header')) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 12) {
      startIntroPlayback();
    }
  };

  const jumpToChapter = (idx: 0 | 1 | 2 | 3) => {
    stopAutoScroll();
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
    const targets = [0.0, 0.34, 0.56, 1.0];
    const t = targets[idx];
    // Pre-prioritize target chunk right away when jumping
    prioritizeChunkRef.current(Math.min(CHUNK_COUNT - 1, Math.floor((t * (TOTAL_FRAMES - 1)) / CHUNK_SIZE)));
    scroller.scrollTo({
      top: t * maxScroll,
      behavior: 'smooth',
    });
  };

  const handleProfilePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        (document.activeElement as HTMLElement | null)?.blur?.();
        setPendingProfileCropSrc(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveCenterProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveProfile({
      displayName: profileName.trim() || 'You',
      dateOfBirth: profileDob,
      avatarUrl: profileAvatar,
    });
    setCenterModalOpen(false);
  };

  const handleCopyCircleInvite = async () => {
    const hostName = (profileName.trim() || identity.displayName || 'Friend').trim();
    const firstEmptyIdx = orderedSlots.findIndex((f) => !f);
    try {
      await joinBackendSession(identity);
      const created = await createServerInviteCode({
        slotIndex: firstEmptyIdx >= 0 ? firstEmptyIdx : undefined,
      });
      const params = new URLSearchParams({
        join: created.code,
        from: hostName,
        circle: 'Inner Circle',
      });
      const inviteUrl = `${window.location.origin}/?${params.toString()}`;
      const inviteText = `${hostName} invites you to their Inner Circle on Friend Grove — tap this link to join: ${inviteUrl}`;
      try {
        await navigator.clipboard.writeText(inviteText);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = inviteText;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedCircleLink(true);
      onToast('Invite link copied — friend will be added when they tap it');
      window.setTimeout(() => setCopiedCircleLink(false), 2400);
    } catch {
      onToast('Could not create invite link — make sure server is running');
    }
  };

  return (
    <section
      aria-label="Friend Grove 3D Medallion & Interactive Circle"
      style={{ visibility: isActive ? 'visible' : 'hidden' }}
      className="absolute inset-0 z-10 bg-[#181C1C] text-[#F4F1EA] overflow-hidden select-none"
    >
      {/* Short-Swipe Native Scroll Driver Container (locked while registration modal is open) */}
      <div
        ref={scrollerRef}
        className={`w-full h-full overflow-x-hidden overscroll-y-contain no-scrollbar relative ${
          registrationOpen ? 'overflow-y-hidden' : 'overflow-y-auto'
        }`}
      >
        {/* Sticky 100% Viewport Studio Stage */}
        <div
          ref={stageBoxRef}
          onPointerDown={handleStageIntroPointerDown}
          onPointerUp={handleStageIntroPointerUp}
          className={`sticky top-0 left-0 w-full h-full overflow-hidden flex flex-col justify-between ${
            !atEndInteractive && !isAutoScrolling ? 'cursor-pointer' : ''
          }`}
        >
          {/* Pure 2D GPU-Composited Original Photorealistic 720x1280 Studio Canvas (100% Untouched Original Frames!) */}
          <div className="absolute inset-0 bg-[#161A1A]">
            <img
              src={POSTER_URL}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none z-0"
              draggable={false}
            />

            <canvas
              ref={canvasRef}
              width={720}
              height={1280}
              className="absolute inset-0 w-full h-full object-contain pointer-events-none z-[1]"
            />

            {/* Zero-cost static charcoal top/bottom edge fade replacing expensive per-frame CSS mask-image on <canvas>! */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[7%] z-[2]"
              style={{ background: 'linear-gradient(180deg, #161A1A 0%, rgba(22,26,26,0) 100%)' }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[7%] z-[2]"
              style={{ background: 'linear-gradient(0deg, #161A1A 0%, rgba(22,26,26,0) 100%)' }}
            />

            {/* END-OF-SCROLL LIVE INTERACTIVE CIRCLE OVERLAY (Locked 1:1 to exact object-contain 720x1280 rect!) */}
            <div
              ref={interactiveLayerRef}
              className="absolute inset-0 z-[15] opacity-0 pointer-events-none transition-opacity duration-150 overflow-hidden"
            >
              <div
                ref={overlayCoverRef}
                className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
              >
                {/* NATIVE 1080x1920 SETTLED STUDIO PLATE (0px shift from frame 359 — razor-sharp end-of-scroll clarity!) */}
                <img
                  ref={settledPlateRef}
                  src={SETTLED_PLATE_1080P_SRC}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none opacity-0"
                />
                {/* Zero-cost static charcoal top/bottom edge fade for settled plate */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-[7%]"
                  style={{ background: 'linear-gradient(180deg, #161A1A 0%, rgba(22,26,26,0) 100%)' }}
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[7%]"
                  style={{ background: 'linear-gradient(0deg, #161A1A 0%, rgba(22,26,26,0) 100%)' }}
                />

                {/* SINGLE-CANVAS HARDWARE ROOT-TO-TIP GOLDEN BRANCH & CENTER GLOW COMPOSITOR (replaces 18 full-screen DOM <img> + CSS mask-image layers!) */}
                <BranchGlowCanvas
                  ref={glowCanvasRef}
                  centerSpec={HOME_CENTER_GLOW_CROP}
                  branchSpecs={HOME_BRANCH_GLOW_CROPS}
                  centerXPct={CENTER_MEDALLION.xPct}
                  centerYPct={CENTER_MEDALLION.yPct}
                  centerMaxPct={27.5}
                  branchStartPct={29.0}
                  branchSpanPct={83.0}
                  alwaysLightCenter={false}
                  litMask={litMask}
                  settled={atEndInteractive}
                  hoveredSlot={hoveredSlot}
                  activeSlot={activeCoin?.slotIndex ?? null}
                  paused={!isActive}
                />

                {/* CENTER TREE-OF-LIFE BRASS COIN HOTSPOT (Exact Sub-Pixel Measured Center) */}
                <button
                  type="button"
                  onClick={() => setCenterModalOpen(true)}
                  aria-label="Edit your profile"
                  className="absolute -translate-x-1/2 -translate-y-1/2 aspect-square rounded-full cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B15E]"
                  style={{
                    left: `${CENTER_MEDALLION.xPct}%`,
                    top: `${CENTER_MEDALLION.yPct}%`,
                    width: `${CENTER_MEDALLION.outerDiamPct}%`,
                  }}
                >
                  <span className="block w-full h-full rounded-full ring-2 ring-[#D6B15E]/0 group-hover:ring-[#D6B15E]/80 group-hover:shadow-[0_0_32px_rgba(214,177,94,0.55)] transition-all duration-300" />

                  <span
                    className={`absolute -bottom-2.5 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full shadow-[0_4px_14px_rgba(0,0,0,0.85)] flex items-center gap-1 whitespace-nowrap transition-transform group-hover:scale-105 ${
                      isRegistered
                        ? 'bg-[#121615]/95 border border-[#D6B15E]/55 text-[#F4F1EA]'
                        : 'bg-gradient-to-r from-[#E6C574] via-[#F2D78B] to-[#C89B3C] text-[#141007] font-bold'
                    }`}
                  >
                    {profileAvatar ? (
                      <img
                        src={profileAvatar}
                        alt={identity.displayName}
                        className="w-3.5 h-3.5 rounded-full object-cover ring-1 ring-[#D6B15E]"
                      />
                    ) : (
                      <Sparkles className="w-2.5 h-2.5 shrink-0" />
                    )}
                    <span className="text-[10px] leading-tight tracking-tight max-w-[96px] truncate">
                      {isRegistered ? identity.displayName : 'Your Profile'}
                    </span>
                  </span>
                </button>

                {/* 8 BUDDED RADIAL-BRUSHED MINI BRASS COINS AT THE EXACT BRANCH TIPS */}
                {BUDDED_COIN_SLOTS.map((slot, idx) => {
                  const friend = orderedSlots[idx];
                  const lit = isBranchLit(friend);
                  const days = friend ? daysUntilAnnualDate(friend.birthday) : 999;
                  const isBirthdaySoon = days <= 3;
                  const isFlyingThisCoin = activeCoin?.slotIndex === idx;
                  const pillPosClass = PILL_ANCHOR_CLASS[slot.pillPlacement];

                  return (
                    <button
                      key={idx}
                      ref={(el) => {
                        coinButtonRefs.current[idx] = el;
                      }}
                      type="button"
                      onPointerEnter={() => setHoveredSlot(idx)}
                      onPointerLeave={() => setHoveredSlot((prev) => (prev === idx ? null : prev))}
                      onClick={(e) => {
                        e.stopPropagation();
                        launchCoinFlip(idx);
                      }}
                      aria-label={
                        friend
                          ? `Flip and edit ${friend.name}'s brass coin`
                          : `Flip brass coin ${idx + 1} to invite friend`
                      }
                      className={`absolute -translate-x-1/2 -translate-y-1/2 aspect-square rounded-full flex items-center justify-center cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B15E] transition-opacity duration-150 ${
                        isFlyingThisCoin ? 'opacity-0 pointer-events-none' : 'opacity-100'
                      }`}
                      style={{
                        left: `${slot.xPct}%`,
                        top: `${slot.yPct}%`,
                        width: `${slot.outerDiamPct}%`,
                      }}
                    >
                      {friend ? (
                        <>
                          {/* Recessed Portrait Dish sized to exact measured inner brass bevel ratio */}
                          <div
                            className={`relative rounded-full overflow-hidden transition-transform duration-200 group-hover:scale-[1.05] ${
                              isBirthdaySoon
                                ? 'ring-[1.5px] ring-[#F0B446]'
                                : 'ring-1 ring-[#D9B664]/75'
                            }`}
                            style={{
                              width: `${slot.innerRatioPct}%`,
                              height: `${slot.innerRatioPct}%`,
                            }}
                          >
                            <img
                              src={friend.photo}
                              alt={friend.name}
                              className="w-full h-full object-cover"
                              draggable={false}
                            />
                            <div
                              className="absolute inset-0 rounded-full pointer-events-none"
                              style={{
                                boxShadow:
                                  'inset 0 2px 5px rgba(0,0,0,0.6), inset 0 -1px 3px rgba(255,228,158,0.38)',
                                background:
                                  'linear-gradient(135deg, rgba(255,244,214,0.22) 0%, rgba(255,255,255,0) 48%, rgba(0,0,0,0.22) 100%)',
                              }}
                            />
                          </div>

                          {/* Birthday Countdown Pill */}
                          {isBirthdaySoon && (
                            <span className="absolute -top-1.5 -right-1.5 px-1.5 py-0.5 leading-none rounded-full bg-gradient-to-r from-[#F59E0B] to-[#D97706] text-[#140F05] font-bold text-[8.5px] shadow-md flex items-center gap-0.5 z-10">
                              <Cake className="w-2.5 h-2.5 shrink-0" />
                              <span>{days === 0 ? 'Today' : `${days}d`}</span>
                            </span>
                          )}

                          {/* Smart Radial Non-Clipping Friend Name Pill */}
                          <span
                            className={`absolute ${pillPosClass} px-2 py-0.5 leading-tight rounded-full text-[10px] font-medium whitespace-nowrap max-w-[78px] truncate shadow-[0_3px_10px_rgba(0,0,0,0.8)] flex items-center gap-1 transition-all ${
                              isBirthdaySoon
                                ? 'bg-[#2A1C0D]/95 text-[#FFE096] border border-[#F59E0B]/60'
                                : lit
                                  ? 'bg-[#141918]/92 text-[#FAF4E3] border border-[#E5BF63]/55 group-hover:border-[#FFE08A]'
                                  : 'bg-[#121615]/90 text-[#F4F1EA]/90 border border-white/15'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                friend.joined
                                  ? 'bg-[#FFD56B] shadow-[0_0_6px_#FFBE3B]'
                                  : 'bg-[#F59E0B] shadow-[0_0_6px_#F59E0B]'
                              }`}
                            />
                            <span className="truncate">{friend.name}</span>
                          </span>
                        </>
                      ) : (
                        <>
                          {/* Empty Budded Brass Coin — dead-centered engraved + inside the radial-brushed dish */}
                          <div
                            className="rounded-full flex items-center justify-center ring-1 ring-inset ring-[#2A200D]/28 group-hover:ring-[#FFF3C4]/85 group-hover:bg-[#D6B15E]/20 transition-all duration-200"
                            style={{
                              width: `${slot.innerRatioPct}%`,
                              height: `${slot.innerRatioPct}%`,
                            }}
                          >
                            <Plus className="w-3.5 h-3.5 text-[#221A0B]/80 group-hover:text-[#FFF5D6] group-hover:scale-115 transition-all drop-shadow-[0_1px_0_rgba(255,235,180,0.6)]" />
                          </div>

                          {/* Cleanly Aligned, Properly Padded Invite Pill */}
                          <span
                            className={`absolute ${pillPosClass} px-2 py-0.5 leading-tight rounded-full bg-[#131717]/92 border border-[#D6B15E]/40 group-hover:border-[#F5CF70] group-hover:bg-[#1D221D]/95 text-[9.5px] font-medium text-[#E4C272] whitespace-nowrap shadow-[0_3px_10px_rgba(0,0,0,0.75)] transition-colors`}
                          >
                            Invite
                          </span>
                        </>
                      )}
                    </button>
                  );
                })}

                {/* 4 LIVE ROTATING 3D BLENDER CORNER CLUSTER MEDALLIONS (locked until user registers!) */}
                <CornerMedallions3DLayer
                  visible={atEndInteractive && isRegistered}
                  hiddenClusterId={activeCluster?.clusterId ?? null}
                  clusters={clusters}
                  friends={friends}
                  stageBoxRef={stageBoxRef}
                  onSelectCluster={handleSelectCornerCluster}
                  onQuickRename={handleOpenQuickRename}
                />
              </div>
            </div>
          </div>

          {/* Subtle Top/Bottom Edge Contrast Gradient (keeps center 100% pure studio clarity) */}
          <div
            className="absolute inset-0 pointer-events-none z-[4]"
            style={{
              background:
                'linear-gradient(180deg, rgba(16,19,19,0.46) 0%, rgba(16,19,19,0.0) 18%, rgba(16,19,19,0.0) 78%, rgba(16,19,19,0.62) 100%)',
            }}
          />

          {/* Oryzo Chapter 2 Signature Glowing Edge Border Frame */}
          <div
            ref={ch2GlowBorderRef}
            className="absolute inset-0 pointer-events-none z-[6] opacity-0 transition-opacity duration-150"
            style={{
              boxShadow:
                'inset 0 0 28px rgba(214, 177, 94, 0.42), inset 0 0 65px rgba(82, 176, 122, 0.22)',
              border: '1.5px solid rgba(232, 198, 118, 0.48)',
            }}
          />

          {/* Oryzo Technical Registration Crosshairs (+) — zero border line over outer medallions */}
          <div className="absolute inset-x-4 top-13 bottom-16 pointer-events-none z-[6]">
            <span className="absolute -top-1.5 -left-1 text-[10px] font-mono text-white/25 leading-none">+</span>
            <span className="absolute -top-1.5 -right-1 text-[10px] font-mono text-white/25 leading-none">+</span>
            <span className="absolute -bottom-1.5 -left-1 text-[10px] font-mono text-white/25 leading-none">+</span>
            <span className="absolute -bottom-1.5 -right-1 text-[10px] font-mono text-white/25 leading-none">+</span>
          </div>

          {/* Chapter 3 Technical Circular Reticle around spinning coin */}
          <div
            ref={ch3ReticleRef}
            className="absolute left-1/2 top-[49%] z-[6] w-[260px] h-[260px] rounded-full border border-dashed border-[#D6B15E]/35 pointer-events-none opacity-0"
          />

          {/* Top Bar — Elevated Studio Header (personalized Welcome when registered; 3D Messenger icon ONLY after registration) */}
          <header className="relative z-20 flex items-center justify-between gap-2 px-4 pt-[max(0.45rem,calc(env(safe-area-inset-top,0px)+0.25rem))] pb-0.5 min-h-[44px]">
            <button
              type="button"
              onClick={() => isRegistered && jumpToChapter(0)}
              className={`flex flex-col items-start min-w-0 shrink-0 ${
                isRegistered ? 'cursor-pointer' : 'cursor-default'
              }`}
              title={isRegistered ? 'Scroll to top' : 'Friend Grove'}
            >
              <span className="flex items-center gap-1.5">
                <span
                  className={`font-bold text-[#F4F1EA] whitespace-nowrap transition-all duration-300 ${
                    atEndInteractive
                      ? 'text-[13.5px] tracking-[0.18em]'
                      : 'text-[17px] tracking-[0.22em]'
                  }`}
                >
                  FRIEND GROVE
                </span>
                {chunksLoaded < CHUNK_COUNT && (
                  <span className="text-[9px] font-mono text-[#D6B15E]/75">
                    {Math.round((chunksLoaded / CHUNK_COUNT) * 100)}%
                  </span>
                )}
              </span>
              {atEndInteractive && isRegistered && (
                <span className="text-[10.5px] font-medium text-[#E5C472]/95 leading-tight tracking-[-0.01em] truncate max-w-[200px]">
                  Welcome, {identity.displayName}
                </span>
              )}
            </button>

            <div className="flex items-center shrink-0">
              {atEndInteractive && isRegistered && (
                <FriendGroveMessengerIcon
                  unreadCount={unreadChatCount}
                  size="sm"
                  onClick={onOpenMessenger}
                  className="fg-chrome-reveal"
                />
              )}
            </div>
          </header>

          {/* Middle Stage Copy Layers (Chapters 1, 2, 3) */}
          <div className="relative z-10 flex-1 flex flex-col justify-between px-7 py-4 pointer-events-none">
            <div className="relative min-h-[110px]">
              {/* Chapter 1 Headline — Personalized Welcome Back for Registered Users */}
              <div ref={ch1HeadRef} className="absolute inset-x-0 top-1">
                {isRegistered ? (
                  <>
                    <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#D6B15E] mb-1.5">
                      WELCOME BACK · FRIEND GROVE
                    </p>
                    <h1 className="text-[30px] leading-[1.04] font-bold tracking-[-0.032em] text-[#F4F1EA]">
                      Welcome,
                      <br />
                      <span className="text-[#D6B15E]">{identity.displayName}.</span>
                    </h1>
                  </>
                ) : (
                  <>
                    <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#D6B15E] mb-1.5">
                      01 / THE SANCTUARY MEDALLION
                    </p>
                    <h1 className="text-[28px] leading-[1.04] font-semibold tracking-[-0.03em] text-[#F4F1EA]">
                      ISN&apos;T JUST
                      <br />
                      <span className="text-[#D6B15E]">A CIRCLE.</span>
                    </h1>
                  </>
                )}
              </div>

              {/* Chapter 2 Headline */}
              <div ref={ch2HeadRef} className="absolute inset-x-0 top-0 opacity-0">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-[40px] leading-[0.96] font-bold tracking-[-0.04em] text-[#F4F1EA]">
                    Held by
                    <br />
                    Real Bonds<span className="text-[#D6B15E]">*</span>
                  </h2>
                  <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#D6B15E]/80">
                    GROVE-01
                  </span>
                </div>
              </div>

              {/* Chapter 3 Micro Label */}
              <div ref={ch3LabelRef} className="absolute inset-x-0 top-3 opacity-0">
                <span className="text-[11px] font-mono uppercase tracking-[0.22em] text-[#F4F1EA]/80">
                  03 / SO INTIMATE, IT GROWS WITH YOU
                </span>
              </div>
            </div>

            <div className="relative min-h-[90px] flex flex-col justify-end">
              {/* Chapter 1 Bottom Subtitle */}
              <div ref={ch1SubRef} className="text-center px-2 pb-5">
                <p className="text-[12px] leading-relaxed text-[#F4F1EA]/75">
                  {isRegistered
                    ? `Your private sanctuary is ready, ${identity.displayName}. Press anywhere to enter your circle.`
                    : 'Friend Grove isn\u2019t a public feed. Press anywhere to register and enter your close circle.'}
                </p>
              </div>

              {/* Chapter 2 Bottom-Left Mono Footnote */}
              <div ref={ch2FootRef} className="absolute left-0 bottom-5 max-w-[250px] opacity-0">
                <p className="text-[10px] font-mono uppercase leading-[1.45] tracking-[0.08em] text-[#F4F1EA] bg-[#101414]/65 backdrop-blur-sm border border-white/10 rounded-xl px-2.5 py-2 shadow-lg">
                  *NO PASSWORDS OR PUBLIC FEEDS.
                  <br />
                  CRADLED LOCALLY ON YOUR DEVICE &amp; ENCRYPTED WITH YOUR OWN KEY.
                </p>
              </div>
            </div>
          </div>

          {/* Bottom Zone ("PRESS ANYWHERE" during intro; clears cleanly for 3D Lantern Hub when settled) */}
          <div className="relative z-20 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pointer-events-none">
            <div className="relative flex items-center justify-center px-1 min-h-[30px]">
              <div
                ref={scrollPromptRef}
                className="flex items-center justify-center"
              >
                <span
                  className={`px-3.5 py-1 rounded-full bg-black/45 border border-[#D6B15E]/35 text-[10px] font-mono uppercase tracking-[0.22em] text-[#FFE29A]/90 shadow-[0_4px_16px_rgba(0,0,0,0.65)] transition-opacity duration-300 ${
                    isAutoScrolling ? 'opacity-0' : 'opacity-100 animate-pulse'
                  }`}
                >
                  PRESS ANYWHERE
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Short, Effortless 250% Scroll Runway (~2-3 swipes, 360 real frames = buttery 60+ FPS!) */}
        <div className="w-full h-[250%] pointer-events-none" />
      </div>

      {/* CENTER MEDALLION PROFILE EDITOR & INVITE MODAL (registered users only) */}
      {isRegistered && centerModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Register your center profile and invite friends"
          className="absolute inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end justify-center"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCenterModalOpen(false);
          }}
        >
          <form
            onSubmit={handleSaveCenterProfile}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              paddingBottom:
                'calc(max(1.5rem, env(safe-area-inset-bottom, 0px) + 1rem) + var(--fg-kb-inset, 0px))',
            }}
            className="w-full select-text bg-[#181D1D] border-t border-[#D6B15E]/35 rounded-t-[28px] px-5 pt-3.5 space-y-4 max-h-[90%] overflow-y-auto no-scrollbar shadow-[0_-20px_60px_rgba(0,0,0,0.9)]"
          >
            <div className="w-9 h-1 rounded-full bg-white/20 mx-auto" />

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <label className="relative cursor-pointer group shrink-0">
                  <div className="w-15 h-15 rounded-full p-0.5 bg-gradient-to-b from-[#E5C678] to-[#9E782F] fg-3d-orb overflow-hidden">
                    <div className="w-full h-full rounded-full overflow-hidden bg-[#141818] flex items-center justify-center">
                      {profileAvatar ? (
                        <img
                          src={profileAvatar}
                          alt={profileName || 'Your portrait'}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <BrandLogo className="w-full h-full" animate={false} />
                      )}
                    </div>
                  </div>
                  <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[#D6B15E] text-[#141007] flex items-center justify-center shadow">
                    <Camera className="w-3.5 h-3.5" />
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleProfilePhotoUpload}
                  />
                </label>

                <div>
                  <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#D6B15E]">
                    CENTER OF THE GROVE
                  </span>
                  <h3 className="fg-serif text-xl font-semibold text-[#F4F1EA]">
                    {profileName.trim() || 'Register Your Profile'}
                  </h3>
                  <p className="text-[11px] text-[#A0ABA6]">
                    Stored locally on your device · Zero sign-in required
                  </p>
                </div>
              </div>

              <Button
                variant="ghost"
                size="icon"
                onClick={() => setCenterModalOpen(false)}
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[11px] font-semibold text-[#D6B15E] flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5" />
                  <span>Your Name</span>
                </label>
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder="e.g. Roshan"
                  required
                  className="w-full min-h-[44px] mt-1 px-3.5 py-2.5 rounded-2xl bg-[#222828] border border-white/15 text-sm text-[#F4F1EA] placeholder:text-[#707C77] focus:outline-none focus:border-[#D6B15E]"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[#D6B15E] flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Your Date of Birth</span>
                </label>
                <input
                  type="date"
                  value={profileDob}
                  onChange={(e) => setProfileDob(e.target.value)}
                  className="w-full min-h-[44px] mt-1 px-3.5 py-2.5 rounded-2xl bg-[#222828] border border-white/15 text-xs text-[#F4F1EA] focus:outline-none focus:border-[#D6B15E]"
                />
              </div>
            </div>

            {/* Quick Invite Friends Section right inside the Center Modal */}
            <div className="p-3 rounded-2xl bg-[#222828]/80 border border-white/10 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#F4F1EA]">
                  Invite Friends to Your 8 Brass Coins ({orderedSlots.filter(Boolean).length}/8 Filled)
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleCopyCircleInvite}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#D6B15E]/15 hover:bg-[#D6B15E]/25 border border-[#D6B15E]/35 text-[#E8C97A] text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  {copiedCircleLink ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Share2 className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedCircleLink ? 'Link Copied!' : 'Copy Invite Link'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCenterModalOpen(false);
                    handleQuickInvite();
                  }}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/15 text-[#F4F1EA] text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5 text-[#D6B15E]" />
                  <span>Add Friend Slot</span>
                </button>
              </div>
            </div>

            <Button type="submit" variant="primary" size="lg" className="w-full">
              Save Center Profile
            </Button>
          </form>
        </div>
      )}

      {pendingProfileCropSrc && (
        <PhotoCropModal
          imageSrc={pendingProfileCropSrc}
          title="Crop Your Profile Photo"
          subtitle="Friends in your circle will automatically see this photo"
          onCancel={() => setPendingProfileCropSrc(null)}
          onApply={(cropped) => {
            setProfileAvatar(cropped);
            setPendingProfileCropSrc(null);
          }}
        />
      )}

      {/* BLENDER 3D BRASS COIN FLIP & ZOOM-TO-CAMERA EDITOR (lazy-loaded so startup stays instant!) */}
      {activeCoin && (
        <Suspense fallback={null}>
          <LazyCoinFlipStage3D
            slotIndex={activeCoin.slotIndex}
            friend={activeCoin.friend}
            origin={activeCoin.origin}
            hostDisplayName={identity.displayName}
            identity={identity}
            onCloseComplete={() => setActiveCoin(null)}
            onSave={(savedFriend, ignite) => {
              const targetSlot = activeCoin.slotIndex;
              setActiveCoin(null);
              onSaveFriend(savedFriend);
              if (ignite) triggerBranchIgnition(targetSlot);
            }}
            onDelete={(id) => {
              setActiveCoin(null);
              onDeleteFriend(id);
            }}
            onOpenChat={(id) => {
              setActiveCoin(null);
              onOpenChat(id);
            }}
            onOpenGifting={
              onOpenGifting
                ? (id) => {
                    setActiveCoin(null);
                    onOpenGifting(id);
                  }
                : undefined
            }
          />
        </Suspense>
      )}

      {/* QUICK NAME MODAL FOR AN UNNAMED CORNER 3D CIRCLE — upper-floating card ALWAYS stays cleanly above Android & iOS keyboards! */}
      {namingCluster && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Name this 3D group circle"
          className="absolute inset-0 z-50 bg-black/72 backdrop-blur-sm flex items-start justify-center px-4 pt-[max(4.5rem,calc(env(safe-area-inset-top,0px)+3.25rem))] pb-6 overflow-y-auto no-scrollbar"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              (document.activeElement as HTMLElement | null)?.blur?.();
              setNamingCluster(null);
            }
          }}
        >
          <form
            onSubmit={handleSubmitQuickRename}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="w-full max-w-[380px] select-text bg-[#181D1D] border border-[#D6B15E]/38 rounded-[28px] px-5 pt-4 pb-5 space-y-4 shadow-[0_24px_64px_rgba(0,0,0,0.92)]"
          >
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#D6B15E]">
                  EXTERNAL CIRCLE · UP TO 16 FRIENDS
                </span>
                <h3 className="fg-serif text-xl font-bold text-[#F4F1EA]">
                  Name This Circle
                </h3>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => {
                  (document.activeElement as HTMLElement | null)?.blur?.();
                  setNamingCluster(null);
                }}
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
            <div>
              <input
                type="text"
                enterKeyHint="done"
                value={namingDraft}
                onChange={(e) => setNamingDraft(e.target.value)}
                placeholder="Type any circle name..."
                maxLength={22}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-2xl bg-[#222828] border border-white/15 text-base text-[#F4F1EA] placeholder:text-[#707C77] focus:outline-none focus:border-[#D6B15E] select-text"
              />
            </div>
            <Button type="submit" variant="primary" size="lg" className="w-full">
              Save Circle Name
            </Button>
          </form>
        </div>
      )}

      {/* REAL RAYTRACED 3D-DEPTH CLUSTER MEDALLION FLIP + BURST-FREE BLOOM (lazy-loaded!) */}
      {activeCluster && (() => {
        const clusterObj = clusters.find((c) => c.id === activeCluster.clusterId);
        if (!clusterObj) return null;
        return (
          <Suspense fallback={null}>
            <LazyClusterMedallionStage3D
              cluster={clusterObj}
              origin={activeCluster.origin}
              initialRotY={activeCluster.initialRotY}
              identity={identity}
              friends={friends}
              onSaveCluster={onSaveCluster}
              onSaveFriend={onSaveFriend}
              onDeleteFriend={onDeleteFriend}
              onOpenChat={(id) => {
                setActiveCluster(null);
                onOpenChat(id);
              }}
              onOpenGifting={
                onOpenGifting
                  ? (id) => {
                      setActiveCluster(null);
                      onOpenGifting(id);
                    }
                  : undefined
              }
              onToast={onToast}
              onExitComplete={() => setActiveCluster(null)}
            />
          </Suspense>
        );
      })()}
    </section>
  );
};
