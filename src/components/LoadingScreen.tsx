import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getDevicePerfProfile } from '../lib/perfTier';

export const LOADING_MEDALLION_SRC = '/assets/loading-medallion.webp?v=1';

// Exact pixel-locked placement matching public/assets/poster-frame0.jpg (720x1280):
// Crop was [104..616] x [364..876] -> center=(50.00%, 48.4375%), boxWidth=512/720=71.111%
const FRAME0_CX_PCT = 50.0;
const FRAME0_CY_PCT = 48.4375;
const FRAME0_BOX_W_PCT = (512 / 720) * 100;
const MEDALLION_RADIUS_NORM = 247 / 512; // exact outer brass rim radius inside 512x512 sprite

export interface LoadingScreenProps {
  /** Real loading progress in [0..1] (IndexedDB + poster + opening video chunks) */
  progress: number;
  /** True once minimum essential assets are ready and loading may complete to 100% */
  ready: boolean;
  /** Called right after the 100% smooth dissolve finishes so parent can unmount cleanly */
  onComplete: () => void;
}

interface EmberParticle {
  x: number; // 0..1 across medallion width
  yOffset: number; // vertical distance above wave
  speed: number;
  size: number;
  phase: number;
  alpha: number;
}

/**
 * Friend Grove Bottom-to-Top Translucent Glowing Medallion Loading Screen.
 * - Uses ONE lightweight 2D <canvas> (360x360 on low/mid Android, 512x512 on flagship/desktop)
 *   for locked 60-120 FPS with zero animated CSS mask/filter overhead.
 * - Renders a delicate smoked-glass translucent ghost medallion that fills upward from the
 *   bottom roots (0%) to the crown (100%) with a softly undulating molten-gold meniscus wave
 *   and drifting warm golden embers.
 * - Pixel-locked (0px shift!) to poster-frame0.jpg so at 100% it dissolves seamlessly straight
 *   into the opening screen ("PRESS ANYWHERE").
 */
