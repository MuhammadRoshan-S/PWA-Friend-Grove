import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Cake, CalendarHeart, Film, Play, Plus, Sparkles } from 'lucide-react';
import type { DeviceIdentity, Friend, VoiceWish } from '../types';
import { daysUntilAnnualDate } from '../lib/dates';
import {
  WISH_TREE_BACK_SLOTS,
  WISH_TREE_FRONT_SLOTS,
  WISH_TREE_SLOTS_PER_SIDE,
  WISH_TREE_STUDIO_SRC,
  WISH_TREE_TURNTABLE_FRAMES,
} from '../data/wishes';
import {
  WISH_TREE_MEDALLION_TRACK,
  WISH_TREE_TRACK_SLOTS,
  WISH_TREE_TRACK_STRIDE,
} from '../data/wishTreeTrack';
import { getDevicePerfProfile } from '../lib/perfTier';
import {
  fetchWishTreeBlobs,
  getCachedWishTreeBlobs,
  isWishTreePosterDecoded,
  markWishTreePosterDecoded,
  preloadWishTreePoster,
} from '../lib/wishTreePreload';
import type { CoinOriginMetrics } from './CoinFlipStage3D';
import { SanctuaryLoader } from './SanctuaryLoader';

const LazyWishCoinFlipModal = lazy(() => import('./WishCoinFlipModal'));

/** Base CSS diameter (px) of the GPU-composited portrait dish box scaled via scale3d() for 0-reflow 120fps tracking */
const DISH_BASE_PX = 100;
/** Inner dish-to-outer forged rim ratio baked into WISH_TREE_MEDALLION_TRACK (used to recover exact 3D coin launch diameter) */
const TRACKED_INNER_TO_OUTER_RATIO = 0.745;

export interface WishTreeViewProps {
  identity: DeviceIdentity;
  friends: Friend[];
  wishes: VoiceWish[];
  onSaveWish: (wish: VoiceWish) => void;
  onDeleteWish: (id: string) => void;
  onModalStateChange?: (open: boolean) => void;
  onToast: (msg: string) => void;
}

interface TreePerson {
  id: string;
  friendId: string;
  name: string;
  photo: string;
  occasion?: 'birthday' | 'anniversary';
  daysAway?: number;
  wish?: VoiceWish;
  subLabel: string;
}

interface ActiveWishCoinFlip {
  slotIndex: number;
  mode: 'player' | 'recorder';
  origin: CoinOriginMetrics;
  wish?: VoiceWish | null;
  preselectFriendId?: string;
}

