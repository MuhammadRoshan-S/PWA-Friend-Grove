import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  ArrowLeft,
  Cake,
  Check,
  Edit3,
  MessageCircle,
  Plus,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import type { ClusterGroup, DeviceIdentity, Friend } from '../types';
import { createServerInviteCode, joinBackendSession } from '../lib/apiClient';
import { daysUntilAnnualDate } from '../lib/dates';
import {
  CENTER_MEDALLION_STUDIO_PNG,
  CLUSTER_16_COIN_SLOTS,
  CLUSTER_BLOOM_START_SRC,
  CLUSTER_BLOOM_VIDEO_SRC,
  CLUSTER_CENTER_MEDALLION,
  CLUSTER_FLIP_START_MEDALLION,
  CLUSTER_STUDIO_1080P_SRC,
  COIN_FLIP_SPRITE_META,
  COIN_FLIP_SPRITE_SRC,
  assignFriendsToClusterSlots,
  isBranchLit,
  type CoinPillPlacement,
} from '../data/groveGeometry';
import type { CoinOriginMetrics } from './CoinFlipStage3D';
import {
  BranchGlowCanvas,
  type BranchGlowCanvasHandle,
  preloadGlowSprites,
} from './BranchGlowCanvas';
import {
  CLUSTER_BRANCH_GLOW_CROPS,
  CLUSTER_CENTER_GLOW_CROP,
} from '../data/glowCrops';
import { Button } from './ui/primitives';

const LazyCoinFlipStage3D = lazy(() =>
  import('./CoinFlipStage3D').then((m) => ({ default: m.CoinFlipStage3D }))
);

export interface ClusterMedallionStage3DProps {
  cluster: ClusterGroup;
  origin: CoinOriginMetrics;
  initialRotY?: number;
  identity: DeviceIdentity;
  friends: Friend[];
  onSaveCluster: (cluster: ClusterGroup) => void;
  onSaveFriend: (friend: Friend) => void;
  onDeleteFriend: (id: string) => void;
  onOpenChat: (friendId: string) => void;
  onOpenGifting?: (friendId: string) => void;
  onToast: (msg: string) => void;
  onExitComplete: () => void;
}

// Singleton caches for instant 0ms launch:
// 1) RAM Blob URL for cluster-bloom.mp4
// 2) Pre-decoded GPU HTMLImageElement for the 32-frame raytraced 3D-depth coin flip sprite!
let cachedClusterBloomBlobUrl: string | null = null;
let clusterBloomFetchPromise: Promise<string> | null = null;
let cachedFlipSpriteImg: HTMLImageElement | null = null;
let flipSpriteLoadPromise: Promise<HTMLImageElement | null> | null = null;

export function preloadCoinFlipSprite(): Promise<HTMLImageElement | null> {
  if (cachedFlipSpriteImg && cachedFlipSpriteImg.complete && cachedFlipSpriteImg.naturalWidth > 0) {
    return Promise.resolve(cachedFlipSpriteImg);
  }
  if (!flipSpriteLoadPromise) {
    flipSpriteLoadPromise = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        cachedFlipSpriteImg = img;
        resolve(img);
      };
      img.onerror = () => {
        flipSpriteLoadPromise = null;
        resolve(null);
      };
      img.src = COIN_FLIP_SPRITE_SRC;
    });
  }
  return flipSpriteLoadPromise;
}

export function preloadClusterBloomVideo(): Promise<string> {
  if (cachedClusterBloomBlobUrl) return Promise.resolve(cachedClusterBloomBlobUrl);
  if (!clusterBloomFetchPromise) {
    clusterBloomFetchPromise = fetch(CLUSTER_BLOOM_VIDEO_SRC)
      .then((res) => {
        if (!res.ok) throw new Error('Failed to preload cluster bloom video');
        return res.blob();
      })
      .then((blob) => {
        cachedClusterBloomBlobUrl = URL.createObjectURL(blob);
        return cachedClusterBloomBlobUrl;
      })
      .catch(() => {
        clusterBloomFetchPromise = null;
        return CLUSTER_BLOOM_VIDEO_SRC;
      });
  }
  return clusterBloomFetchPromise;
}

/** Preloads the 32-frame raytraced 3D coin flip sprite + Center Medallion PNG + RAM Blob bloom video + cropped WebP center glow */
export function preloadClusterMedallionModel(): Promise<void> {
  preloadClusterBloomVideo().catch(() => {});
  preloadCoinFlipSprite().catch(() => {});
  preloadGlowSprites([CLUSTER_CENTER_GLOW_CROP]);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = CENTER_MEDALLION_STUDIO_PNG;
  });
}

const CLUSTER_PILL_ANCHOR: Record<CoinPillPlacement, string> = {
  top: 'bottom-[calc(100%+4px)] left-1/2 -translate-x-1/2',
  bottom: 'top-[calc(100%+4px)] left-1/2 -translate-x-1/2',
  bottomLeft: 'top-[calc(100%+4px)] left-0',
  bottomRight: 'top-[calc(100%+4px)] right-0',
};

type StagePhase = 'flying_in' | 'blooming' | 'settled' | 'flying_out';