export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  progress,
  ready,
  onComplete,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const frameBoxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pctSpanRef = useRef<HTMLSpanElement | null>(null);

  const progressRef = useRef(Math.max(0, Math.min(1, progress)));
  const readyRef = useRef(ready);
  const onCompleteRef = useRef(onComplete);

  progressRef.current = Math.max(0, Math.min(1, progress));
  readyRef.current = ready;
  onCompleteRef.current = onComplete;

  const [exiting, setExiting] = useState(false);

  const perf = getDevicePerfProfile();
  const canvasDim = perf.tier === 'high' && !perf.isMobile ? 512 : 384;

  // Keep medallion wrapper 100% pixel-aligned with SplashScreen's 720x1280 object-contain box (0px handoff shift!)
  useLayoutEffect(() => {
    const root = rootRef.current;
    const box = frameBoxRef.current;
    if (!root || !box) return;

    const syncContainBox = () => {
      const sw = root.clientWidth;
      const sh = root.clientHeight;
      if (sw <= 0 || sh <= 0) return;
      const scale = Math.min(sw / 720, sh / 1280);
      box.style.width = `${(720 * scale).toFixed(1)}px`;
      box.style.height = `${(1280 * scale).toFixed(1)}px`;
    };

    syncContainBox();
    const ro = new ResizeObserver(syncContainBox);
    ro.observe(root);
    return () => ro.disconnect();
  }, []);

  // Single-canvas 60fps bottom-to-top translucent glowing medallion animation
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;
    let rafId = 0;
    let finishTriggered = false;
    let exitTimer: number | null = null;

    // Load exact Frame 0 transparent medallion sprite
    const img = new Image();
    img.decoding = 'async';
    let imgReady = false;
    img.onload = () => {
      imgReady = true;
    };
    img.src = LOADING_MEDALLION_SRC;
    if (img.complete && img.naturalWidth > 0) {
      imgReady = true;
    }

    // Pre-seeded floating golden dust embers drifting gently upward off the rising light wave
    const embers: EmberParticle[] = Array.from({ length: 12 }, (_, i) => ({
      x: 0.16 + ((i * 0.064 + 0.03) % 0.68),
      yOffset: (i * 19) % 72,
      speed: 14 + (i % 5) * 6,
      size: 1.1 + (i % 3) * 0.65,
      phase: i * 1.37,
      alpha: 0.45 + (i % 4) * 0.14,
    }));

    const mountTs = performance.now();
    let lastNow = mountTs;
    let visualP = 0.02;
    let lastPctText = -1;
    let settleGlowFade = 1.0;

    // Minimum graceful awakening duration (~1.25s on instant cache loads) so the bottom->up glow always feels lush
    const MIN_AWAKE_MS = 1250;
    // Safety ceiling (4.5s) so slow networks never stall on loading
    const MAX_WAIT_MS = 4500;

    const W = canvas.width;
    const H = canvas.height;
    const cx = W * 0.5;
    const cy = H * 0.5;
    const outerR = W * MEDALLION_RADIUS_NORM;
    // Vertical bounds of the actual circular medallion inside the square canvas
    const topEdgeY = cy - outerR;
    const botEdgeY = cy + outerR;
    const spanY = botEdgeY - topEdgeY;

    const draw = (now: number) => {
      if (cancelled) return;
      const dt = Math.min(0.05, Math.max(0.004, (now - lastNow) / 1000));
      lastNow = now;
      const elapsedMs = now - mountTs;
      const t = elapsedMs * 0.001;

      // Compute smooth target progress combining real preload progress + graceful minimum sweep
      const canFinish =
        (readyRef.current && elapsedMs >= MIN_AWAKE_MS) || elapsedMs >= MAX_WAIT_MS;
      const timeCap = Math.min(0.96, (elapsedMs / MIN_AWAKE_MS) * 0.96);
      const rawTarget = canFinish
        ? 1.0
        : Math.min(timeCap, Math.max(0.08, progressRef.current * 0.96));

      // Smooth spring-free exponential chase toward target
      const followRate = canFinish ? 7.5 : 4.8;
      visualP += (rawTarget - visualP) * (1 - Math.exp(-followRate * dt));
      if (canFinish && visualP > 0.994) visualP = 1.0;

      const pctInt = Math.min(100, Math.max(0, Math.round(visualP * 100)));
      if (pctInt !== lastPctText && pctSpanRef.current) {
        lastPctText = pctInt;
        pctSpanRef.current.textContent = `${pctInt}%`;
      }

      // Gently fade the bright horizontal wave crest out as it crosses 92%..100% into Frame 0
      if (visualP > 0.9) {
        settleGlowFade = Math.max(0, 1 - (visualP - 0.9) / 0.1);
      } else {
        settleGlowFade = 1;
      }

      ctx.clearRect(0, 0, W, H);

      if (imgReady) {
        // 1) UNLOADED UPPER LAYER: Transparent smoked-glass ghost silhouette of the exact medallion
        ctx.save();
        ctx.globalAlpha = 0.36;
        ctx.drawImage(img, 0, 0, W, H);
        // Cool charcoal smoked-glass veil so the unloaded upper half reads as translucent frosted glass
        ctx.globalCompositeOperation = 'source-atop';
        ctx.globalAlpha = 0.38;
        ctx.fillStyle = '#141B1B';
        ctx.fillRect(0, 0, W, H);
        ctx.restore();

        // Compute undulating horizontal meniscus wave height from bottom roots -> top crown
        const baseWaveY = botEdgeY - visualP * spanY;
        const waveAmp = spanY * 0.022 * Math.sin(Math.min(1, visualP) * Math.PI);
        const waveYAt = (x: number) => {
          const nx = (x - cx) / outerR; // -1..1
          return (
            baseWaveY +
            Math.sin(nx * 2.55 - t * 2.6) * waveAmp +
            Math.cos(nx * 4.1 + t * 1.7) * (waveAmp * 0.35)
          );
        };

        // 2) LOADED LOWER LAYER: Full radiant brushed-brass & emerald medallion rising bottom -> top!
        ctx.save();
        ctx.beginPath();
        const STEPS = 44;
        ctx.moveTo(0, H);
        for (let i = 0; i <= STEPS; i++) {
          const x = (i / STEPS) * W;
          ctx.lineTo(x, waveYAt(x));
        }
        ctx.lineTo(W, H);
        ctx.closePath();
        ctx.clip();

        // Draw crisp full-brightness photorealistic medallion below wave
        ctx.drawImage(img, 0, 0, W, H);

        // Warm golden inner sunlight glow rising up through roots & inner brass rim (fades to natural Frame 0 at 100%)
        if (settleGlowFade > 0.01 && visualP > 0.03) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, outerR * 0.99, 0, Math.PI * 2);
          ctx.clip();

          // Soft warm molten-gold radiance just beneath the rising wave line
          const glowH = spanY * 0.28;
          const auraGrad = ctx.createLinearGradient(0, baseWaveY - 6, 0, baseWaveY + glowH);
          auraGrad.addColorStop(0, `rgba(255, 224, 134, ${(0.34 * settleGlowFade).toFixed(3)})`);
          auraGrad.addColorStop(0.35, `rgba(232, 178, 66, ${(0.18 * settleGlowFade).toFixed(3)})`);
          auraGrad.addColorStop(1, 'rgba(214, 155, 48, 0)');
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = auraGrad;
          ctx.fillRect(0, baseWaveY - 12, W, glowH + 16);

          // Subtle radiant inner-ring rim highlight matching our concept preview
          const innerRimR = outerR * 0.815;
          ctx.beginPath();
          ctx.arc(cx, cy, innerRimR, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(255, 232, 162, ${(0.38 * settleGlowFade).toFixed(3)})`;
          ctx.lineWidth = Math.max(2, W * 0.008);
          ctx.stroke();

          ctx.restore();
        }
        ctx.restore();

        // 3) LUMINOUS MOLTEN-GOLD HORIZONTAL MENISCUS WAVE FRONTIER (clipped softly near medallion disc!)
        if (visualP > 0.015 && visualP < 0.992 && settleGlowFade > 0.01) {
          ctx.save();
          // Extend just 3% past brass rim for subtle ethereal optical bloom
          ctx.beginPath();
          ctx.arc(cx, cy, outerR * 1.03, 0, Math.PI * 2);
          ctx.clip();

          const buildWavePath = () => {
            ctx.beginPath();
            for (let i = 0; i <= STEPS; i++) {
              const x = (i / STEPS) * W;
              const y = waveYAt(x);
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
          };

          ctx.globalCompositeOperation = 'lighter';
          ctx.lineCap = 'round';

          // Outer warm amber halo pass (cheap, zero CSS blur filter!)
          buildWavePath();
          ctx.strokeStyle = `rgba(245, 182, 62, ${(0.42 * settleGlowFade).toFixed(3)})`;
          ctx.lineWidth = W * 0.024;
          ctx.stroke();

          // Mid champagne gold glow pass
          buildWavePath();
          ctx.strokeStyle = `rgba(255, 218, 122, ${(0.72 * settleGlowFade).toFixed(3)})`;
          ctx.lineWidth = W * 0.01;
          ctx.stroke();

          // Razor-sharp molten white-gold filament core
          buildWavePath();
          ctx.strokeStyle = `rgba(255, 248, 218, ${(0.95 * settleGlowFade).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.5, W * 0.0042);
          ctx.stroke();

          ctx.restore();

          // 4) Delicate golden embers drifting gently upward off the rising wave
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          for (const em of embers) {
            em.yOffset += em.speed * dt;
            if (em.yOffset > 68) {
              em.yOffset = 0;
              em.x = 0.18 + ((em.x + 0.31) % 0.64);
            }
            const ex = em.x * W + Math.sin(t * 2.2 + em.phase) * 3.5;
            const ey = waveYAt(ex) - em.yOffset * (W / 512);
            // Keep sparks inside or very close to the medallion silhouette
            if (Math.hypot(ex - cx, ey - cy) > outerR * 1.08) continue;
            const lifeFade = Math.sin((em.yOffset / 68) * Math.PI);
            const a = em.alpha * lifeFade * settleGlowFade;
            if (a <= 0.02) continue;
            ctx.fillStyle = `rgba(255, 228, 146, ${a.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(ex, ey, em.size * (W / 384), 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }

      // Smoothly dissolve straight into Frame 0 once 100% settled!
      if (canFinish && visualP >= 1.0 && !finishTriggered) {
        finishTriggered = true;
        setExiting(true);
        exitTimer = window.setTimeout(() => {
          if (!cancelled) onCompleteRef.current();
        }, 420);
        return;
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (exitTimer !== null) window.clearTimeout(exitTimer);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      role="status"
      aria-live="polite"
      aria-label="Opening Friend Grove"
      className={`absolute inset-0 z-[100] bg-[#161A1A] text-[#F4F1EA] overflow-hidden select-none flex flex-col justify-between transition-opacity duration-[420ms] ease-out ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Subtle Top-Left Studio Softbox Atmosphere matching poster-frame0.jpg */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 85% 58% at 22% 16%, rgba(255,244,218,0.055) 0%, rgba(22,26,26,0) 64%), radial-gradient(ellipse 65% 44% at 50% 52%, rgba(214,177,94,0.06) 0%, rgba(22,26,26,0) 68%)',
        }}
      />

      {/* Delicate Corner Registration Crosshairs (+) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-5 top-[max(1.25rem,env(safe-area-inset-top))] bottom-[max(1.25rem,env(safe-area-inset-bottom))]"
      >
        <span className="absolute top-0 left-0 text-[13px] font-light text-[#D6B15E]/40 leading-none">+</span>
        <span className="absolute top-0 right-0 text-[13px] font-light text-[#D6B15E]/40 leading-none">+</span>
        <span className="absolute bottom-0 left-0 text-[13px] font-light text-[#D6B15E]/40 leading-none">+</span>
        <span className="absolute bottom-0 right-0 text-[13px] font-light text-[#D6B15E]/40 leading-none">+</span>
      </div>

      {/* Exact 9:16 Object-Contain Frame Box -> 0.0px shift handoff directly onto poster-frame0.jpg! */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div ref={frameBoxRef} className="relative shrink-0">
          <div
            className="absolute aspect-square -translate-x-1/2 -translate-y-1/2"
            style={{
              left: `${FRAME0_CX_PCT}%`,
              top: `${FRAME0_CY_PCT}%`,
              width: `${FRAME0_BOX_W_PCT}%`,
            }}
          >
            <canvas
              ref={canvasRef}
              width={canvasDim}
              height={canvasDim}
              className="w-full h-full block"
            />
          </div>
        </div>
      </div>

      {/* Upper Wordmark */}
      <header className="relative z-10 flex flex-col items-center pt-[max(3.6rem,calc(env(safe-area-inset-top)+2.6rem))] px-6">
        <h1 className="text-[22px] sm:text-[25px] font-medium tracking-[0.28em] text-[#F4F1EA] pl-[0.28em] text-center drop-shadow-[0_2px_12px_rgba(0,0,0,0.6)]">
          FRIEND GROVE
        </h1>
      </header>

      {/* Lower Progress Readout */}
      <footer className="relative z-10 flex flex-col items-center pb-[max(2.75rem,calc(env(safe-area-inset-bottom)+2rem))] px-6 gap-2 text-center">
        <div className="text-[12.5px] font-mono uppercase tracking-[0.22em] text-[#E0BE70] fg-num flex items-center gap-2">
          <span>OPENING YOUR GROVE</span>
          <span className="text-[#D6B15E]/60">·</span>
          <span ref={pctSpanRef} className="min-w-[3.2ch] text-left">
            0%
          </span>
        </div>
        <p className="text-[9.5px] font-mono uppercase tracking-[0.2em] text-[#8A9691]/85">
          PRIVATE · ENCRYPTED ON DEVICE
        </p>
      </footer>
    </div>
  );
};

export default LoadingScreen;
