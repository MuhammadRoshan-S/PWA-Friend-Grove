import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Minus, Plus, RotateCw, RotateCcw, X } from 'lucide-react';

export interface PhotoCropModalProps {
  imageSrc: string;
  title?: string;
  subtitle?: string;
  onCancel: () => void;
  onApply: (croppedDataUrl: string) => void;
}

const VIEWPORT_SIZE = 264; // Exact circular medallion crop diameter in CSS px
const OUTPUT_SIZE = 320; // Crisp Retina JPEG output (~16–24 KB, ideal for 3D coins & sync)
const MIN_ZOOM = 1;
const MAX_ZOOM = 3.5;

interface ImageDims {
  w: number;
  h: number;
}

function getEffectiveDims(dims: ImageDims, rotationDeg: number): ImageDims {
  const normalized = ((rotationDeg % 360) + 360) % 360;
  if (normalized === 90 || normalized === 270) {
    return { w: dims.h, h: dims.w };
  }
  return dims;
}

function clampPan(
  x: number,
  y: number,
  zoom: number,
  dims: ImageDims,
  rotationDeg: number
): { x: number; y: number } {
  const eff = getEffectiveDims(dims, rotationDeg);
  if (eff.w <= 0 || eff.h <= 0) return { x: 0, y: 0 };
  const baseScale = Math.max(VIEWPORT_SIZE / eff.w, VIEWPORT_SIZE / eff.h);
  const drawW = eff.w * baseScale * zoom;
  const drawH = eff.h * baseScale * zoom;
  const maxX = Math.max(0, (drawW - VIEWPORT_SIZE) / 2);
  const maxY = Math.max(0, (drawH - VIEWPORT_SIZE) / 2);
  return {
    x: Math.max(-maxX, Math.min(maxX, x)),
    y: Math.max(-maxY, Math.min(maxY, y)),
  };
}

/**
 * Touch-friendly circular medallion photo cropper:
 * - 1-finger drag to reposition portrait inside the brass bezel
 * - 2-finger pinch-to-zoom + brushed-gold slider (1.0x–3.5x)
 * - 90° rotate & reset controls
 * - Live 3D brass medallion ring preview so the saved portrait matches 1:1!
 */