export const ClusterMedallionStage3D: React.FC<ClusterMedallionStage3DProps> = ({
  cluster,
  origin,
  identity,
  friends,
  onSaveCluster,
  onSaveFriend,
  onDeleteFriend,
  onOpenChat,
  onOpenGifting,
  onToast,
  onExitComplete,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const overlayCoverRef = useRef<HTMLDivElement | null>(null);
  const flipCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const flipSpriteRef = useRef<HTMLImageElement | null>(cachedFlipSpriteImg);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const coinButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const glowCanvasRef = useRef<BranchGlowCanvasHandle | null>(null);

  const phaseRef = useRef<StagePhase>('flying_in');
  const bloomFallbackTimerRef = useRef<number | null>(null);
  const skipBtnTimerRef = useRef<number | null>(null);
  const activeTweenRef = useRef<gsap.core.Tween | gsap.core.Timeline | null>(null);

  const [phase, setPhase] = useState<StagePhase>('flying_in');
  const [scrimOpaque, setScrimOpaque] = useState(false);
  const [showFlyingCoin, setShowFlyingCoin] = useState(true);
  const [bloomContentVisible, setBloomContentVisible] = useState(false);
  const [canSkipBloom, setCanSkipBloom] = useState(false);
  // Freeze videoSrc at mount so changing src mid-flight can NEVER reset or cancel vid.play()!
  const [videoSrc] = useState<string>(
    () => cachedClusterBloomBlobUrl ?? CLUSTER_BLOOM_VIDEO_SRC
  );
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null);
  const [activeCoin, setActiveCoin] = useState<{
    slotIndex: number;
    friend: Friend | null;
    origin: CoinOriginMetrics;
  } | null>(null);

  // User-customizable Cluster Name & Invite Sheet (unnamed by default!)
  const [renameOpen, setRenameOpen] = useState(false);
  const [clusterNameDraft, setClusterNameDraft] = useState(cluster.name);
  const [copiedClusterLink, setCopiedClusterLink] = useState(false);

  useEffect(() => {
    setClusterNameDraft(cluster.name);
  }, [cluster.name]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  // Draw exact frame (0..31) of the real raytraced 3D-depth introduction coin flip sprite onto flipCanvasRef
  const drawFlipSpriteFrame = useCallback((rawFrame: number) => {
    const canvas = flipCanvasRef.current;
    const img = flipSpriteRef.current ?? cachedFlipSpriteImg;
    if (!canvas || !img || !img.complete || img.naturalWidth === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { frames, cols, tileSize } = COIN_FLIP_SPRITE_META;
    const idx = Math.max(0, Math.min(frames - 1, Math.round(rawFrame)));
    const sx = (idx % cols) * tileSize;
    const sy = Math.floor(idx / cols) * tileSize;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, sx, sy, tileSize, tileSize, 0, 0, canvas.width, canvas.height);
  }, []);

  // Preload 32-frame 3D flip sprite + 1080p studio plates + tight-cropped WebP branch glows
  useEffect(() => {
    preloadClusterBloomVideo().catch(() => {});
    preloadCoinFlipSprite().then((img) => {
      if (img) {
        flipSpriteRef.current = img;
        if (phaseRef.current === 'flying_in') drawFlipSpriteFrame(0);
      }
    });
    const startIm = new Image();
    startIm.src = CLUSTER_BLOOM_START_SRC;
    const settledIm = new Image();
    settledIm.src = CLUSTER_STUDIO_1080P_SRC;
    preloadGlowSprites([CLUSTER_CENTER_GLOW_CROP, ...CLUSTER_BRANCH_GLOW_CROPS]);
  }, [drawFlipSpriteFrame]);

  // Lazily warm persistent singleton Three.js + brass-coin.glb + PMREM shaders once cluster settles!
  useEffect(() => {
    if (phase !== 'settled') return;
    const timer = window.setTimeout(() => {
      import('../lib/coinWebGLPool')
        .then((m) => m.warmCoinWebGLStage())
        .catch(() => {});
    }, 350);
    return () => window.clearTimeout(timer);
  }, [phase]);

  const orderedSlots = useMemo(
    () => assignFriendsToClusterSlots(friends, cluster.id),
    [friends, cluster.id]
  );
  const litMask = useMemo(() => orderedSlots.map((f) => isBranchLit(f)), [orderedSlots]);
  const litCount = useMemo(() => litMask.filter(Boolean).length, [litMask]);
  const isNamed = Boolean(cluster.name.trim());
  const displayClusterTitle = isNamed ? cluster.name.trim() : `Circle ${cluster.cornerIndex + 1}`;
  const totalSlots = CLUSTER_16_COIN_SLOTS.length;

  // Compute exact 9:16 object-contain box inside rootRef for pixel-locked handoffs
  const getTargetMedallionRect = useCallback((mode: 'flip_start' | 'settled_center') => {
    const rootEl = rootRef.current;
    const sw = Math.max(1, rootEl?.clientWidth ?? 390);
    const sh = Math.max(1, rootEl?.clientHeight ?? 844);
    const containScale = Math.min(sw / 1080, sh / 1920);
    const ovW = 1080 * containScale;
    const ovH = 1920 * containScale;
    const ovLeft = (sw - ovW) / 2;
    const ovTop = (sh - ovH) / 2;

    if (mode === 'flip_start') {
      return {
        cx: ovLeft + (CLUSTER_FLIP_START_MEDALLION.xPct / 100) * ovW,
        cy: ovTop + (CLUSTER_FLIP_START_MEDALLION.yPct / 100) * ovH,
        diam: (CLUSTER_FLIP_START_MEDALLION.diamPct / 100) * ovW,
      };
    }
    return {
      cx: ovLeft + (CLUSTER_CENTER_MEDALLION.xPct / 100) * ovW,
      cy: ovTop + (CLUSTER_CENTER_MEDALLION.yPct / 100) * ovH,
      diam: (CLUSTER_CENTER_MEDALLION.outerDiamPct / 100) * ovW,
    };
  }, []);

  // Keep 9:16 overlayCoverRef 100% pixel-aligned with exact object-contain 1080x1920 rect
  useEffect(() => {
    const rootEl = rootRef.current;
    const overlay = overlayCoverRef.current;
    if (!rootEl || !overlay) return;

    const syncContainRect = () => {
      const sw = rootEl.clientWidth;
      const sh = rootEl.clientHeight;
      if (sw < 200 || sh < 340) return;
      const scale = Math.min(sw / 1080, sh / 1920);
      overlay.style.width = `${(1080 * scale).toFixed(1)}px`;
      overlay.style.height = `${(1920 * scale).toFixed(1)}px`;
    };

    syncContainRect();
    const ro = new ResizeObserver(syncContainRect);
    ro.observe(rootEl);
    return () => ro.disconnect();
  }, []);

  const triggerBranchIgnition = useCallback((slotIdx: number) => {
    glowCanvasRef.current?.triggerBranchIgnition(slotIdx, true);
  }, []);

  // Lock seamlessly into razor-sharp 1080p settled wreath & ignite Center Tree-of-Life + assigned golden branches!
  const settleIntoWreath = useCallback(() => {
    if (bloomFallbackTimerRef.current !== null) {
      window.clearTimeout(bloomFallbackTimerRef.current);
      bloomFallbackTimerRef.current = null;
    }
    if (skipBtnTimerRef.current !== null) {
      window.clearTimeout(skipBtnTimerRef.current);
      skipBtnTimerRef.current = null;
    }
    if (phaseRef.current === 'flying_out' || phaseRef.current === 'settled') return;

    const vid = videoRef.current;
    if (vid) {
      try {
        vid.pause();
      } catch {
        // ignore
      }
    }

    phaseRef.current = 'settled';
    setShowFlyingCoin(false);
    setCanSkipBloom(false);
    setBloomContentVisible(true);
    setPhase('settled');

    glowCanvasRef.current?.triggerSettledSweep();
  }, []);

  // Start the unified opening-page raytraced coin flip + sharp burst-free bloom video strictly from Frame 0!
  const startOpeningFlipAndBloomVideo = useCallback(() => {
    if (phaseRef.current === 'flying_out') return;
    // Update phaseRef synchronously BEFORE beginFromFrameZero so it is never stale!
    phaseRef.current = 'blooming';
    setPhase('blooming');
    setBloomContentVisible(true);
    setCanSkipBloom(false);

    const vid = videoRef.current;
    if (!vid) {
      settleIntoWreath();
      return;
    }

    let handoffDone = false;
    const hideFlyingCoin = () => {
      if (handoffDone) return;
      handoffDone = true;
      window.setTimeout(() => {
        if (phaseRef.current === 'blooming') {
          setShowFlyingCoin(false);
        }
      }, 45);
    };

    // Show Skip Bloom button cleanly once branch growth begins
    if (skipBtnTimerRef.current !== null) {
      window.clearTimeout(skipBtnTimerRef.current);
    }
    skipBtnTimerRef.current = window.setTimeout(() => {
      if (phaseRef.current === 'blooming') setCanSkipBloom(true);
    }, 350);

    // Master safety fallback so stage can NEVER hang under any circumstance
    if (bloomFallbackTimerRef.current !== null) {
      window.clearTimeout(bloomFallbackTimerRef.current);
    }
    bloomFallbackTimerRef.current = window.setTimeout(() => {
      settleIntoWreath();
    }, 5800);

    const beginFromFrameZero = () => {
      if (phaseRef.current !== 'blooming') return;
      try {
        vid.muted = true;
        vid.defaultMuted = true;
        vid.currentTime = 0;
        vid.playbackRate = 1.0;
      } catch {
        // ignore seek errors before metadata
      }

      const onTimeUpdate = () => {
        if (vid.currentTime > 0.015) {
          vid.removeEventListener('timeupdate', onTimeUpdate);
          hideFlyingCoin();
        }
      };
      vid.addEventListener('timeupdate', onTimeUpdate);

      const playPromise = vid.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            window.setTimeout(hideFlyingCoin, 110);
          })
          .catch(() => {
            vid.removeEventListener('timeupdate', onTimeUpdate);
            settleIntoWreath();
          });
      } else {
        window.setTimeout(hideFlyingCoin, 110);
      }
    };

    if (vid.readyState >= 2) {
      beginFromFrameZero();
    } else {
      const onCanPlay = () => {
        vid.removeEventListener('canplay', onCanPlay);
        vid.removeEventListener('loadeddata', onCanPlay);
        beginFromFrameZero();
      };
      vid.addEventListener('canplay', onCanPlay);
      vid.addEventListener('loadeddata', onCanPlay);
      try {
        vid.load();
      } catch {
        // ignore
      }
    }
  }, [settleIntoWreath]);

  // ============================================================================
  // PHASE 1: REAL RAYTRACED 32-FRAME 3D-DEPTH INTRODUCTION COIN FLIP FROM TAPPED
  // CORNER -> DEAD-CENTER (PURE GPU TRANSFORM: ZERO LAYOUT REFLOW ON ANDROID!)
  // ============================================================================
  useEffect(() => {
    const canvasEl = flipCanvasRef.current;
    if (!canvasEl) return;

    let disposed = false;
    const target = getTargetMedallionRect('flip_start');
    const startDiam = origin.diam / COIN_FLIP_SPRITE_META.fillRatio;
    const baseDiam = Math.max(1, target.diam);
    const startScale = startDiam / baseDiam;
    const midScale = 1.12;
    const flipDriver = { frame: 0 };

    // Lock fixed CSS width/height once to baseDiam and animate ONLY GPU x/y/scale!
    gsap.set(canvasEl, {
      left: 0,
      top: 0,
      width: baseDiam,
      height: baseDiam,
      xPercent: -50,
      yPercent: -50,
      x: origin.cx,
      y: origin.cy,
      scale: startScale,
      force3D: true,
    });
    drawFlipSpriteFrame(0);

    const scrimTimer = window.setTimeout(() => {
      if (!disposed) setScrimOpaque(true);
    }, 25);

    const launchFlipTimeline = () => {
      if (disposed) return;
      drawFlipSpriteFrame(0);

      const tl = gsap.timeline({
        onComplete: () => {
          if (!disposed) startOpeningFlipAndBloomVideo();
        },
      });
      activeTweenRef.current = tl;

      tl.to(
        flipDriver,
        {
          frame: COIN_FLIP_SPRITE_META.frames - 1,
          duration: 0.56,
          ease: 'power2.inOut',
          onUpdate: () => drawFlipSpriteFrame(flipDriver.frame),
        },
        0
      );

      // Pure GPU glide from tapped corner to exact dead-center (with crisp upward arc!)
      tl.to(
        canvasEl,
        {
          x: target.cx,
          duration: 0.56,
          ease: 'power2.inOut',
          force3D: true,
        },
        0
      );
      tl.to(
        canvasEl,
        {
          y: (origin.cy + target.cy) * 0.5 - 20,
          scale: midScale,
          duration: 0.27,
          ease: 'sine.out',
          force3D: true,
        },
        0
      );
      tl.to(
        canvasEl,
        {
          y: target.cy,
          scale: 1,
          duration: 0.29,
          ease: 'power2.inOut',
          force3D: true,
        },
        0.27
      );
    };

    // Start instantly if sprite is already decoded in GPU RAM (default), otherwise wait 1-frame load
    if (flipSpriteRef.current?.complete && flipSpriteRef.current.naturalWidth > 0) {
      launchFlipTimeline();
    } else {
      preloadCoinFlipSprite().then((img) => {
        if (disposed) return;
        if (img) flipSpriteRef.current = img;
        launchFlipTimeline();
      });
    }

    return () => {
      disposed = true;
      window.clearTimeout(scrimTimer);
      if (bloomFallbackTimerRef.current !== null) {
        window.clearTimeout(bloomFallbackTimerRef.current);
        bloomFallbackTimerRef.current = null;
      }
      if (skipBtnTimerRef.current !== null) {
        window.clearTimeout(skipBtnTimerRef.current);
        skipBtnTimerRef.current = null;
      }
      activeTweenRef.current?.kill();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin.cx, origin.cy, origin.diam]);

  // Smooth real 3D-depth coin flip returning back to exact corner slot on "← My Circle" or Escape
  const handleExitCluster = useCallback(() => {
    if (phaseRef.current === 'flying_out') return;
    phaseRef.current = 'flying_out';
    setPhase('flying_out');
    setActiveCoin(null);
    setRenameOpen(false);
    setHoveredSlot(null);
    setCanSkipBloom(false);

    if (bloomFallbackTimerRef.current !== null) {
      window.clearTimeout(bloomFallbackTimerRef.current);
      bloomFallbackTimerRef.current = null;
    }
    if (skipBtnTimerRef.current !== null) {
      window.clearTimeout(skipBtnTimerRef.current);
      skipBtnTimerRef.current = null;
    }
    activeTweenRef.current?.kill();

    const vid = videoRef.current;
    if (vid) {
      try {
        vid.pause();
      } catch {
        // ignore
      }
    }

    const canvasEl = flipCanvasRef.current;
    if (!canvasEl) {
      onExitComplete();
      return;
    }

    const centerTarget = getTargetMedallionRect('flip_start');
    const cornerDiam = origin.diam / COIN_FLIP_SPRITE_META.fillRatio;
    const baseDiam = Math.max(1, centerTarget.diam);
    const cornerScale = cornerDiam / baseDiam;
    const flipDriver = { frame: COIN_FLIP_SPRITE_META.frames - 1 };

    gsap.set(canvasEl, {
      left: 0,
      top: 0,
      width: baseDiam,
      height: baseDiam,
      xPercent: -50,
      yPercent: -50,
      x: centerTarget.cx,
      y: centerTarget.cy,
      scale: 1,
      force3D: true,
    });
    drawFlipSpriteFrame(flipDriver.frame);
    setShowFlyingCoin(true);
    setBloomContentVisible(false);

    const tl = gsap.timeline({ onComplete: onExitComplete });
    activeTweenRef.current = tl;
    tl.call(() => setScrimOpaque(false), [], 0.1);
    tl.to(
      flipDriver,
      {
        frame: 0,
        duration: 0.46,
        ease: 'power2.inOut',
        onUpdate: () => drawFlipSpriteFrame(flipDriver.frame),
      },
      0.03
    );
    tl.to(
      canvasEl,
      {
        x: origin.cx,
        y: origin.cy,
        scale: cornerScale,
        duration: 0.46,
        ease: 'power2.inOut',
        force3D: true,
      },
      0.03
    );
  }, [drawFlipSpriteFrame, getTargetMedallionRect, onExitComplete, origin.cx, origin.cy, origin.diam]);

  // Escape key returns cleanly
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !activeCoin && !renameOpen) {
        handleExitCluster();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeCoin, renameOpen, handleExitCluster]);

  // Launch realistic Blender 3D brass-coin.glb flip & zoom editor for ANY of the 16 cluster coins!
  const launchClusterCoinFlip = (slotIdx: number) => {
    const stageEl = rootRef.current;
    const overlayEl = overlayCoverRef.current;
    const btnEl = coinButtonRefs.current[slotIdx];
    const slot = CLUSTER_16_COIN_SLOTS[slotIdx];
    if (!stageEl || !slot) return;

    const stageRect = stageEl.getBoundingClientRect();
    let coinOrigin: CoinOriginMetrics;
    if (btnEl) {
      const r = btnEl.getBoundingClientRect();
      coinOrigin = {
        cx: r.left - stageRect.left + r.width / 2,
        cy: r.top - stageRect.top + r.height / 2,
        diam: r.width,
      };
    } else if (overlayEl) {
      const ov = overlayEl.getBoundingClientRect();
      coinOrigin = {
        cx: ov.left - stageRect.left + (slot.xPct / 100) * ov.width,
        cy: ov.top - stageRect.top + (slot.yPct / 100) * ov.height,
        diam: (slot.outerDiamPct / 100) * ov.width,
      };
    } else {
      coinOrigin = {
        cx: stageRect.width / 2,
        cy: stageRect.height / 2,
        diam: 46,
      };
    }

    setHoveredSlot(null);
    setActiveCoin({
      slotIndex: slotIdx,
      friend: orderedSlots[slotIdx] ?? null,
      origin: coinOrigin,
    });
  };

  const closeRenameSheet = () => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    setRenameOpen(false);
    window.scrollTo(0, 0);
  };

  const handleRenameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    const trimmed = clusterNameDraft.trim();
    onSaveCluster({ ...cluster, name: trimmed });
    setRenameOpen(false);
    window.scrollTo(0, 0);
    onToast(trimmed ? `Named circle "${trimmed}"` : 'Cleared circle name');
  };

  const clusterInviteCodeRef = useRef<string | null>(null);

  const ensureClusterInviteCode = useCallback(async (): Promise<string | null> => {
    if (clusterInviteCodeRef.current) return clusterInviteCodeRef.current;
    try {
      await joinBackendSession(identity);
      const firstEmptyIdx = orderedSlots.findIndex((f) => !f);
      const created = await createServerInviteCode({
        slotIndex: firstEmptyIdx >= 0 ? firstEmptyIdx : undefined,
        clusterId: cluster.id,
        clusterName: isNamed ? cluster.name.trim() : undefined,
      });
      clusterInviteCodeRef.current = created.code;
      return created.code;
    } catch {
      return null;
    }
  }, [identity, orderedSlots, cluster.id, cluster.name, isNamed]);

  useEffect(() => {
    if (!renameOpen) {
      clusterInviteCodeRef.current = null;
      return;
    }
    void ensureClusterInviteCode();
  }, [renameOpen, ensureClusterInviteCode]);

  const formatClusterInviteText = (code: string) => {
    const sender = (
      identity.displayName && identity.displayName !== 'You' ? identity.displayName : 'Friend'
    ).trim();
    const circleLabel = isNamed ? `${cluster.name.trim()} circle` : 'Friend Grove circle';
    const params = new URLSearchParams({
      join: code,
      from: sender,
      circle: circleLabel,
    });
    const url = `${window.location.origin}/?${params.toString()}`;
    return `${sender} invites you to their ${circleLabel} on Friend Grove — tap this link to join: ${url}`;
  };

  const handleCopyClusterInvite = async () => {
    const code = await ensureClusterInviteCode();
    if (!code) {
      onToast('Server unreachable — make sure the Friend Grove server is running');
      return;
    }
    const text = formatClusterInviteText(code);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedClusterLink(true);
    onToast('Circle invite copied');
    window.setTimeout(() => setCopiedClusterLink(false), 2200);
  };

  const handleWhatsAppClusterInvite = async () => {
    if (clusterInviteCodeRef.current) {
      const text = formatClusterInviteText(clusterInviteCodeRef.current);
      window.open(
        `https://wa.me/?text=${encodeURIComponent(text)}`,
        '_blank',
        'noopener,noreferrer'
      );
      return;
    }
    const code = await ensureClusterInviteCode();
    if (!code) {
      onToast('Server unreachable — make sure the Friend Grove server is running');
      return;
    }
    const text = formatClusterInviteText(code);
    const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
    const popup = window.open(waUrl, '_blank', 'noopener,noreferrer');
    if (!popup) {
      window.location.href = waUrl;
    }
  };

  return (
    <div
      ref={rootRef}
      role="region"
      aria-label={`${displayClusterTitle} cluster circle`}
      onClick={(e) => {
        if (phaseRef.current !== 'blooming') return;
        if ((e.target as HTMLElement | null)?.closest('button, header')) return;
        settleIntoWreath();
      }}
      className={`absolute inset-0 z-40 overflow-hidden select-none ${
        phase === 'blooming' ? 'cursor-pointer' : ''
      }`}
    >
      {/* Matching Dark Charcoal Studio Backdrop */}
      <div
        className={`absolute inset-0 bg-[#161A1A] transition-opacity duration-320 ${
          scrimOpaque ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Exact 9:16 Object-Contain Opening-Flip + Burst-Free Bloom & Interactive Stage (0px shift!) */}
      <div
        className={`absolute inset-0 z-10 overflow-hidden transition-opacity duration-180 ${
          bloomContentVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div
          ref={overlayCoverRef}
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
        >
          {/* Razor-Sharp 4:4:4 Start Frame (exact Frame 0 of opening coin flip) */}
          <img
            src={CLUSTER_BLOOM_START_SRC}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
          />

          {/* Razor-Sharp RAM-Preloaded Silent Unified Video: Opening-Page Raytraced Coin Flip -> Clean Burst-Free Bloom */}
          <video
            ref={videoRef}
            src={videoSrc}
            muted
            playsInline
            preload="auto"
            onEnded={settleIntoWreath}
            onError={settleIntoWreath}
            className={`absolute inset-0 w-full h-full object-fill pointer-events-none select-none transition-opacity duration-150 ${
              phase === 'settled' ? 'opacity-0' : 'opacity-100'
            }`}
          />

          {/* Razor-Sharp 4:4:4 1080x1920 Settled Studio Plate (0px shift from final bloom frame) */}
          <img
            src={CLUSTER_STUDIO_1080P_SRC}
            alt=""
            aria-hidden="true"
            draggable={false}
            className={`absolute inset-0 w-full h-full object-fill pointer-events-none select-none transition-opacity duration-150 ${
              phase === 'settled' ? 'opacity-100' : 'opacity-0'
            }`}
          />

          {/* Zero-cost static top/bottom charcoal edge fade replacing per-frame CSS mask-image on <video> & <img>! */}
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

          {/* SINGLE-CANVAS HARDWARE ROOT-TO-TIP GOLDEN BRANCH & CENTER GLOW COMPOSITOR (replaces 34 full-screen DOM <img> + CSS mask-image layers!) */}
          <BranchGlowCanvas
            ref={glowCanvasRef}
            centerSpec={CLUSTER_CENTER_GLOW_CROP}
            branchSpecs={CLUSTER_BRANCH_GLOW_CROPS}
            centerXPct={CLUSTER_CENTER_MEDALLION.xPct}
            centerYPct={CLUSTER_CENTER_MEDALLION.yPct}
            centerMaxPct={28.5}
            branchStartPct={30.0}
            branchSpanPct={82.0}
            alwaysLightCenter
            litMask={litMask}
            settled={phase === 'settled'}
            hoveredSlot={hoveredSlot}
            activeSlot={activeCoin?.slotIndex ?? null}
          />

          {/* Interactive Center Medallion & All 16 Sub-Pixel Bullseye-Aligned Brass Coin Hotspots */}
          {phase === 'settled' && (
            <div className="absolute inset-0 z-10 pointer-events-none fg-enter">
              {/* Center Cluster Medallion Button (Tap to Name / Rename this circle!) */}
              <button
                type="button"
                onClick={() => setRenameOpen(true)}
                aria-label={isNamed ? `Rename ${cluster.name} circle` : 'Name this circle'}
                className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 aspect-square rounded-full cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B15E]"
                style={{
                  left: `${CLUSTER_CENTER_MEDALLION.xPct}%`,
                  top: `${CLUSTER_CENTER_MEDALLION.yPct}%`,
                  width: `${CLUSTER_CENTER_MEDALLION.outerDiamPct}%`,
                }}
              >
                <span className="block w-full h-full rounded-full ring-2 ring-[#D6B15E]/0 group-hover:ring-[#D6B15E]/80 group-hover:shadow-[0_0_28px_rgba(214,177,94,0.5)] transition-all duration-300" />
                <span
                  className={`absolute -bottom-2.5 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full shadow-[0_4px_14px_rgba(0,0,0,0.85)] flex items-center gap-1 whitespace-nowrap transition-transform group-hover:scale-105 ${
                    isNamed
                      ? 'bg-[#121615]/95 border border-[#D6B15E]/55 text-[#F4F1EA]'
                      : 'bg-gradient-to-r from-[#E6C574] via-[#F2D78B] to-[#C89B3C] text-[#141007] font-bold'
                  }`}
                >
                  <Edit3 className="w-2.5 h-2.5 shrink-0" />
                  <span className="text-[10px] leading-tight tracking-tight max-w-[96px] truncate">
                    {isNamed ? cluster.name : 'Name Circle'}
                  </span>
                </span>
              </button>

              {/* All 16 Sub-Pixel Bullseye-Aligned Interactive Brass Coin Slots */}
              {CLUSTER_16_COIN_SLOTS.map((slot, idx) => {
                const friend = orderedSlots[idx];
                const lit = isBranchLit(friend);
                const days = friend ? daysUntilAnnualDate(friend.birthday) : 999;
                const isBirthdaySoon = days <= 15;
                const isFlying = activeCoin?.slotIndex === idx;
                const pillPosClass = CLUSTER_PILL_ANCHOR[slot.pillPlacement];

                return (
                  <button
                    key={idx}
                    ref={(el) => {
                      coinButtonRefs.current[idx] = el;
                    }}
                    type="button"
                    onPointerEnter={() => setHoveredSlot(idx)}
                    onPointerLeave={() => setHoveredSlot((p) => (p === idx ? null : p))}
                    onClick={(e) => {
                      e.stopPropagation();
                      launchClusterCoinFlip(idx);
                    }}
                    aria-label={
                      friend
                        ? `Flip and edit ${friend.name} in ${displayClusterTitle}`
                        : `Invite friend to ${displayClusterTitle} slot ${idx + 1}`
                    }
                    className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 aspect-square rounded-full flex items-center justify-center cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B15E] transition-opacity duration-150 ${
                      isFlying ? 'opacity-0 pointer-events-none' : 'opacity-100'
                    }`}
                    style={{
                      left: `${slot.xPct}%`,
                      top: `${slot.yPct}%`,
                      width: `${slot.outerDiamPct}%`,
                    }}
                  >
                    {friend ? (
                      <>
                        {/* Recessed Portrait Dish locked dead-center inside the brushed brass bezel */}
                        <div
                          className={`relative rounded-full overflow-hidden transition-transform duration-200 group-hover:scale-[1.06] ${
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

                        {isBirthdaySoon && (
                          <span className="absolute -top-1.5 -right-1.5 px-1 py-0.5 leading-none rounded-full bg-gradient-to-r from-[#F59E0B] to-[#D97706] text-[#140F05] font-bold text-[8px] shadow-md flex items-center gap-0.5 z-10">
                            <Cake className="w-2 h-2 shrink-0" />
                            <span>{days === 0 ? '!' : `${days}d`}</span>
                          </span>
                        )}

                        <span
                          className={`absolute ${pillPosClass} px-1.5 py-0.5 leading-tight rounded-full text-[9px] font-medium whitespace-nowrap max-w-[68px] truncate shadow-[0_3px_10px_rgba(0,0,0,0.85)] flex items-center gap-1 z-10 ${
                            lit
                              ? 'bg-[#141918]/94 text-[#FAF4E3] border border-[#E5BF63]/55'
                              : 'bg-[#121615]/90 text-[#F4F1EA]/90 border border-white/15'
                          }`}
                        >
                          <span className="w-1 h-1 rounded-full bg-[#FFD56B] shrink-0" />
                          <span className="truncate">{friend.name}</span>
                        </span>
                      </>
                    ) : (
                      <>
                        {/* Dead-center engraved "+" inside the radial-brushed brass dish */}
                        <div
                          className="rounded-full flex items-center justify-center ring-1 ring-inset ring-[#2A200D]/26 group-hover:ring-[#FFF3C4]/85 group-hover:bg-[#D6B15E]/22 transition-all duration-200"
                          style={{
                            width: `${slot.innerRatioPct}%`,
                            height: `${slot.innerRatioPct}%`,
                          }}
                        >
                          <Plus className="w-3.5 h-3.5 text-[#221A0B]/80 group-hover:text-[#FFF5D6] group-hover:scale-115 transition-all drop-shadow-[0_1px_0_rgba(255,235,180,0.6)]" />
                        </div>
                        <span
                          className={`opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 absolute ${pillPosClass} px-1.5 py-0.5 leading-tight rounded-full bg-[#131717]/94 border border-[#D6B15E]/50 text-[8.5px] font-medium text-[#E4C272] whitespace-nowrap shadow-[0_3px_10px_rgba(0,0,0,0.8)] transition-opacity z-20 pointer-events-none`}
                        >
                          Invite
                        </span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Real Raytraced 32-Frame 3D-Depth Introduction Coin Flip Canvas (pure GPU transform, 0 layout reflow!) */}
      <canvas
        ref={flipCanvasRef}
        width={COIN_FLIP_SPRITE_META.tileSize}
        height={COIN_FLIP_SPRITE_META.tileSize}
        aria-hidden="true"
        className="absolute z-20 pointer-events-none select-none transition-opacity duration-100"
        style={{
          opacity: showFlyingCoin ? 1 : 0,
          visibility: showFlyingCoin ? 'visible' : 'hidden',
          willChange: 'transform, opacity',
        }}
      />

      {/* Top Cluster Header Bar (iOS & Android standalone PWA safe-area aware) */}
      <header
        className={`relative z-30 flex items-center justify-between gap-2 px-4 pt-[max(1rem,calc(env(safe-area-inset-top,0px)+0.85rem))] pb-2 transition-opacity duration-300 ${
          phase === 'settled' || phase === 'blooming'
            ? 'opacity-100 pointer-events-auto'
            : 'opacity-0 pointer-events-none'
        }`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleExitCluster();
          }}
          className="h-9 px-3.5 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md border border-white/15 text-[10px] font-mono uppercase tracking-[0.12em] text-[#F4F1EA] flex items-center gap-1.5 transition cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[#D6B15E]" />
          <span>My Circle</span>
        </button>

        <button
          type="button"
          onClick={() => phase === 'settled' && setRenameOpen(true)}
          className="h-9 px-3.5 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-md border border-[#D6B15E]/40 text-[10px] font-mono uppercase tracking-[0.12em] text-[#FFE096] flex items-center gap-1.5 cursor-pointer truncate max-w-[168px] transition"
        >
          {isNamed ? (
            <Sparkles className="w-2.5 h-2.5 text-[#D6B15E] shrink-0" />
          ) : (
            <Edit3 className="w-2.5 h-2.5 text-[#D6B15E] shrink-0" />
          )}
          <span className="truncate">{isNamed ? cluster.name : 'Name Circle'}</span>
          <span className="text-white/45 shrink-0">
            {litCount}/{totalSlots}
          </span>
        </button>
      </header>

      {/* Subtle Tap-Anywhere-to-Skip hint during cluster bloom video */}
      {phase === 'blooming' && canSkipBloom && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-30 flex justify-center px-4">
          <span className="px-3.5 py-1 rounded-full bg-black/45 border border-[#D6B15E]/30 text-[9px] font-mono uppercase tracking-[0.18em] text-[#E6C574]/90">
            PRESS ANYWHERE TO SKIP
          </span>
        </div>
      )}

      {phase === 'settled' && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-20 flex justify-center px-4">
          <span className="text-[9px] font-mono uppercase tracking-[0.15em] text-[#E6C574]/85 text-center">
            {isNamed ? `${cluster.name.toUpperCase()} · ` : ''}TAP ANY COIN TO FLIP &amp; EDIT ·{' '}
            {litCount}/{totalSlots} LIT
          </span>
        </div>
      )}

      {/* User-Editable Cluster Name & Invite Sheet — upper-floating card ALWAYS sits cleanly above Android & iOS keyboards! */}
      {renameOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Name and customize this circle"
          className="absolute inset-0 z-50 bg-black/72 backdrop-blur-sm flex items-start justify-center px-4 pt-[max(4.5rem,calc(env(safe-area-inset-top,0px)+3.25rem))] pb-6 overflow-y-auto no-scrollbar"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeRenameSheet();
          }}
        >
          <form
            onSubmit={handleRenameSubmit}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="w-full max-w-[380px] select-text bg-[#181D1D] border border-[#D6B15E]/38 rounded-[28px] px-5 pt-4 pb-5 space-y-4 shadow-[0_24px_64px_rgba(0,0,0,0.92)]"
          >
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#D6B15E]">
                  GROUP CIRCLE · {litCount}/{totalSlots} FRIENDS
                </span>
                <h3 className="fg-serif text-xl font-bold text-[#F4F1EA]">
                  {isNamed ? `Customize "${cluster.name}"` : 'Name Your Circle'}
                </h3>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={closeRenameSheet}
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-[#D6B15E]">
                Circle Name (choose your own)
              </label>
              <input
                type="text"
                enterKeyHint="done"
                value={clusterNameDraft}
                onChange={(e) => setClusterNameDraft(e.target.value)}
                placeholder="Type any group name..."
                maxLength={22}
                className="w-full min-h-[46px] mt-1.5 px-3.5 py-2.5 rounded-2xl bg-[#222828] border border-white/15 text-base text-[#F4F1EA] placeholder:text-[#707C77] focus:outline-none focus:border-[#D6B15E] select-text"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleWhatsAppClusterInvite}
                className="min-h-[40px] px-3 py-2 rounded-2xl border border-[#4ADE80]/35 bg-[#16A34A]/18 hover:bg-[#16A34A]/28 text-[#BBF7D0] text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp Invite</span>
              </button>
              <button
                type="button"
                onClick={handleCopyClusterInvite}
                className="min-h-[40px] px-3 py-2 rounded-2xl border border-[#D6B15E]/35 bg-[#D6B15E]/12 hover:bg-[#D6B15E]/22 text-[#E8C97A] text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                {copiedClusterLink ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Share2 className="w-3.5 h-3.5" />
                )}
                <span>{copiedClusterLink ? 'Copied!' : 'Copy Invite'}</span>
              </button>
            </div>

            <Button type="submit" variant="primary" size="lg" className="w-full">
              Save Circle Name
            </Button>
          </form>
        </div>
      )}

      {/* Blender 3D Brass Coin Flip & Zoom Editor for any of the 16 cluster coins! */}
      {activeCoin && (
        <Suspense fallback={null}>
          <LazyCoinFlipStage3D
            slotIndex={activeCoin.slotIndex}
            friend={activeCoin.friend}
            origin={activeCoin.origin}
            clusterId={cluster.id}
            clusterName={displayClusterTitle}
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
    </div>
  );
};

export default ClusterMedallionStage3D;
