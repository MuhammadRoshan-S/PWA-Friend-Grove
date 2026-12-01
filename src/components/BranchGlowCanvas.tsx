import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import type { CroppedGlowSpriteSpec } from '../data/glowCrops';
import { getDevicePerfProfile } from '../lib/perfTier';

export interface BranchGlowCanvasProps {
  centerSpec: CroppedGlowSpriteSpec;
  branchSpecs: readonly CroppedGlowSpriteSpec[];
  /** Center medallion coordinates in % of 9:16 plate (e.g. 50.0, 48.63) */
  centerXPct: number;
  centerYPct: number;
  /** Max closest-side radial % covered by center medallion reveal */
  centerMaxPct?: number;
  /** Branch reveal start % & span % (closest-side) */
  branchStartPct?: number;
  branchSpanPct?: number;
  /** Whether center always ignites when settled (true on Cluster; on Home only when any branch is lit) */
  alwaysLightCenter?: boolean;
  /** Current boolean lit state for every branch slot */
  litMask: readonly boolean[];
  /** Whether the parent stage is currently settled */
  settled: boolean;
  /** Optional hovered branch slot index (desktop pointer hint) */
  hoveredSlot?: number | null;
  /** Optional currently open 3D coin slot index */
  activeSlot?: number | null;
  /** Suspend rendering cleanly when screen is hidden behind another tab */
  paused?: boolean;
  className?: string;
}

export interface BranchGlowCanvasHandle {
  /** Trigger full settled sequence (center surge -> staggered root-to-tip branch sweep) */
  triggerSettledSweep: () => void;
  /** Trigger fresh root-to-tip ignition on a single newly assigned/invited branch */
  triggerBranchIgnition: (slotIdx: number, forceCenterPulse?: boolean) => void;
  /** Immediately clear & reset all charge progress (e.g. scrolled back up before circle end) */
  resetAll: () => void;
}

interface ChargeSlot {
  progress: number;
  active: boolean;
  startTime: number;
  duration: number;
}

// Module-level decoded glow sprite cache (tightly cropped WebP -> ~18 MB total even if all 26 are loaded!)
const spriteImgCache = new Map<string, HTMLImageElement>();
const spritePromiseCache = new Map<string, Promise<HTMLImageElement | null>>();

export function preloadGlowSprites(specs: readonly CroppedGlowSpriteSpec[]): void {
  for (const s of specs) {
    loadGlowImage(s.src).catch(() => {});
  }
}

