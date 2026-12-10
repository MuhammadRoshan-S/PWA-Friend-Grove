import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { LanternHubMode } from '../types';
import {
  LANTERN_SPIN_SPRITE_META,
  LANTERN_SPIN_SPRITE_SRC,
} from '../data/wishes';

export interface LanternModeSpec {
  id: LanternHubMode;
  label: string;
  shortLabel: string;
  tagline: string;
}

export const LANTERN_MODES: readonly LanternModeSpec[] = [
  { id: 'circle', label: 'My Circle', shortLabel: 'Circle', tagline: '8 Inner Friends' },
  { id: 'wish_tree', label: 'Wish Tree', shortLabel: 'Wishes', tagline: 'Voice Wishes & Reels' },
  { id: 'gifting', label: 'Gifting', shortLabel: 'Gifting', tagline: 'All-India Gifts' },
  { id: 'timeline', label: 'Timeline', shortLabel: 'Timeline', tagline: 'Saved Memories' },
  { id: 'capsule', label: 'Capsule', shortLabel: 'Capsule', tagline: 'Future Vault' },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', tagline: 'Privacy & Passes' },
] as const;

export interface LanternHubDockProps {
  activeMode: LanternHubMode;
  onSelectMode: (mode: LanternHubMode) => void;
  wishCount: number;
  visible: boolean;
}

let cachedLanternSprite: HTMLImageElement | null = null;
let cachedLanternPromise: Promise<HTMLImageElement> | null = null;

export function preloadLanternSprite(): Promise<HTMLImageElement> {
  if (
    cachedLanternSprite &&
    cachedLanternSprite.complete &&
    cachedLanternSprite.naturalWidth > 0
  ) {
    return Promise.resolve(cachedLanternSprite);
  }
  if (!cachedLanternPromise) {
    cachedLanternPromise = new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        cachedLanternSprite = img;
        resolve(img);
      };
      img.onerror = reject;
      img.src = LANTERN_SPIN_SPRITE_SRC;
    });
  }
  return cachedLanternPromise;
}

function haptic(ms: number) {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(ms);
    } catch {
      // ignore unsupported devices
    }
  }
}

// Exact Bezier-calibrated curved arc layout for the 6 mode labels right above path M 16 108 Q 180 4 344 108
const ARC_POSITIONS = [
  { xPct: 11.7, yPx: 72, rotDeg: -25, t: 0.08 },
  { xPct: 27.2, yPx: 48, rotDeg: -15, t: 0.25 },
  { xPct: 42.2, yPx: 37, rotDeg: -5,  t: 0.415 },
  { xPct: 57.8, yPx: 37, rotDeg: 5,   t: 0.585 },
  { xPct: 72.8, yPx: 48, rotDeg: 15,  t: 0.75 },
  { xPct: 88.3, yPx: 72, rotDeg: 25,  t: 0.92 },
] as const;

function arcPointAt(t: number): { x: number; y: number } {
  const mt = 1 - t;
  return {
    x: mt * mt * 16 + 2 * mt * t * 180 + t * t * 344,
    y: mt * mt * 108 + 2 * mt * t * 4 + t * t * 108,
  };
}

/**
 * Bottom-Center Swipeable & Press-and-Hold 3D Heritage Lantern Hub.
 * - Uses our Blender 24-frame 360° transparent RGBA turntable sprite (0 KB WebGL cost!).
 * - QUICK SWIPE RIGHT -> LEFT: rotates our 3D lamp smoothly and advances to the NEXT page on the right
 *   (My Circle -> Wish Tree -> Timeline -> Capsule -> Settings).
 * - QUICK SWIPE LEFT -> RIGHT: rotates the lamp back to the PREVIOUS page on the left.
 * - PRESS & HOLD (220ms+): blurs the entire background, lifts our 3D Heritage Lantern with golden
 *   embers & light ribbon, and blooms the curved golden semi-circular mode arc above it. Sliding
 *   your finger left/right while holding rotates the 3D lamp and switches pages live along the arc!
 */