export const PhotoCropModal: React.FC<PhotoCropModalProps> = ({
  imageSrc,
  title = 'Crop Portrait',
  subtitle = 'Drag or pinch to frame inside the brass medallion',
  onCancel,
  onApply,
}) => {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [imgDims, setImgDims] = useState<ImageDims>({ w: 0, h: 0 });
  const [imgReady, setImgReady] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Track active touch/mouse pointers for smooth 1-finger pan & 2-finger pinch zoom
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureStartRef = useRef<{
    panX: number;
    panY: number;
    zoom: number;
    centerX: number;
    centerY: number;
    pinchDist: number;
  } | null>(null);

  useEffect(() => {
    setImgReady(false);
    setZoom(1);
    setRotation(0);
    setPan({ x: 0, y: 0 });
    const im = new Image();
    im.onload = () => {
      imgRef.current = im;
      setImgDims({ w: im.naturalWidth || im.width, h: im.naturalHeight || im.height });
      setImgReady(true);
    };
    im.onerror = () => {
      onCancel();
    };
    im.src = imageSrc;
  }, [imageSrc, onCancel]);

  const updateZoom = useCallback(
    (nextZoomRaw: number) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoomRaw));
      setZoom(nextZoom);
      setPan((prev) => clampPan(prev.x, prev.y, nextZoom, imgDims, rotation));
    },
    [imgDims, rotation]
  );

  const handleRotate90 = () => {
    const nextRot = (rotation + 90) % 360;
    setRotation(nextRot);
    setPan((prev) => clampPan(prev.x, prev.y, zoom, imgDims, nextRot));
  };

  const handleReset = () => {
    setZoom(1);
    setRotation(0);
    setPan({ x: 0, y: 0 });
  };

  const snapshotGestureStart = (currentPan: { x: number; y: number }, currentZoom: number) => {
    const pts = Array.from(pointersRef.current.values());
    if (pts.length === 1) {
      gestureStartRef.current = {
        panX: currentPan.x,
        panY: currentPan.y,
        zoom: currentZoom,
        centerX: pts[0].x,
        centerY: pts[0].y,
        pinchDist: 0,
      };
    } else if (pts.length >= 2) {
      const [a, b] = pts;
      gestureStartRef.current = {
        panX: currentPan.x,
        panY: currentPan.y,
        zoom: currentZoom,
        centerX: (a.x + b.x) / 2,
        centerY: (a.y + b.y) / 2,
        pinchDist: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
      };
    } else {
      gestureStartRef.current = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setDragging(true);
    snapshotGestureStart(pan, zoom);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const start = gestureStartRef.current;
    if (!start) return;

    const pts = Array.from(pointersRef.current.values());
    if (pts.length === 1) {
      const dx = pts[0].x - start.centerX;
      const dy = pts[0].y - start.centerY;
      setPan(clampPan(start.panX + dx, start.panY + dy, zoom, imgDims, rotation));
    } else if (pts.length >= 2 && start.pinchDist > 0) {
      const [a, b] = pts;
      const dist = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      const nextZoom = Math.max(
        MIN_ZOOM,
        Math.min(MAX_ZOOM, start.zoom * (dist / start.pinchDist))
      );
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const dx = midX - start.centerX;
      const dy = midY - start.centerY;
      setZoom(nextZoom);
      setPan(clampPan(start.panX + dx, start.panY + dy, nextZoom, imgDims, rotation));
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 0) {
      setDragging(false);
      gestureStartRef.current = null;
    } else {
      snapshotGestureStart(pan, zoom);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = -e.deltaY * 0.002;
    updateZoom(zoom + delta);
  };

  const handleApplyCrop = () => {
    const im = imgRef.current;
    if (!im || !imgReady || exporting) return;
    setExporting(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = OUTPUT_SIZE;
      canvas.height = OUTPUT_SIZE;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        onApply(imageSrc);
        return;
      }

      ctx.fillStyle = '#141818';
      ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      const eff = getEffectiveDims(imgDims, rotation);
      const baseScale = Math.max(VIEWPORT_SIZE / eff.w, VIEWPORT_SIZE / eff.h);
      const outputRatio = OUTPUT_SIZE / VIEWPORT_SIZE;
      const finalScale = baseScale * zoom * outputRatio;

      ctx.save();
      ctx.translate(
        OUTPUT_SIZE / 2 + pan.x * outputRatio,
        OUTPUT_SIZE / 2 + pan.y * outputRatio
      );
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.scale(finalScale, finalScale);
      ctx.drawImage(im, -imgDims.w / 2, -imgDims.h / 2, imgDims.w, imgDims.h);
      ctx.restore();

      const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
      onApply(dataUrl);
    } finally {
      setExporting(false);
    }
  };

  const eff = getEffectiveDims(imgDims, rotation);
  const baseScale =
    eff.w > 0 && eff.h > 0 ? Math.max(VIEWPORT_SIZE / eff.w, VIEWPORT_SIZE / eff.h) : 1;
  const cssScale = baseScale * zoom;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[140] bg-[#090C0C]/94 backdrop-blur-md flex flex-col items-center justify-between px-5 pt-[max(1.25rem,calc(env(safe-area-inset-top,0px)+0.85rem))] pb-[max(1.5rem,calc(env(safe-area-inset-bottom,0px)+1rem))] select-none fg-enter"
    >
      {/* Top Header */}
      <div className="w-full max-w-[380px] flex items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#D6B15E]">
            MEDALLION FRAMING
          </p>
          <h3 className="fg-heading text-[20px] font-bold text-[#F4F1EA] leading-tight mt-0.5">
            {title}
          </h3>
          <p className="text-[11px] text-[#94A19C] mt-0.5">{subtitle}</p>
        </div>

        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel crop"
          className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 flex items-center justify-center text-[#F4F1EA] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Interactive Circular Medallion Cropper Canvas */}
      <div className="relative flex items-center justify-center my-3">
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onWheel={handleWheel}
          style={{ width: VIEWPORT_SIZE, height: VIEWPORT_SIZE }}
          className="relative rounded-full overflow-hidden bg-[#121717] touch-none cursor-grab active:cursor-grabbing shadow-[0_20px_60px_rgba(0,0,0,0.85)]"
        >
          {imgReady && (
            <img
              src={imageSrc}
              alt="Crop preview"
              draggable={false}
              style={{
                width: imgDims.w,
                height: imgDims.h,
                maxWidth: 'none',
                maxHeight: 'none',
                position: 'absolute',
                left: '50%',
                top: '50%',
                transformOrigin: 'center center',
                transform: `translate(-50%, -50%) translate3d(${pan.x.toFixed(1)}px, ${pan.y.toFixed(1)}px, 0) rotate(${rotation}deg) scale(${cssScale.toFixed(4)})`,
              }}
              className="pointer-events-none select-none will-change-transform"
            />
          )}

          {/* Subtle golden alignment grid visible while dragging */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 transition-opacity duration-200 ${
              dragging ? 'opacity-100' : 'opacity-30'
            }`}
          >
            <div className="absolute inset-x-0 top-1/3 h-[1px] bg-[#E5C472]/35" />
            <div className="absolute inset-x-0 top-2/3 h-[1px] bg-[#E5C472]/35" />
            <div className="absolute inset-y-0 left-1/3 w-[1px] bg-[#E5C472]/35" />
            <div className="absolute inset-y-0 left-2/3 w-[1px] bg-[#E5C472]/35" />
          </div>

          {/* Inner circular brass rim highlight */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-inset ring-[#E6C574]/80 shadow-[inset_0_0_24px_rgba(0,0,0,0.55)]"
          />
        </div>

        {/* Authentic 3D Brass Medallion Ring Frame Preview */}
        <img
          src="/assets/profile-medallion-ring-3d.webp"
          alt=""
          aria-hidden="true"
          draggable={false}
          style={{
            width: Math.round(VIEWPORT_SIZE * 1.18),
            height: Math.round(VIEWPORT_SIZE * 1.18),
          }}
          className="pointer-events-none select-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 max-w-none drop-shadow-[0_14px_30px_rgba(0,0,0,0.75)]"
        />
      </div>

      {/* Controls: Zoom Slider, Rotate, Reset, Cancel & Apply */}
      <div className="w-full max-w-[380px] space-y-3.5">
        {/* Zoom Bar */}
        <div className="rounded-2xl bg-[#161C1B]/92 border border-[#D6B15E]/28 px-3.5 py-2.5 flex items-center gap-3">
          <button
            type="button"
            onClick={() => updateZoom(zoom - 0.25)}
            aria-label="Zoom out"
            className="w-8 h-8 rounded-full bg-white/[0.07] hover:bg-white/[0.14] flex items-center justify-center text-[#E5C472] cursor-pointer shrink-0"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>

          <input
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.02}
            value={zoom}
            onChange={(e) => updateZoom(parseFloat(e.target.value))}
            aria-label="Zoom portrait"
            className="flex-1 accent-[#D6B15E] h-1.5 cursor-pointer"
          />

          <button
            type="button"
            onClick={() => updateZoom(zoom + 0.25)}
            aria-label="Zoom in"
            className="w-8 h-8 rounded-full bg-white/[0.07] hover:bg-white/[0.14] flex items-center justify-center text-[#E5C472] cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>

          <span className="text-[11px] font-mono text-[#D6B15E] w-9 text-right shrink-0 fg-num">
            {zoom.toFixed(1)}x
          </span>
        </div>

        {/* Rotate + Reset Row */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleRotate90}
            className="min-h-[42px] px-3 rounded-2xl bg-[#1A2120] hover:bg-[#232C2B] border border-white/12 text-[#F4F1EA] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition"
          >
            <RotateCw className="w-3.5 h-3.5 text-[#D6B15E]" />
            <span>Rotate 90°</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="min-h-[42px] px-3 rounded-2xl bg-[#1A2120] hover:bg-[#232C2B] border border-white/12 text-[#A0ABA6] hover:text-[#F4F1EA] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Fit</span>
          </button>
        </div>

        {/* Cancel / Apply Buttons */}
        <div className="grid grid-cols-[1fr_1.5fr] gap-2.5 pt-0.5">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[46px] px-4 rounded-full bg-white/[0.07] hover:bg-white/[0.12] border border-white/15 text-[#F4F1EA] font-semibold text-xs cursor-pointer transition"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!imgReady || exporting}
            onClick={handleApplyCrop}
            className="min-h-[46px] px-4 rounded-full bg-gradient-to-b from-[#F4D88A] via-[#D6B15E] to-[#AA8230] hover:brightness-105 active:scale-[0.98] disabled:opacity-45 text-[#141007] font-bold text-xs flex items-center justify-center gap-1.5 shadow-[0_8px_24px_rgba(214,177,94,0.35)] cursor-pointer transition"
          >
            <Check className="w-4 h-4 stroke-[2.5]" />
            <span>{exporting ? 'Saving...' : 'Use Cropped Photo'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