function loadGlowImage(src: string): Promise<HTMLImageElement | null> {
  const existing = spriteImgCache.get(src);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return Promise.resolve(existing);
  }
  let p = spritePromiseCache.get(src);
  if (!p) {
    p = new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        spriteImgCache.set(src, img);
        resolve(img);
      };
      img.onerror = () => {
        spritePromiseCache.delete(src);
        resolve(null);
      };
      img.src = src;
    });
    spritePromiseCache.set(src, p);
  }
  return p;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function easeInOutQuad(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

/**
 * Single-Canvas Hardware-Composited Root-to-Tip Golden Branch Glow Engine.
 * - Replaces 18 (Home) or 34 (Cluster) stacked full-screen 1080p DOM <img> layers + per-frame
 *   CSS `mask-image: radial-gradient(...)` + `mix-blend-mode` + `filter` passes with ONE single <canvas>.
 * - Visually 100% identical root-to-tip reveal + bright moving surge wavefront + steady lit glow.
 * - Strictly demand-driven rAF: runs ONLY while a charge sweep is active, then cancels rAF (0% idle CPU/GPU!).
 */
export const BranchGlowCanvas = forwardRef<BranchGlowCanvasHandle, BranchGlowCanvasProps>(
  (
    {
      centerSpec,
      branchSpecs,
      centerXPct,
      centerYPct,
      centerMaxPct = 27.5,
      branchStartPct = 29.0,
      branchSpanPct = 83.0,
      alwaysLightCenter = false,
      litMask,
      settled,
      hoveredSlot = null,
      activeSlot = null,
      paused = false,
      className = 'absolute inset-0 w-full h-full object-fill pointer-events-none select-none',
    },
    ref
  ) => {
    const perf = getDevicePerfProfile();
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);

    const litMaskRef = useRef<readonly boolean[]>(litMask);
    const prevLitMaskRef = useRef<boolean[]>(litMask.map(Boolean));
    const settledRef = useRef<boolean>(settled);
    const hoveredRef = useRef<number | null>(hoveredSlot);
    const activeSlotRef = useRef<number | null>(activeSlot);
    const pausedRef = useRef<boolean>(paused);

    const chargeRef = useRef<{
      center: ChargeSlot;
      branches: ChargeSlot[];
    }>({
      center: { progress: 0, active: false, startTime: 0, duration: 480 },
      branches: branchSpecs.map(() => ({
        progress: 0,
        active: false,
        startTime: 0,
        duration: 1180,
      })),
    });

    const rafIdRef = useRef<number>(0);

    // Draw one cropped sprite masked by a radial gradient on a tiny local scratch rect (zero full-screen overdraw!)
    const drawMaskedSprite = useCallback(
      (
        mainCtx: CanvasRenderingContext2D,
        img: HTMLImageElement,
        spec: CroppedGlowSpriteSpec,
        cw: number,
        ch: number,
        cx: number,
        cy: number,
        rInner: number,
        rOuter: number,
        mode: 'reveal' | 'surge',
        rPeak: number,
        alpha: number
      ) => {
        if (alpha <= 0.004 || rOuter <= 0.5) return;

        const sx = cw / spec.baseW;
        const sy = ch / spec.baseH;
        const dx = Math.floor(spec.x * sx);
        const dy = Math.floor(spec.y * sy);
        const dw = Math.max(1, Math.ceil(spec.w * sx));
        const dh = Math.max(1, Math.ceil(spec.h * sy));

        let scratch = scratchCanvasRef.current;
        if (!scratch) {
          scratch = document.createElement('canvas');
          scratchCanvasRef.current = scratch;
        }
        if (scratch.width < dw) scratch.width = dw;
        if (scratch.height < dh) scratch.height = dh;

        const sctx = scratch.getContext('2d');
        if (!sctx) return;

        sctx.globalCompositeOperation = 'source-over';
        sctx.globalAlpha = 1;
        sctx.clearRect(0, 0, dw, dh);
        sctx.drawImage(img, 0, 0, dw, dh);

        // Build radial mask strictly in local sprite coordinates!
        const lcx = cx - dx;
        const lcy = cy - dy;
        sctx.globalCompositeOperation = 'destination-in';

        const grad = sctx.createRadialGradient(lcx, lcy, 0, lcx, lcy, rOuter);
        if (mode === 'reveal') {
          const innerStop = clamp01(rInner / rOuter);
          grad.addColorStop(0, 'rgba(0,0,0,1)');
          grad.addColorStop(innerStop, 'rgba(0,0,0,1)');
          grad.addColorStop(1, 'rgba(0,0,0,0)');
        } else {
          const s0 = clamp01(rInner / rOuter);
          const sp = clamp01(rPeak / rOuter);
          grad.addColorStop(0, 'rgba(0,0,0,0)');
          grad.addColorStop(s0, 'rgba(0,0,0,0)');
          grad.addColorStop(sp, 'rgba(0,0,0,1)');
          grad.addColorStop(1, 'rgba(0,0,0,0)');
        }

        sctx.fillStyle = grad;
        sctx.fillRect(0, 0, dw, dh);

        mainCtx.save();
        mainCtx.globalCompositeOperation = mode === 'surge' ? 'lighter' : 'source-over';
        mainCtx.globalAlpha = alpha;
        mainCtx.drawImage(scratch, 0, 0, dw, dh, dx, dy, dw, dh);
        mainCtx.restore();
      },
      []
    );

    const drawFullSprite = useCallback(
      (
        mainCtx: CanvasRenderingContext2D,
        img: HTMLImageElement,
        spec: CroppedGlowSpriteSpec,
        cw: number,
        ch: number,
        alpha: number
      ) => {
        if (alpha <= 0.004) return;
        const sx = cw / spec.baseW;
        const sy = ch / spec.baseH;
        const dx = spec.x * sx;
        const dy = spec.y * sy;
        const dw = spec.w * sx;
        const dh = spec.h * sy;
        mainCtx.save();
        mainCtx.globalCompositeOperation = 'source-over';
        mainCtx.globalAlpha = alpha;
        mainCtx.drawImage(img, dx, dy, dw, dh);
        mainCtx.restore();
      },
      []
    );

    const renderFrame = useCallback(
      (now: number): boolean => {
        const canvas = canvasRef.current;
        if (!canvas) return false;
        const ctx = canvas.getContext('2d');
        if (!ctx) return false;

        const cw = canvas.width;
        const ch = canvas.height;
        const cx = (centerXPct / 100) * cw;
        const cy = (centerYPct / 100) * ch;
        // CSS `circle closest-side` on 9:16 portrait = half the width
        const closestSideR = Math.min(cw, ch) * 0.5;

        const chg = chargeRef.current;
        const mask = litMaskRef.current;
        const anyLit = mask.some(Boolean);
        const isSettled = settledRef.current;

        let anyActive = false;

        if (chg.center.active) {
          anyActive = true;
          const raw = (now - chg.center.startTime) / chg.center.duration;
          if (raw >= 1) {
            chg.center.progress = 1;
            chg.center.active = false;
          } else {
            chg.center.progress = Math.max(0, raw);
          }
        }

        for (let i = 0; i < chg.branches.length; i++) {
          const b = chg.branches[i];
          if (b.active) {
            anyActive = true;
            const raw = (now - b.startTime) / b.duration;
            if (raw >= 1) {
              b.progress = 1;
              b.active = false;
            } else {
              b.progress = Math.max(0, raw);
            }
          }
        }

        ctx.clearRect(0, 0, cw, ch);

        // 1) Center Tree-of-Life Medallion Glow
        const centerAllowed = alwaysLightCenter ? isSettled : anyLit;
        const cp = centerAllowed ? chg.center.progress : 0;
        const centerImg = spriteImgCache.get(centerSpec.src);
        if (centerImg && centerImg.complete && centerImg.naturalWidth > 0 && cp > 0.001) {
          if (cp >= 0.999) {
            drawFullSprite(ctx, centerImg, centerSpec, cw, ch, 1);
          } else {
            const eased = easeOutCubic(cp);
            const outerPct = eased * centerMaxPct;
            const innerPct = Math.max(0, outerPct - 7.5);
            drawMaskedSprite(
              ctx,
              centerImg,
              centerSpec,
              cw,
              ch,
              cx,
              cy,
              (innerPct / 100) * closestSideR,
              (outerPct / 100) * closestSideR,
              'reveal',
              0,
              Math.min(1, cp * 3.5)
            );
            // Bright molten-gold leading surge ring
            const peak = Math.max(0, outerPct - 2.2);
            const s0 = Math.max(0, peak - 6.5);
            const s2 = peak + 5.0;
            drawMaskedSprite(
              ctx,
              centerImg,
              centerSpec,
              cw,
              ch,
              cx,
              cy,
              (s0 / 100) * closestSideR,
              (s2 / 100) * closestSideR,
              'surge',
              (peak / 100) * closestSideR,
              Math.sin(cp * Math.PI) * 0.72
            );
          }
        }

        // 2) All Branch Glows (8 on Home, 16 on Cluster)
        const hovered = hoveredRef.current;
        const activeTarget = activeSlotRef.current;
        for (let i = 0; i < branchSpecs.length; i++) {
          const spec = branchSpecs[i];
          const img = spriteImgCache.get(spec.src);
          if (!img || !img.complete || img.naturalWidth === 0) continue;

          const isLit = Boolean(mask[i]);
          const bp = isLit ? chg.branches[i].progress : 0;

          if (!isLit) {
            if (isSettled && (hovered === i || activeTarget === i)) {
              drawFullSprite(ctx, img, spec, cw, ch, 0.28);
            }
          } else if (bp >= 0.999) {
            drawFullSprite(ctx, img, spec, cw, ch, 1);
          } else if (bp > 0.001) {
            const eased = easeInOutQuad(bp);
            const outerPct = branchStartPct + eased * branchSpanPct;
            const innerPct = Math.max(branchStartPct - 5.0, outerPct - 12.5);
            drawMaskedSprite(
              ctx,
              img,
              spec,
              cw,
              ch,
              cx,
              cy,
              (innerPct / 100) * closestSideR,
              (outerPct / 100) * closestSideR,
              'reveal',
              0,
              Math.min(1, bp / 0.1)
            );
            // Leading golden surge wavefront (additive 'lighter' matches screen+brightness with 0 CSS filter cost!)
            const peak = outerPct - 3.2;
            const s0 = Math.max(22.0, peak - 9.5);
            const s2 = peak + 6.0;
            drawMaskedSprite(
              ctx,
              img,
              spec,
              cw,
              ch,
              cx,
              cy,
              (s0 / 100) * closestSideR,
              (s2 / 100) * closestSideR,
              'surge',
              (peak / 100) * closestSideR,
              Math.sin(bp * Math.PI) * 0.76
            );
          }
        }

        return anyActive;
      },
      [
        alwaysLightCenter,
        branchSpanPct,
        branchSpecs,
        branchStartPct,
        centerMaxPct,
        centerSpec,
        centerXPct,
        centerYPct,
        drawFullSprite,
        drawMaskedSprite,
      ]
    );

    const wakeLoop = useCallback(() => {
      if (pausedRef.current || rafIdRef.current) return;
      const step = (now: number) => {
        if (pausedRef.current) {
          rafIdRef.current = 0;
          return;
        }
        const stillActive = renderFrame(now);
        if (stillActive) {
          rafIdRef.current = window.requestAnimationFrame(step);
        } else {
          rafIdRef.current = 0;
        }
      };
      rafIdRef.current = window.requestAnimationFrame(step);
    }, [renderFrame]);

    // Preload center + branch cropped WebP sprites and redraw cleanly as each finishes decoding
    useEffect(() => {
      let alive = true;
      const allSpecs = [centerSpec, ...branchSpecs];
      for (const s of allSpecs) {
        if (!spriteImgCache.has(s.src)) {
          loadGlowImage(s.src).then((img) => {
            if (alive && img && !pausedRef.current) wakeLoop();
          });
        }
      }
      return () => {
        alive = false;
      };
    }, [centerSpec, branchSpecs, wakeLoop]);

    // Sync paused prop
    useEffect(() => {
      pausedRef.current = paused;
      if (paused) {
        if (rafIdRef.current) {
          window.cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = 0;
        }
      } else {
        wakeLoop();
      }
    }, [paused, wakeLoop]);

    // Sync litMask / settled / hover / activeSlot changes into the demand-driven compositor
    useEffect(() => {
      const prevLit = prevLitMaskRef.current;
      const chg = chargeRef.current;
      const now = performance.now();
      const anyLitNow = litMask.some(Boolean);

      if (!alwaysLightCenter && !anyLitNow) {
        chg.center.progress = 0;
        chg.center.active = false;
      }

      let newlyLitOrdinal = 0;
      for (let i = 0; i < branchSpecs.length; i++) {
        const b = chg.branches[i];
        if (!litMask[i]) {
          b.progress = 0;
          b.active = false;
        } else if (!prevLit[i] && settled && !b.active && b.progress === 0) {
          const needsCenterWake = chg.center.progress < 0.99 && !chg.center.active;
          if (needsCenterWake) {
            chg.center.progress = 0;
            chg.center.active = true;
            chg.center.startTime = now + 40;
            chg.center.duration = 440;
          }
          b.progress = 0;
          b.active = true;
          b.startTime = now + (needsCenterWake ? 240 : 60) + newlyLitOrdinal * 50;
          b.duration = 1180;
          newlyLitOrdinal++;
        }
      }

      litMaskRef.current = litMask;
      prevLitMaskRef.current = litMask.map(Boolean);
      settledRef.current = settled;
      hoveredRef.current = hoveredSlot;
      activeSlotRef.current = activeSlot;

      wakeLoop();
    }, [alwaysLightCenter, activeSlot, branchSpecs.length, hoveredSlot, litMask, settled, wakeLoop]);

    useImperativeHandle(
      ref,
      () => ({
        triggerSettledSweep() {
          const chg = chargeRef.current;
          const mask = litMaskRef.current;
          const anyLit = mask.some(Boolean);
          const now = performance.now();
          settledRef.current = true;

          if (alwaysLightCenter || anyLit) {
            chg.center.progress = 0;
            chg.center.active = true;
            chg.center.startTime = now + 85;
            chg.center.duration = 500;
          }

          let litOrdinal = 0;
          for (let i = 0; i < chg.branches.length; i++) {
            const b = chg.branches[i];
            if (mask[i]) {
              b.progress = 0;
              b.active = true;
              b.startTime = now + 300 + litOrdinal * 42;
              b.duration = 1160;
              litOrdinal++;
            } else {
              b.progress = 0;
              b.active = false;
            }
          }
          wakeLoop();
        },
        triggerBranchIgnition(slotIdx: number, forceCenterPulse = false) {
          const chg = chargeRef.current;
          const b = chg.branches[slotIdx];
          if (!b) return;
          const now = performance.now();
          settledRef.current = true;

          const needsCenterWake =
            forceCenterPulse || (chg.center.progress < 0.99 && !chg.center.active);
          if (needsCenterWake) {
            chg.center.progress = forceCenterPulse ? 0.02 : 0;
            chg.center.active = true;
            chg.center.startTime = now + 25;
            chg.center.duration = 430;
          }
          b.progress = 0;
          b.active = true;
          b.startTime = now + (needsCenterWake ? 200 : 60);
          b.duration = 1180;
          wakeLoop();
        },
        resetAll() {
          const chg = chargeRef.current;
          settledRef.current = false;
          chg.center.progress = 0;
          chg.center.active = false;
          for (let i = 0; i < chg.branches.length; i++) {
            chg.branches[i].progress = 0;
            chg.branches[i].active = false;
          }
          wakeLoop();
        },
      }),
      [alwaysLightCenter, wakeLoop]
    );

    // Cleanup rAF on unmount
    useEffect(() => {
      return () => {
        if (rafIdRef.current) {
          window.cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = 0;
        }
      };
    }, []);

    return (
      <canvas
        ref={canvasRef}
        width={perf.glowCanvasWidth}
        height={perf.glowCanvasHeight}
        aria-hidden="true"
        className={className}
      />
    );
  }
);

BranchGlowCanvas.displayName = 'BranchGlowCanvas';
export default BranchGlowCanvas;