export const LanternHubDock: React.FC<LanternHubDockProps> = ({
  activeMode,
  onSelectMode,
  wishCount,
  visible,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const spriteImgRef = useRef<HTMLImageElement | null>(cachedLanternSprite);

  const frameFloatRef = useRef(0);
  const spinAnimRef = useRef<{
    active: boolean;
    from: number;
    to: number;
    start: number;
    duration: number;
  }>({ active: false, from: 0, to: 0, start: 0, duration: 440 });
  const spinRafRef = useRef<number>(0);
  const wakeSpinRef = useRef<() => void>(() => {});

  const holdTimerRef = useRef<number | null>(null);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    startTime: number;
    baseFrame: number;
    holdMode: boolean;
    holdStartX: number;
    holdBaseIndex: number;
    lastCommittedIndex: number;
    movedBeforeHold: boolean;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    startTime: 0,
    baseFrame: 0,
    holdMode: false,
    holdStartX: 0,
    holdBaseIndex: 0,
    lastCommittedIndex: 0,
    movedBeforeHold: false,
  });

  const [isDragging, setIsDragging] = useState(false);
  const [holdDialOpen, setHoldDialOpen] = useState(false);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [hasInteracted, setHasInteracted] = useState(false);

  const activeIndex = Math.max(
    0,
    LANTERN_MODES.findIndex((m) => m.id === activeMode)
  );
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;

  const currentSpec = LANTERN_MODES[activeIndex];

  const SWIPE_COMMIT_PX = 28;
  const HOLD_STEP_PX = 48; // Finger travel per page while scrubbing inside Press & Hold dial

  // Right -> Left (-dx) advances forward to the right (+1: Circle -> Wish Tree -> Timeline -> Capsule -> Settings)
  // Left -> Right (+dx) goes backward to the left (-1)
  const quickPreviewStep =
    !holdDialOpen && isDragging
      ? dragOffsetX <= -SWIPE_COMMIT_PX
        ? 1
        : dragOffsetX >= SWIPE_COMMIT_PX
        ? -1
        : 0
      : 0;
  const previewIndex =
    (activeIndex + quickPreviewStep + LANTERN_MODES.length) % LANTERN_MODES.length;
  const previewSpec = LANTERN_MODES[previewIndex];

  const drawFrame = useCallback((frameFloat: number) => {
    const canvas = canvasRef.current;
    const img = spriteImgRef.current;
    if (!canvas || !img || !img.complete || img.naturalWidth === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { frames, cols, tileW, tileH } = LANTERN_SPIN_SPRITE_META;
    const idx = ((Math.round(frameFloat) % frames) + frames) % frames;
    const col = idx % cols;
    const row = Math.floor(idx / cols);

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      img,
      col * tileW,
      row * tileH,
      tileW,
      tileH,
      0,
      0,
      canvas.width,
      canvas.height
    );
  }, []);

  // Load 24-frame Blender sprite once dock becomes visible
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    preloadLanternSprite()
      .then((img) => {
        if (!alive) return;
        spriteImgRef.current = img;
        drawFrame(frameFloatRef.current);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [visible, drawFrame]);

  // Demand-driven RAF turntable momentum animation (0% idle CPU when resting!)
  const triggerSpinBurst = useCallback(
    (direction: 1 | -1, minFrames = 24) => {
      const startFrame = frameFloatRef.current;
      const rawTarget = startFrame + direction * minFrames;
      const cleanTarget =
        direction > 0
          ? Math.ceil(rawTarget / 24) * 24
          : Math.floor(rawTarget / 24) * 24;
      spinAnimRef.current = {
        active: true,
        from: startFrame,
        to: cleanTarget,
        start: performance.now(),
        duration: 460,
      };
      wakeSpinRef.current();
    },
    []
  );

  useEffect(() => {
    const tick = (now: number) => {
      spinRafRef.current = 0;
      const anim = spinAnimRef.current;
      if (anim.active && !dragRef.current.active) {
        const raw = Math.min(1, (now - anim.start) / anim.duration);
        const eased = 1 - Math.pow(1 - raw, 3);
        const f = anim.from + (anim.to - anim.from) * eased;
        frameFloatRef.current = f;
        drawFrame(f);
        if (raw >= 1) {
          anim.active = false;
          frameFloatRef.current = Math.round(f / 24) * 24;
          drawFrame(frameFloatRef.current);
          return;
        }
        spinRafRef.current = window.requestAnimationFrame(tick);
      }
    };

    wakeSpinRef.current = () => {
      if (spinRafRef.current === 0 && spinAnimRef.current.active) {
        spinRafRef.current = window.requestAnimationFrame(tick);
      }
    };

    if (!visible && spinRafRef.current !== 0) {
      window.cancelAnimationFrame(spinRafRef.current);
      spinRafRef.current = 0;
    }

    return () => {
      if (spinRafRef.current !== 0) {
        window.cancelAnimationFrame(spinRafRef.current);
        spinRafRef.current = 0;
      }
    };
  }, [visible, drawFrame]);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current);
      }
    };
  }, []);

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const commitModeStep = useCallback(
    (step: 1 | -1) => {
      const nextIdx =
        (activeIndexRef.current + step + LANTERN_MODES.length) %
        LANTERN_MODES.length;
      setHasInteracted(true);
      // Spin in the exact direction of the finger flick (right->left = -1 for step +1, left->right = +1 for step -1)
      triggerSpinBurst((-step) as 1 | -1, 24);
      haptic(12);
      onSelectMode(LANTERN_MODES[nextIdx].id);
    },
    [onSelectMode, triggerSpinBurst]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    spinAnimRef.current.active = false;
    clearHoldTimer();

    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      startTime: performance.now(),
      baseFrame: frameFloatRef.current,
      holdMode: false,
      holdStartX: e.clientX,
      holdBaseIndex: activeIndexRef.current,
      lastCommittedIndex: activeIndexRef.current,
      movedBeforeHold: false,
    };

    setIsDragging(true);
    setDragOffsetX(0);

    // Press & Hold detection (220ms): blur background & bloom curved golden radial dial!
    holdTimerRef.current = window.setTimeout(() => {
      const d = dragRef.current;
      if (!d.active || d.movedBeforeHold) return;
      d.holdMode = true;
      d.holdStartX = d.lastX;
      d.holdBaseIndex = activeIndexRef.current;
      d.lastCommittedIndex = activeIndexRef.current;
      setHasInteracted(true);
      setHoldDialOpen(true);
      haptic(16);
    }, 220);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    d.lastX = e.clientX;
    const dx = e.clientX - d.startX;

    // If user starts a crisp swipe before 220ms, treat as quick swipe (cancel hold dial)
    if (!d.holdMode && Math.abs(dx) > 12) {
      d.movedBeforeHold = true;
      clearHoldTimer();
    }

    // Rotate our Blender 3D Heritage Lantern 1:1 with finger movement (+dx rotates cleanly forward!)
    const nextFrame = d.baseFrame + dx * 0.28;
    frameFloatRef.current = nextFrame;
    drawFrame(nextFrame);

    if (d.holdMode) {
      // PRESS & HOLD SCRUB MODE: moving finger left/right scrubs pages LIVE behind the blur!
      const holdDx = e.clientX - d.holdStartX;
      setDragOffsetX(Math.max(-90, Math.min(90, holdDx)));

      const stepDelta = Math.round(holdDx / HOLD_STEP_PX);
      const targetIdx = Math.max(
        0,
        Math.min(LANTERN_MODES.length - 1, d.holdBaseIndex + stepDelta)
      );

      if (targetIdx !== d.lastCommittedIndex) {
        d.lastCommittedIndex = targetIdx;
        haptic(9);
        onSelectMode(LANTERN_MODES[targetIdx].id);
      }
    } else {
      setDragOffsetX(Math.max(-72, Math.min(72, dx)));
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    clearHoldTimer();

    try {
      (e.currentTarget as HTMLDivElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    const dx = e.clientX - d.startX;
    const elapsed = Math.max(16, performance.now() - d.startTime);
    const velocity = dx / elapsed; // px/ms
    const wasHoldMode = d.holdMode;

    d.active = false;
    d.holdMode = false;
    setIsDragging(false);
    setDragOffsetX(0);

    if (wasHoldMode) {
      // Releasing from Press & Hold dial settles cleanly onto the live-selected page!
      setHoldDialOpen(false);
      const cur = frameFloatRef.current;
      const target = Math.round(cur / 24) * 24;
      spinAnimRef.current = {
        active: true,
        from: cur,
        to: target,
        start: performance.now(),
        duration: 320,
      };
      wakeSpinRef.current();
      return;
    }

    // QUICK SWIPE:
    // Right -> Left (dx <= -28px or fast flick left) = advance to NEXT page on the right (Circle -> Wish Tree -> Timeline...)
    // Left -> Right (dx >= +28px or fast flick right) = go back to PREVIOUS page on the left
    if (dx <= -SWIPE_COMMIT_PX || velocity <= -0.32) {
      commitModeStep(1);
    } else if (dx >= SWIPE_COMMIT_PX || velocity >= 0.32) {
      commitModeStep(-1);
    } else {
      // Short tap: gentle celebratory 3D spin settle back to front face
      const cur = frameFloatRef.current;
      const target = Math.round(cur / 24) * 24;
      spinAnimRef.current = {
        active: true,
        from: cur,
        to: target,
        start: performance.now(),
        duration: 280,
      };
      wakeSpinRef.current();
    }
  };

  const clampedTilt = Math.max(-14, Math.min(14, dragOffsetX * 0.16));
  const clampedShiftX = Math.max(-24, Math.min(24, dragOffsetX * 0.28));

  return (
    <>
      {/* SOFT SHALLOW-DOF BLURRED BACKDROP (keeps background page clearly visible while gently blurred!) */}
      <div
        aria-hidden={!holdDialOpen}
        className={`absolute inset-0 z-30 transition-all duration-300 ${
          holdDialOpen
            ? 'opacity-100 pointer-events-auto'
            : 'opacity-0 pointer-events-none'
        }`}
        style={{
          background:
            'linear-gradient(180deg, rgba(10, 13, 13, 0.18) 0%, rgba(10, 13, 13, 0.28) 54%, rgba(10, 13, 13, 0.66) 82%, rgba(8, 10, 10, 0.82) 100%)',
          backdropFilter: holdDialOpen ? 'blur(4.5px)' : 'blur(0px)',
          WebkitBackdropFilter: holdDialOpen ? 'blur(4.5px)' : 'blur(0px)',
        }}
      />

      {/* BOTTOM-CENTER 3D HERITAGE LANTERN HUB & CURVED GOLDEN RADIAL DIAL */}
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-0 z-40 flex flex-col items-center pb-[max(0.45rem,env(safe-area-inset-bottom))] transition-all duration-500 ${
          visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'
        }`}
        aria-hidden={!visible}
      >
        {/* CURVED GOLDEN SEMI-CIRCULAR MODE ARC (blooms cleanly above our 3D Lantern on Press & Hold!) */}
        <div
          className={`relative w-full max-w-[380px] transition-all duration-300 ease-out ${
            holdDialOpen
              ? 'h-[118px] opacity-100 scale-100 translate-y-0 mb-1'
              : 'h-0 opacity-0 scale-90 translate-y-6 overflow-hidden mb-0'
          }`}
        >
          {/* Luminous Curved Gold Arc SVG + Apex Pointer Triangle */}
          <svg
            viewBox="0 0 360 120"
            className="pointer-events-none absolute inset-0 w-full h-full overflow-visible"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="fgHoldArcGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="rgba(214,177,94,0.05)" />
                <stop offset="22%" stopColor="rgba(236,196,104,0.65)" />
                <stop offset="50%" stopColor="rgba(255,233,166,1)" />
                <stop offset="78%" stopColor="rgba(236,196,104,0.65)" />
                <stop offset="100%" stopColor="rgba(214,177,94,0.05)" />
              </linearGradient>
              <filter id="fgArcGlow" x="-15%" y="-30%" width="130%" height="160%">
                <feGaussianBlur stdDeviation="2.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Curved Golden Rim Line */}
            <path
              d="M 16 108 Q 180 4 344 108"
              fill="none"
              stroke="url(#fgHoldArcGrad)"
              strokeWidth="1.7"
              filter="url(#fgArcGlow)"
            />

            {/* Subtle Gold Tick Dots along the arc */}
            {ARC_POSITIONS.map((pos, i) => {
              const pt = arcPointAt(pos.t);
              const isSel = i === activeIndex;
              return (
                <circle
                  key={i}
                  cx={pt.x}
                  cy={pt.y}
                  r={isSel ? '2.6' : '1.5'}
                  fill={isSel ? '#FFE8A3' : 'rgba(255,226,148,0.55)'}
                />
              );
            })}

            {/* Gliding Golden Pointer Triangle pointing directly at the active page along the curve */}
            {(() => {
              const activeArc = ARC_POSITIONS[activeIndex] ?? ARC_POSITIONS[2];
              const pt = arcPointAt(activeArc.t);
              return (
                <g
                  transform={`translate(${pt.x.toFixed(1)}, ${(pt.y + 8).toFixed(1)}) rotate(${activeArc.rotDeg})`}
                  style={{ transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' }}
                >
                  <polygon
                    points="0,-5 -4.5,3 4.5,3"
                    fill="#FFE59C"
                    filter="url(#fgArcGlow)"
                  />
                </g>
              );
            })()}
          </svg>

          {/* 6 Mode Labels Positioned Along the Golden Semi-Circle Curve */}
          {LANTERN_MODES.map((m, idx) => {
            const pos = ARC_POSITIONS[idx];
            const isSelected = m.id === activeMode;
            return (
              <div
                key={m.id}
                style={{
                  left: `${pos.xPct}%`,
                  top: `${pos.yPx}px`,
                  transform: `translate(-50%, -50%) rotate(${pos.rotDeg}deg) scale(${
                    isSelected ? 1.06 : 0.92
                  })`,
                }}
                className="pointer-events-none absolute transition-all duration-200 whitespace-nowrap"
              >
                {isSelected ? (
                  <span className="inline-block px-2.5 py-1 rounded-full bg-gradient-to-b from-[#FFE59C] via-[#E5BE63] to-[#C29335] text-[#141007] text-[9.5px] font-bold uppercase tracking-[0.1em] shadow-[0_0_22px_rgba(245,190,78,0.78),0_4px_12px_rgba(0,0,0,0.65)]">
                    {m.shortLabel}
                  </span>
                ) : (
                  <span className="inline-block px-1 py-0.5 text-[9.5px] font-medium tracking-[0.03em] text-[#D7CEB7]/85 drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
                    {m.shortLabel}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* OUR BLENDER 3D HERITAGE LANTERN (Swipe Right->Left = Next Page | Press & Hold = Blurred Radial Scrub!) */}
        <div
          role="slider"
          tabIndex={0}
          aria-label={`3D Heritage Lantern — current page: ${currentSpec.label}. Swipe right to left to go to the next page on the right, or press and hold to scrub all pages.`}
          aria-valuemin={0}
          aria-valuemax={LANTERN_MODES.length - 1}
          aria-valuenow={activeIndex}
          aria-valuetext={currentSpec.label}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') commitModeStep(1);
            if (e.key === 'ArrowLeft') commitModeStep(-1);
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          style={{
            touchAction: 'none',
            WebkitTouchCallout: 'none',
            WebkitUserSelect: 'none',
          }}
          className={`relative flex items-center justify-center select-none cursor-grab active:cursor-grabbing focus-visible:outline-none transition-all duration-300 ${
            visible ? 'pointer-events-auto' : 'pointer-events-none'
          } ${holdDialOpen ? 'w-[120px] h-[142px] -mt-2 mb-2' : 'w-[86px] h-[90px]'}`}
        >
          {/* Subtle Ground Shadow & Soft Warm Amber Reflection under the base only */}
          <div
            aria-hidden="true"
            className="fg-lantern-breathe pointer-events-none absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full blur-md transition-all duration-300"
            style={{
              width: holdDialOpen ? '108px' : '72px',
              height: holdDialOpen ? '28px' : '20px',
              background:
                'radial-gradient(ellipse at center, rgba(240,188,82,0.36) 0%, rgba(214,158,64,0.12) 55%, rgba(0,0,0,0) 78%)',
            }}
          />

          {/* 3x Retina Blender 24-Frame Turntable Canvas (OUR Heritage Tree-of-Life Lantern!) */}
          <canvas
            ref={canvasRef}
            width={LANTERN_SPIN_SPRITE_META.tileW}
            height={LANTERN_SPIN_SPRITE_META.tileH}
            className={`relative z-10 object-contain pointer-events-none transition-all duration-200 ease-out ${
              holdDialOpen ? 'w-[104px] h-[132px]' : 'w-[68px] h-[86px]'
            }`}
            style={{
              transform: `translate3d(${clampedShiftX.toFixed(1)}px, ${
                holdDialOpen ? '-6px' : isDragging ? '-3px' : '0px'
              }, 0) rotate(${clampedTilt.toFixed(1)}deg) scale(${
                holdDialOpen ? 1.04 : isDragging ? 1.08 : 1
              })`,
              filter: holdDialOpen
                ? 'drop-shadow(0 10px 18px rgba(0,0,0,0.88))'
                : 'drop-shadow(0 6px 12px rgba(0,0,0,0.85))',
            }}
          />

          {/* Subtle golden Wish count spark badge when resting on My Circle */}
          {!holdDialOpen && activeMode === 'circle' && wishCount > 0 && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1 right-2 z-20 min-w-[16px] h-[16px] px-1 rounded-full bg-gradient-to-b from-[#FFE08A] to-[#C89432] text-[#141007] font-bold text-[8.5px] flex items-center justify-center shadow-[0_0_10px_rgba(245,186,74,0.85)] ring-2 ring-[#141818]"
            >
              {wishCount}
            </span>
          )}
        </div>

        {/* Bottom Status Caption: Clean Hold Prompt during Press & Hold, or Minimal Mode Pill when Resting */}
        {holdDialOpen ? (
          <div className="mt-1 mb-1 text-[10px] font-mono uppercase tracking-[0.2em] text-[#E6C574]/95 drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]">
            SWIPE LAMP TO SWITCH MODE
          </div>
        ) : (
          <>
            <div
              className={`mt-0.5 px-3 py-0.5 rounded-full bg-[#131717]/90 border backdrop-blur-md flex items-center gap-1.5 shadow-[0_6px_16px_rgba(0,0,0,0.85)] transition-all ${
                isDragging && quickPreviewStep !== 0
                  ? 'border-[#FFE08A] text-[#FFE59C] scale-105'
                  : 'border-[#D6B15E]/40 text-[#F4F1EA]'
              }`}
            >
              <span className="text-[9px] font-mono uppercase tracking-[0.16em] text-[#E6C574] font-semibold">
                {isDragging && quickPreviewStep !== 0
                  ? `→ ${previewSpec.label}`
                  : currentSpec.label}
              </span>
              {!hasInteracted && !isDragging && activeMode === 'circle' && (
                <span className="text-[8px] font-mono uppercase tracking-[0.09em] text-[#9AA6A1] border-l border-white/15 pl-1.5">
                  SWIPE · HOLD
                </span>
              )}
            </div>

            <div className="mt-1 flex items-center gap-1" aria-hidden="true">
              {LANTERN_MODES.map((m, idx) => {
                const active = isDragging ? idx === previewIndex : m.id === activeMode;
                return (
                  <span
                    key={m.id}
                    className={`h-1 rounded-full transition-all duration-300 ${
                      active
                        ? 'w-3.5 bg-[#E6C574] shadow-[0_0_6px_rgba(230,197,116,0.75)]'
                        : 'w-1 bg-white/25'
                    }`}
                  />
                );
              })}
            </div>
          </>
        )}
      </div>
    </>
  );
};

export default LanternHubDock;