type TreeFilterMode = 'all' | 'upcoming' | 'wishes';

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function modInt(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/**
 * Photorealistic 120-Frame 360° Spinnable 7-Medallion Golden Wish Tree (PRD §3.3).
 * - Uses the 4K-sourced 120-frame phase-locked golden Wish Tree sculpture with 7 forged brushed-brass medallions.
 * - Sliding 26-bitmap hardware ImageBitmap ring buffer (strictly <= 95 MB RAM on iOS/Android, 0ms lag!).
 * - Pixel-exact 120-frame per-medallion perspective tracking (`wishTreeTrack.ts`) locked 1:1 to the exact
 *   frame drawn on `<canvas>` so friend portraits stay strictly inside the beveled brass rims at ALL angles!
 * - Tapping any medallion launches the Inner Circle's tactile Three.js + GSAP 3D brass coin flip right off that branch tip!
 */
export const WishTreeView: React.FC<WishTreeViewProps> = ({
  identity,
  friends,
  wishes,
  onSaveWish,
  onDeleteWish,
  onModalStateChange,
  onToast,
}) => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const overlayRectRef = useRef<HTMLDivElement | null>(null);
  const overlaySizeRef = useRef<{ w: number; h: number }>({ w: 390, h: 693 });
  const treeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const medallionDomRefs = useRef<Array<HTMLDivElement | null>>([]);
  const labelDomRefs = useRef<Array<HTMLDivElement | null>>([]);

  // Sliding hardware ImageBitmap ring buffer (adaptive per device RAM so low/mid Android never thrashes GPU tiles!)
  const blobsRef = useRef<Blob[] | null>(getCachedWishTreeBlobs());
  const posterImgRef = useRef<HTMLImageElement | null>(null);
  const bitmapsRef = useRef<Map<number, ImageBitmap>>(new Map());
  const decodingRef = useRef<Set<number>>(new Set());
  const activeDecodesRef = useRef<number>(0);
  const lastDrawnFrameRef = useRef<number>(-1);
  const scrollDirRef = useRef<1 | -1>(1);
  const momentumRafRef = useRef<number>(0);
  const wakeMomentumRef = useRef<() => void>(() => {});

  const [posterReady, setPosterReady] = useState<boolean>(() => isWishTreePosterDecoded());
  const [canvasReady, setCanvasReady] = useState(false);
  const treeVisualReady = posterReady || canvasReady;
  const [filterMode, setFilterMode] = useState<TreeFilterMode>('all');
  const [focusedPersonId, setFocusedPersonId] = useState<string | null>(null);
  const [hasSpunOnce, setHasSpunOnce] = useState(false);
  const [activeFlip, setActiveFlip] = useState<ActiveWishCoinFlip | null>(null);

  // Active half-turn side index (0 = Front 0°, 1 = Back 180°, 2 = Next Front 360°...) -> only updates React when crossing 90°/270°!
  const [activeSideIndex, setActiveSideIndex] = useState<number>(0);
  const activeSideRef = useRef<number>(0);

  // Continuous 360° angle state (pure refs = ZERO React re-renders during drag/spin!)
  const angleRef = useRef<number>(0);
  const velocityRef = useRef<number>(0);
  const spinTargetRef = useRef<{ active: boolean; targetDeg: number }>({
    active: false,
    targetDeg: 0,
  });

  const treeDragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    lastX: number;
    lastTime: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    lastX: 0,
    lastTime: 0,
    moved: false,
  });

  useEffect(() => {
    onModalStateChange?.(Boolean(activeFlip));
  }, [activeFlip, onModalStateChange]);

  // Quietly prefetch the lazy 3D coin-flip chunk & singleton WebGL brass coin + PMREM shaders after tree settles!
  useEffect(() => {
    const timer = window.setTimeout(() => {
      import('./WishCoinFlipModal').catch(() => {});
      import('../lib/coinWebGLPool')
        .then((mod) => mod.warmCoinWebGLStage())
        .catch(() => {});
    }, 1100);
    return () => window.clearTimeout(timer);
  }, []);

  // Deduplicated friend entries: upcoming birthdays & friendversaries (15 days) + received wishes
  const unifiedPeople = useMemo<TreePerson[]>(() => {
    const byKey = new Map<string, TreePerson>();

    for (const f of friends) {
      if (!f.name?.trim()) continue;
      const bDays = daysUntilAnnualDate(f.birthday);
      const aDays = daysUntilAnnualDate(f.anniversary);
      if (bDays <= 15) {
        byKey.set(f.id, {
          id: `person_${f.id}`,
          friendId: f.id,
          name: f.name,
          photo: f.photo,
          occasion: 'birthday',
          daysAway: bDays,
          subLabel: bDays === 0 ? 'Today!' : `${bDays}d`,
        });
      } else if (aDays <= 15) {
        byKey.set(f.id, {
          id: `person_${f.id}`,
          friendId: f.id,
          name: f.name,
          photo: f.photo,
          occasion: 'anniversary',
          daysAway: aDays,
          subLabel: aDays === 0 ? 'Anniv!' : `${aDays}d`,
        });
      }
    }

    for (const w of wishes) {
      const existing =
        byKey.get(w.senderId) ||
        Array.from(byKey.values()).find(
          (p) => p.name.toLowerCase() === w.senderName.toLowerCase()
        );
      if (existing) {
        if (!existing.wish) existing.wish = w;
      } else {
        byKey.set(w.senderId || w.id, {
          id: `wish_${w.id}`,
          friendId: w.senderId,
          name: w.senderName,
          photo: w.senderPhoto,
          wish: w,
          subLabel: w.hasVideoReel ? 'Reel' : formatSec(w.durationSec),
        });
      }
    }

    return Array.from(byKey.values()).sort((a, b) => {
      const da = a.daysAway ?? 999;
      const db = b.daysAway ?? 999;
      return da - db;
    });
  }, [friends, wishes]);

  const upcomingCount = useMemo(
    () => unifiedPeople.filter((p) => p.occasion !== undefined).length,
    [unifiedPeople]
  );

  const filteredPeople = useMemo(() => {
    if (filterMode === 'upcoming') {
      return unifiedPeople.filter((p) => p.occasion !== undefined);
    }
    if (filterMode === 'wishes') {
      return unifiedPeople.filter((p) => Boolean(p.wish));
    }
    return unifiedPeople;
  }, [filterMode, unifiedPeople]);

  // Paginate friends cleanly across 7 forged medallions per side (Side 1: 0..6, Side 2: 7..13, Side 3: 14..20...)
  const totalPages = Math.max(
    1,
    Math.ceil(filteredPeople.length / WISH_TREE_SLOTS_PER_SIDE)
  );
  const currentPageIdx = modInt(activeSideIndex, totalPages);
  const isBackFace = modInt(activeSideIndex, 2) === 1;
  const activeBranchSlots = isBackFace ? WISH_TREE_BACK_SLOTS : WISH_TREE_FRONT_SLOTS;

  const sidePeople = useMemo<Array<TreePerson | null>>(() => {
    const start = currentPageIdx * WISH_TREE_SLOTS_PER_SIDE;
    return Array.from({ length: WISH_TREE_SLOTS_PER_SIDE }, (_, i) => {
      return filteredPeople[start + i] ?? null;
    });
  }, [filteredPeople, currentPageIdx]);

  // Paint exact pixel-tracked recessed portrait ellipses & upright labels for a given discrete canvas frame index!
  const applyTrackedFrameToDOM = useCallback((drawnFrameIdx: number) => {
    const total = WISH_TREE_TURNTABLE_FRAMES;
    const k = modInt(drawnFrameIdx, total);
    const { w, h } = overlaySizeRef.current;

    // Labels & rim badges appear cleanly when upright near 0° / 180° and dissolve swiftly as the tree turns!
    const distFace = Math.min(k, total - k, Math.abs(k - 60));
    const labelOpacity = distFace <= 2 ? 1 : distFace >= 6 ? 0 : (6 - distFace) / 4;

    for (let i = 0; i < WISH_TREE_TRACK_SLOTS; i++) {
      const base = (k * WISH_TREE_TRACK_SLOTS + i) * WISH_TREE_TRACK_STRIDE;
      const cxPct = WISH_TREE_MEDALLION_TRACK[base] / 100;
      const cyPct = WISH_TREE_MEDALLION_TRACK[base + 1] / 100;
      const dishWPct = WISH_TREE_MEDALLION_TRACK[base + 2] / 100;
      const dishHPct = WISH_TREE_MEDALLION_TRACK[base + 3] / 100;
      const alpha = WISH_TREE_MEDALLION_TRACK[base + 4] / 1000;

      const cxPx = (cxPct / 100) * w;
      const cyPx = (cyPct / 100) * h;
      const dishWPx = (dishWPct / 100) * w;
      const dishHPx = (dishHPct / 100) * h;

      const dishEl = medallionDomRefs.current[i];
      if (dishEl) {
        if (alpha <= 0.01 || dishWPx < 2 || dishHPx < 2) {
          dishEl.style.opacity = '0';
          dishEl.style.pointerEvents = 'none';
        } else {
          const sx = dishWPx / DISH_BASE_PX;
          const sy = dishHPx / DISH_BASE_PX;
          dishEl.style.transform = `translate3d(${cxPx.toFixed(2)}px, ${cyPx.toFixed(
            2
          )}px, 0) translate(-50%, -50%) scale3d(${sx.toFixed(4)}, ${sy.toFixed(4)}, 1)`;
          dishEl.style.opacity = alpha.toFixed(3);
          dishEl.style.pointerEvents = alpha > 0.35 ? 'auto' : 'none';
        }
      }

      const labelEl = labelDomRefs.current[i];
      if (labelEl) {
        const effLabelAlpha = labelOpacity * alpha;
        if (effLabelAlpha <= 0.01) {
          labelEl.style.opacity = '0';
        } else {
          // Anchor un-squashed badge & name pill directly to the outer brass rim below the coin!
          const outerH = dishHPx / TRACKED_INNER_TO_OUTER_RATIO;
          const outerW = dishWPx / TRACKED_INNER_TO_OUTER_RATIO;
          labelEl.style.width = `${outerW.toFixed(1)}px`;
          labelEl.style.height = `${outerH.toFixed(1)}px`;
          labelEl.style.transform = `translate3d(${cxPx.toFixed(2)}px, ${cyPx.toFixed(
            2
          )}px, 0) translate(-50%, -50%)`;
          labelEl.style.opacity = effLabelAlpha.toFixed(3);
        }
      }
    }
  }, []);

  // Measure exact screen-space outer brass coin origin for 1:1 3D coin flip launch!
  const measureSlotOrigin = useCallback((slotIdx: number): CoinOriginMetrics => {
    const rootRect = sectionRef.current?.getBoundingClientRect();
    const dishEl = medallionDomRefs.current[slotIdx];
    if (rootRect && dishEl) {
      const r = dishEl.getBoundingClientRect();
      // Recover true outer forged brass rim diameter from the tracked inner recessed dish height
      const outerDiam = Math.max(36, r.height / TRACKED_INNER_TO_OUTER_RATIO);
      return {
        cx: r.left - rootRect.left + r.width / 2,
        cy: r.top - rootRect.top + r.height / 2,
        diam: outerDiam,
      };
    }
    const rw = rootRect?.width ?? 390;
    const rh = rootRect?.height ?? 800;
    return { cx: rw * 0.5, cy: rh * 0.28, diam: rw * 0.116 };
  }, []);

  const launchCoinFlip = useCallback(
    (
      slotIdx: number,
      mode: 'player' | 'recorder',
      options?: { wish?: VoiceWish | null; preselectFriendId?: string }
    ) => {
      const origin = measureSlotOrigin(slotIdx);
      setActiveFlip({
        slotIndex: slotIdx,
        mode,
        origin,
        wish: options?.wish ?? null,
        preselectFriendId: options?.preselectFriendId,
      });
    },
    [measureSlotOrigin]
  );

  // Priority-queued sliding ImageBitmap decoder (strict MAX_CONCURRENT_DECODES=2 on mobile -> instant current-frame response!)
  const pumpDecodeWindow = useCallback(
    (centerIdx: number) => {
      const blobs = blobsRef.current;
      if (!blobs || blobs.length === 0) return;
      const perf = getDevicePerfProfile();
      const total = blobs.length;
      const bitmaps = bitmapsRef.current;
      const decoding = decodingRef.current;
      const maxBitmaps = perf.wishTreeMaxBitmaps;
      const maxConcurrent = perf.maxConcurrentDecodes;

      const evictFarthest = () => {
        while (bitmaps.size > maxBitmaps) {
          let worstIdx = -1;
          let worstDist = -1;
          for (const k of bitmaps.keys()) {
            // Always keep 0° front, 180° back, and current drawn frame pinned!
            if (k === 0 || k === 60 || k === centerIdx || k === lastDrawnFrameRef.current) continue;
            const rawD = Math.abs(k - centerIdx);
            const dist = Math.min(rawD, total - rawD);
            if (dist > worstDist) {
              worstDist = dist;
              worstIdx = k;
            }
          }
          if (worstIdx === -1) break;
          const old = bitmaps.get(worstIdx);
          bitmaps.delete(worstIdx);
          old?.close?.();
        }
      };

      const queueDecode = (idx: number): boolean => {
        if (activeDecodesRef.current >= maxConcurrent) return false;
        const k = modInt(idx, total);
        if (bitmaps.has(k) || decoding.has(k) || !blobs[k]) return true;
        decoding.add(k);
        activeDecodesRef.current++;
        createImageBitmap(blobs[k])
          .then((bmp) => {
            decoding.delete(k);
            activeDecodesRef.current = Math.max(0, activeDecodesRef.current - 1);
            bitmaps.set(k, bmp);
            evictFarthest();
            // If this decoded frame matches the user's current target angle (or initial paint), blit & re-lock dishes!
            const liveTarget = modInt(
              Math.round((angleRef.current / 360) * total),
              total
            );
            if (k === liveTarget || lastDrawnFrameRef.current === -1) {
              const canvas = treeCanvasRef.current;
              const ctx = canvas?.getContext('2d', { alpha: false });
              if (canvas && ctx) {
                ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
                lastDrawnFrameRef.current = k;
                setCanvasReady(true);
                applyTrackedFrameToDOM(k);
              }
            }
            // Pump next frame in the active window once a decode slot opens
            pumpDecodeWindow(liveTarget);
          })
          .catch(() => {
            decoding.delete(k);
            activeDecodesRef.current = Math.max(0, activeDecodesRef.current - 1);
          });
        return activeDecodesRef.current < maxConcurrent;
      };

      // 1. Always decode exact frame under finger FIRST!
      if (!queueDecode(centerIdx)) return;

      // 2. Speculatively warm nearby frames in drag direction within tight mobile window
      const dir = scrollDirRef.current;
      const aheadRange = perf.tier === 'low' ? 6 : 10;
      const behindRange = perf.tier === 'low' ? 3 : 5;
      for (let step = 1; step <= aheadRange; step++) {
        if (!queueDecode(centerIdx + step * dir)) return;
        if (step <= behindRange && !queueDecode(centerIdx - step * dir)) return;
      }
    },
    [applyTrackedFrameToDOM]
  );

  // DIRECT-DOM 120FPS ENGINE: draws exact 120-frame video angle AND locks all 7 portraits to the exact drawn frame!
  const syncSpinToDOM = useCallback(
    (deg: number, forceCanvas = false) => {
      const total = WISH_TREE_TURNTABLE_FRAMES;
      const rawIdx = Math.round((deg / 360) * total);
      const frameIdx = modInt(rawIdx, total);

      // 1) Keep sliding decode window warm & blit exact frame onto <canvas>
      pumpDecodeWindow(frameIdx);
      const canvas = treeCanvasRef.current;
      const bitmaps = bitmapsRef.current;
      let drawnIdx = lastDrawnFrameRef.current >= 0 ? lastDrawnFrameRef.current : 0;

      if (canvas && (forceCanvas || frameIdx !== lastDrawnFrameRef.current)) {
        let bmp = bitmaps.get(frameIdx);
        let bmpIdx = frameIdx;
        // Nearest decoded fallback if user whips across 180° in 1 frame
        if (!bmp && bitmaps.size > 0) {
          let bestDist = 999;
          for (const [k, candidate] of bitmaps.entries()) {
            const rd = Math.abs(k - frameIdx);
            const d = Math.min(rd, total - rd);
            if (d < bestDist) {
              bestDist = d;
              bmp = candidate;
              bmpIdx = k;
            }
          }
        }
        if (bmp) {
          const ctx = canvas.getContext('2d', { alpha: false });
          if (ctx) {
            ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
            lastDrawnFrameRef.current = bmpIdx;
            drawnIdx = bmpIdx;
          }
        }
      }

      // 2) Detect crossing 90° / 270° edge-on to swap active side cleanly (while portraits are invisible at alpha=0!)
      const nextSide = Math.round(deg / 180);
      if (nextSide !== activeSideRef.current) {
        activeSideRef.current = nextSide;
        setActiveSideIndex(nextSide);
      }

      // 3) Lock all 7 portrait ellipses strictly to the EXACT integer frame `drawnIdx` currently visible on `<canvas>`!
      applyTrackedFrameToDOM(drawnIdx);
    },
    [pumpDecodeWindow, applyTrackedFrameToDOM]
  );

  // Sync exact 9:16 contain box matching 720x1280 video frames before first paint
  useLayoutEffect(() => {
    const stage = stageBoxRef.current;
    const overlay = overlayRectRef.current;
    if (!stage || !overlay) return;

    const syncRect = () => {
      const sw = stage.clientWidth;
      const sh = stage.clientHeight;
      if (sw <= 0 || sh <= 0) return;
      const scale = Math.min(sw / 720, sh / 1280);
      const ow = 720 * scale;
      const oh = 1280 * scale;
      overlay.style.width = `${ow.toFixed(1)}px`;
      overlay.style.height = `${oh.toFixed(1)}px`;
      overlaySizeRef.current = { w: ow, h: oh };
      syncSpinToDOM(angleRef.current, false);
    };

    syncRect();
    const ro = new ResizeObserver(syncRect);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [syncSpinToDOM]);

  // Re-sync medallion transforms when active side flips between Front (0°) and Back (180°)
  useEffect(() => {
    syncSpinToDOM(angleRef.current, false);
  }, [activeSideIndex, syncSpinToDOM]);

  // Ensure Frame 0 studio poster is decoded into GPU pixels before revealing portraits (prevents floating heads before tree loads!)
  useEffect(() => {
    if (posterReady) return;
    let alive = true;
    const markReady = () => {
      if (!alive) return;
      markWishTreePosterDecoded();
      setPosterReady(true);
    };

    const img = posterImgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      if (typeof img.decode === 'function') {
        img.decode().then(markReady).catch(markReady);
      } else {
        markReady();
      }
      return () => {
        alive = false;
      };
    }

    // Parallel preload/decode guarantee + 3s safety ceiling so slow networks never stall
    preloadWishTreePoster().then((ok) => {
      if (ok) markReady();
    });
    const fallbackTimer = window.setTimeout(markReady, 3000);
    return () => {
      alive = false;
      window.clearTimeout(fallbackTimer);
    };
  }, [posterReady]);

  // Lazily stream 120-frame binary on mount + cleanup ImageBitmaps on unmount
  useEffect(() => {
    let alive = true;
    const bitmapsMap = bitmapsRef.current;
    fetchWishTreeBlobs().then((blobs) => {
      if (!alive || blobs.length === 0) return;
      blobsRef.current = blobs;
      pumpDecodeWindow(0);
      // Warm 180° back face early so flipping to Side 2 is instant
      if (blobs[60]) {
        createImageBitmap(blobs[60])
          .then((bmp) => {
            if (alive) bitmapsMap.set(60, bmp);
            else bmp.close?.();
          })
          .catch(() => {});
      }
    });
    return () => {
      alive = false;
      for (const bmp of bitmapsMap.values()) {
        bmp.close?.();
      }
      bitmapsMap.clear();
      decodingRef.current.clear();
      lastDrawnFrameRef.current = -1;
    };
  }, [pumpDecodeWindow]);

  // Strictly demand-driven 60-120fps Weighted Momentum + Clean Snap-to-Face Loop (0% idle CPU!)
  useEffect(() => {
    const tick = () => {
      momentumRafRef.current = 0;
      let keepRunning = false;

      if (spinTargetRef.current.active && !treeDragRef.current.active) {
        const diff = spinTargetRef.current.targetDeg - angleRef.current;
        if (Math.abs(diff) < 0.25) {
          angleRef.current = spinTargetRef.current.targetDeg;
          spinTargetRef.current.active = false;
        } else {
          angleRef.current += diff * 0.14;
          keepRunning = true;
        }
        syncSpinToDOM(angleRef.current, false);
      } else if (!treeDragRef.current.active && Math.abs(velocityRef.current) > 0.08) {
        angleRef.current += velocityRef.current;
        velocityRef.current *= 0.91;
        if (Math.abs(velocityRef.current) <= 0.45) {
          velocityRef.current = 0;
          const snapSide = Math.round(angleRef.current / 180);
          spinTargetRef.current = { active: true, targetDeg: snapSide * 180 };
        }
        syncSpinToDOM(angleRef.current, false);
        keepRunning = true;
      }

      if (keepRunning) {
        momentumRafRef.current = window.requestAnimationFrame(tick);
      }
    };

    wakeMomentumRef.current = () => {
      if (momentumRafRef.current === 0) {
        momentumRafRef.current = window.requestAnimationFrame(tick);
      }
    };

    return () => {
      if (momentumRafRef.current !== 0) {
        window.cancelAnimationFrame(momentumRafRef.current);
        momentumRafRef.current = 0;
      }
    };
  }, [syncSpinToDOM]);

  // Spin cleanly to the exact side holding a chosen friend from the scrollable top strip!
  const spinTreeToFriend = (person: TreePerson, personIndex: number) => {
    setHasSpunOnce(true);
    setFocusedPersonId(person.id);
    const desiredPage = Math.floor(personIndex / WISH_TREE_SLOTS_PER_SIDE);
    const curSide = activeSideRef.current;
    const curPage = modInt(curSide, totalPages);
    let sideStep = desiredPage - curPage;
    if (sideStep === 0 && totalPages === 1) {
      spinTargetRef.current = { active: true, targetDeg: curSide * 180 };
      wakeMomentumRef.current();
      return;
    }
    if (Math.abs(sideStep) > totalPages / 2) {
      sideStep = sideStep > 0 ? sideStep - totalPages : sideStep + totalPages;
    }
    velocityRef.current = 0;
    scrollDirRef.current = sideStep >= 0 ? 1 : -1;
    spinTargetRef.current = {
      active: true,
      targetDeg: (curSide + sideStep) * 180,
    };
    wakeMomentumRef.current();
  };

  // Finger-direct 360° spin handlers (ZERO setState calls during pointermove!)
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    spinTargetRef.current.active = false;
    velocityRef.current = 0;
    treeDragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      lastX: e.clientX,
      lastTime: performance.now(),
      moved: false,
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = treeDragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    const dxTotal = e.clientX - d.startX;
    if (!d.moved && Math.abs(dxTotal) > 6) {
      d.moved = true;
      if (!hasSpunOnce) setHasSpunOnce(true);
      if (focusedPersonId !== null) setFocusedPersonId(null);
      try {
        (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    if (!d.moved) return;

    const now = performance.now();
    const dt = Math.max(8, now - d.lastTime);
    const stepX = e.clientX - d.lastX;
    const deltaDeg = stepX * 0.55;

    scrollDirRef.current = deltaDeg >= 0 ? 1 : -1;
    angleRef.current += deltaDeg;
    velocityRef.current = (deltaDeg / dt) * 16;
    d.lastX = e.clientX;
    d.lastTime = now;

    syncSpinToDOM(angleRef.current, false);
  };

  const handleStagePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = treeDragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    d.active = false;
    try {
      (e.currentTarget as HTMLDivElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (!d.moved) return;

    const dxTotal = e.clientX - d.startX;
    const v = Math.max(-14, Math.min(14, velocityRef.current));
    if (Math.abs(v) > 3.2 || Math.abs(dxTotal) > 65) {
      const startSide = Math.round((angleRef.current - dxTotal * 0.55) / 180);
      const dir = dxTotal >= 0 ? 1 : -1;
      velocityRef.current = 0;
      spinTargetRef.current = {
        active: true,
        targetDeg: (startSide + dir) * 180,
      };
    } else {
      velocityRef.current = 0;
      spinTargetRef.current = {
        active: true,
        targetDeg: Math.round(angleRef.current / 180) * 180,
      };
    }
    wakeMomentumRef.current();
  };

  // Launch 3D coin flip from "+ SEND WISH" button (lifts straight off the first open branch coin!)
  const handleSendWishHeaderClick = () => {
    const firstEmptyIdx = sidePeople.findIndex((p) => p === null);
    const targetSlot = firstEmptyIdx >= 0 ? firstEmptyIdx : 0;
    const firstUpcoming = unifiedPeople.find((p) => p.occasion !== undefined);
    launchCoinFlip(targetSlot, 'recorder', {
      preselectFriendId: firstUpcoming?.friendId,
    });
  };

  return (
    <section
      ref={sectionRef}
      aria-label="Photorealistic 360-Degree 7-Medallion 3D Wish Tree"
      className="relative w-full h-full overflow-hidden bg-[#131717] flex flex-col select-none"
    >
      {/* FULL-BLEED 9:16 PHOTOREALISTIC 120-FRAME ROTATING 7-MEDALLION GOLDEN WISH TREE STAGE */}
      <div
        ref={stageBoxRef}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerEnd}
        onPointerCancel={handleStagePointerEnd}
        style={{ touchAction: 'pan-y' }}
        className="absolute inset-0 flex items-center justify-center overflow-hidden cursor-grab active:cursor-grabbing"
      >
        {/* Compact golden orbital loader shown only until the Wish Tree poster/canvas pixels are ready */}
        {!treeVisualReady && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <SanctuaryLoader label="Loading Wish Tree" />
          </div>
        )}

        <div
          ref={overlayRectRef}
          className={`relative shrink-0 transition-opacity duration-200 ease-out ${
            treeVisualReady ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* 120-Frame Hardware-Decoded Photorealistic 360° Turntable Canvas */}
          <canvas
            ref={treeCanvasRef}
            width={720}
            height={1280}
            className={`absolute inset-0 w-full h-full object-contain pointer-events-none select-none z-0 ${
              canvasReady ? 'opacity-100' : 'opacity-0'
            }`}
          />

          {/* Instant Frame 0 Poster (pre-decoded -> reveals atomically WITH portraits, then hands off seamlessly to <canvas>) */}
          <img
            ref={posterImgRef}
            src={WISH_TREE_STUDIO_SRC}
            alt="Sculpted antique brushed-gold Wish Tree with 7 forged brass medallions on an emerald and brass pedestal"
            draggable={false}
            loading="eager"
            decoding="sync"
            onLoad={(e) => {
              const el = e.currentTarget;
              const done = () => {
                markWishTreePosterDecoded();
                setPosterReady(true);
              };
              if (typeof el.decode === 'function') {
                el.decode().then(done).catch(done);
              } else {
                done();
              }
            }}
            onError={() => setPosterReady(true)}
            className={`absolute inset-0 w-full h-full object-contain pointer-events-none select-none z-[1] transition-opacity duration-150 ${
              canvasReady ? 'opacity-0' : 'opacity-100'
            }`}
          />

          {/* LAYER 1: 7 PIXEL-LOCKED RECESSED PORTRAIT DISHES (strictly inside the beveled forged brass rim at EVERY angle!) */}
          <div className="absolute inset-0 z-[2] pointer-events-none">
            {activeBranchSlots.map((slot, idx) => {
              const person = sidePeople[idx];
              const isFocused = Boolean(person && focusedPersonId === person.id);
              const isTodayBday = Boolean(person && person.daysAway === 0);
              const isFlyingThisCoin = activeFlip?.slotIndex === idx;

              return (
                <div
                  key={`dish_${slot.slotIndex}`}
                  ref={(el) => {
                    medallionDomRefs.current[idx] = el;
                  }}
                  style={{
                    left: 0,
                    top: 0,
                    width: `${DISH_BASE_PX}px`,
                    height: `${DISH_BASE_PX}px`,
                    willChange: 'transform, opacity',
                  }}
                  className="absolute rounded-full overflow-hidden"
                >
                  {person ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (treeDragRef.current.moved) return;
                        if (person.wish && person.occasion === undefined) {
                          launchCoinFlip(idx, 'player', { wish: person.wish });
                        } else {
                          launchCoinFlip(idx, 'recorder', {
                            preselectFriendId: person.friendId,
                          });
                        }
                      }}
                      aria-label={
                        person.occasion
                          ? `Flip coin to send voice wish to ${person.name} (${person.subLabel})`
                          : `Flip coin to play voice wish from ${person.name}`
                      }
                      className={`relative w-full h-full rounded-full overflow-hidden cursor-pointer focus-visible:outline-none ${
                        isFlyingThisCoin ? 'opacity-0 pointer-events-none' : 'opacity-100'
                      }`}
                    >
                      <img
                        src={person.photo}
                        alt={person.name}
                        draggable={false}
                        className="w-full h-full object-cover"
                      />
                      {/* Authentic recessed inner-bevel shadow & studio sheen strictly clipped inside the dish! */}
                      <div
                        className="absolute inset-0 rounded-full pointer-events-none"
                        style={{
                          boxShadow:
                            isTodayBday || isFocused
                              ? 'inset 0 0 0 3px rgba(255,224,138,0.92), inset 0 5px 10px rgba(0,0,0,0.68)'
                              : 'inset 0 0 0 2px rgba(43,31,9,0.85), inset 0 5px 10px rgba(0,0,0,0.68), inset 0 -2px 6px rgba(255,228,158,0.42)',
                          background:
                            'linear-gradient(135deg, rgba(255,244,214,0.22) 0%, rgba(255,255,255,0) 48%, rgba(0,0,0,0.24) 100%)',
                        }}
                      />
                    </button>
                  ) : (
                    /* Empty forged "+" coin clickable target (transparent so video's real forged "+" coin shows cleanly) */
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (treeDragRef.current.moved) return;
                        launchCoinFlip(idx, 'recorder');
                      }}
                      aria-label={`Flip coin to place a wish on ${slot.label} brass medallion`}
                      className={`relative w-full h-full rounded-full transition-colors duration-200 hover:bg-[#FFE08A]/12 cursor-pointer focus-visible:outline-none ${
                        isFlyingThisCoin ? 'opacity-0 pointer-events-none' : 'opacity-100'
                      }`}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* LAYER 2: UN-SQUASHED BADGES & NAME PILLS (dissolve smoothly out during rotation so nothing sticks out!) */}
          <div className="absolute inset-0 z-[3] pointer-events-none">
            {activeBranchSlots.map((slot, idx) => {
              const person = sidePeople[idx];
              const isFocused = Boolean(person && focusedPersonId === person.id);
              const isTodayBday = Boolean(person && person.daysAway === 0);
              const isFlyingThisCoin = activeFlip?.slotIndex === idx;

              return (
                <div
                  key={`lbl_${slot.slotIndex}`}
                  ref={(el) => {
                    labelDomRefs.current[idx] = el;
                  }}
                  style={{
                    left: 0,
                    top: 0,
                    willChange: 'transform, opacity',
                  }}
                  className="absolute pointer-events-none"
                >
                  {person && !isFlyingThisCoin && (
                    <>
                      {/* Subtle golden halo ring around outer brass rim ONLY when focused/today & upright */}
                      {(isTodayBday || isFocused) && (
                        <span
                          aria-hidden="true"
                          className="absolute -inset-[2px] rounded-full ring-[1.5px] ring-[#FFE08A]/85 shadow-[0_0_16px_rgba(245,186,74,0.72)]"
                        />
                      )}

                      {/* Tiny birthday / friendversary / voice play rim emblem */}
                      <span className="absolute -bottom-[2%] -right-[2%] z-20 w-4 h-4 rounded-full bg-gradient-to-b from-[#FFE08A] to-[#B98528] text-[#141007] flex items-center justify-center shadow ring-[1.5px] ring-[#121616]">
                        {person.occasion === 'birthday' ? (
                          <Cake className="w-2.5 h-2.5" />
                        ) : person.occasion === 'anniversary' ? (
                          <CalendarHeart className="w-2.5 h-2.5" />
                        ) : person.wish?.hasVideoReel ? (
                          <Film className="w-2 h-2" />
                        ) : (
                          <Play className="w-2 h-2 fill-current ml-0.5" />
                        )}
                      </span>

                      {/* Clean dark-glass name & date/duration pill right beneath the forged brass medallion */}
                      <span className="absolute top-[calc(100%+3px)] left-1/2 -translate-x-1/2 z-20 px-1.5 py-0.5 rounded-full bg-[#111515]/92 border border-[#D6B15E]/50 text-[8px] font-medium text-[#F4F1EA] whitespace-nowrap shadow-[0_3px_10px_rgba(0,0,0,0.9)] flex items-center gap-1">
                        <span className="max-w-[46px] truncate">{person.name}</span>
                        <span className="text-[#F2C96B] font-mono">{person.subLabel}</span>
                      </span>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {/* Whisper-subtle spin hint below pedestal that fades away after first spin (or shows Side 1/2 when >7 friends!) */}
          {(!hasSpunOnce || totalPages > 1) && (
            <div
              style={{ top: '80.4%' }}
              className="pointer-events-none absolute inset-x-0 flex justify-center z-20"
            >
              <span className="text-[8.5px] font-mono uppercase tracking-[0.18em] text-[#D6B15E]/75">
                {totalPages > 1
                  ? `SIDE ${currentPageIdx + 1}/${totalPages} · SWIPE TREE`
                  : 'SWIPE TREE TO SPIN 360°'}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Top Subtle Gradient for crisp header readability */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-32 z-10"
        style={{
          background:
            'linear-gradient(180deg, rgba(16,20,20,0.88) 0%, rgba(16,20,20,0.42) 68%, rgba(16,20,20,0) 100%)',
        }}
      />

      {/* Top Studio Header */}
      <header className="relative z-20 flex items-center justify-between gap-2 px-4 pt-[max(1rem,calc(env(safe-area-inset-top,0px)+0.75rem))] pb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-bold tracking-[0.16em] text-[12px] text-[#F4F1EA] whitespace-nowrap">
            FRIEND GROVE
          </span>
          <span className="px-2 py-0.5 rounded-full bg-[#18211E]/90 border border-[#D6B15E]/40 text-[9px] font-mono uppercase tracking-[0.1em] text-[#E6C574] whitespace-nowrap">
            {upcomingCount > 0 ? `${upcomingCount} IN 15 DAYS` : 'WISH TREE'}
          </span>
        </div>

        <button
          type="button"
          onClick={handleSendWishHeaderClick}
          className="h-7 px-3 rounded-full bg-gradient-to-r from-[#E5C472] to-[#C69B3D] text-[#141007] font-bold text-[10px] uppercase tracking-[0.1em] flex items-center gap-1 shadow-[0_4px_16px_rgba(214,177,94,0.38)] hover:brightness-105 active:scale-95 transition cursor-pointer shrink-0"
        >
          <Plus className="w-3 h-3 stroke-[2.6]" />
          <span>SEND WISH</span>
        </button>
      </header>

      {/* Horizontally Scrollable Brass-Coin Strip (Tap any friend to smoothly spin the golden tree to their side!) */}
      <div className="relative z-20 px-4 pb-1 flex items-center gap-2 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => {
            setFilterMode('all');
            setFocusedPersonId(null);
            spinTargetRef.current = { active: true, targetDeg: 0 };
            wakeMomentumRef.current();
          }}
          className={`shrink-0 h-8 px-2.5 rounded-full text-[10px] font-semibold flex items-center gap-1.5 transition cursor-pointer ${
            filterMode === 'all' && !focusedPersonId
              ? 'bg-[#262319]/95 border border-[#FFE08A]/80 text-[#FFE59C]'
              : 'bg-[#171C1C]/85 border border-white/12 text-[#B2BDB8]'
          }`}
        >
          <Sparkles className="w-3 h-3 text-[#E5C472]" />
          <span>All</span>
        </button>

        {upcomingCount > 0 && (
          <button
            type="button"
            onClick={() => {
              setFilterMode((m) => (m === 'upcoming' ? 'all' : 'upcoming'));
              setFocusedPersonId(null);
              spinTargetRef.current = { active: true, targetDeg: 0 };
              wakeMomentumRef.current();
            }}
            className={`shrink-0 h-8 px-2.5 rounded-full text-[10px] font-semibold flex items-center gap-1 transition cursor-pointer ${
              filterMode === 'upcoming'
                ? 'bg-[#2B2214]/95 border border-[#F5B041] text-[#FFE59C]'
                : 'bg-[#171C1C]/85 border border-[#F5B041]/35 text-[#F4D28A]'
            }`}
          >
            <Cake className="w-3 h-3 text-[#F5B041]" />
            <span>15d ({upcomingCount})</span>
          </button>
        )}

        {filteredPeople.map((person, idx) => {
          const active = focusedPersonId === person.id;
          const isToday = person.daysAway === 0;
          return (
            <button
              key={person.id}
              type="button"
              onClick={() => spinTreeToFriend(person, idx)}
              className={`shrink-0 h-8 pl-1 pr-2.5 rounded-full text-[10px] font-medium flex items-center gap-1.5 transition cursor-pointer ${
                active || isToday
                  ? 'bg-[#292316]/95 border border-[#FFE08A]/85 text-[#FFE59C]'
                  : 'bg-[#171C1C]/85 border border-white/12 text-[#D5DDD9]'
              }`}
            >
              <span className="w-6 h-6 rounded-full p-[1.5px] bg-gradient-to-b from-[#E5C472] to-[#7D5E20] overflow-hidden shrink-0">
                <img
                  src={person.photo}
                  alt={person.name}
                  className="w-full h-full rounded-full object-cover"
                />
              </span>
              <span className="max-w-[58px] truncate">{person.name}</span>
              <span className="text-[9px] font-mono text-[#D6B15E]">
                {person.subLabel}
              </span>
            </button>
          );
        })}
      </div>

      {/* LAZY-LOADED THREE.JS + GSAP 3D BRASS COIN FLIP STAGE (exact Inner Circle coin flip effect!) */}
      {activeFlip && (
        <Suspense fallback={null}>
          <LazyWishCoinFlipModal
            initialMode={activeFlip.mode}
            slotIndex={activeFlip.slotIndex}
            origin={activeFlip.origin}
            wish={activeFlip.wish}
            preselectFriendId={activeFlip.preselectFriendId}
            identity={identity}
            friends={friends}
            wishesCount={wishes.length}
            onSaveWish={onSaveWish}
            onDeleteWish={onDeleteWish}
            onCloseComplete={() => setActiveFlip(null)}
            onToast={onToast}
          />
        </Suspense>
      )}
    </section>
  );
};

export default WishTreeView;
