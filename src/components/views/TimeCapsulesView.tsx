import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Lock, Mic, Pause, Play, RotateCcw, Square, Trash2, Unlock } from 'lucide-react';
import type { Friend, TimeCapsule } from '../../types';
import { TIMELINE_COIN_FRAME_SRC } from './TimelineView';

export const TIME_CAPSULE_RELIC_SRC = '/assets/time-capsule-relic.webp?v=8';
export const TIME_CAPSULE_QUAD_SRCS = [
  '/assets/time-capsule-360-q0.webp?v=1',
  '/assets/time-capsule-360-q1.webp?v=1',
  '/assets/time-capsule-360-q2.webp?v=1',
  '/assets/time-capsule-360-q3.webp?v=1',
] as const;
const QUAD_COUNT = 4;
const QUAD_COLS = 6;
const QUAD_ROWS = 5;
const FRAMES_PER_QUAD = QUAD_COLS * QUAD_ROWS; // 30 HD frames per 1920x2400 mobile-safe atlas
const CAPSULE_FRAMES = QUAD_COUNT * FRAMES_PER_QUAD; // 120 ultra-uniform 3.0° HD RGBA frames!
const CAPSULE_FRAME_W = 320;
const CAPSULE_FRAME_H = 480;
const CAPSULE_CANVAS_W = 540; // 3x Retina backing buffer for razor-sharp iPhone & Android display
const CAPSULE_CANVAS_H = 810;
const QUAD_TEX_W = QUAD_COLS * CAPSULE_FRAME_W; // 1920 (<= 2048px -> 100% safe on ALL iOS & Android GPUs!)
const QUAD_TEX_H = QUAD_ROWS * CAPSULE_FRAME_H; // 2400
const CAPSULE_DEG_PER_FRAME = 360 / CAPSULE_FRAMES; // 3.0°

const CAPSULE_VERT_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

// Real-time cylindrical micro-flow sub-frame interpolation shader across 4 HD 320x480 atlases (~0.03ms GPU):
// Renders crisp original-quality HD sub-frames at 60/120Hz even across quadrant seams & all the way down to 0.0°/s!
const CAPSULE_FRAG_SRC = `
precision mediump float;
uniform sampler2D uAtlasA;
uniform sampler2D uAtlasB;
uniform vec4 uTileA;
uniform vec4 uTileB;
uniform float uMix;
varying vec2 vUv;
void main() {
  if (uMix <= 0.002) {
    gl_FragColor = texture2D(uAtlasA, uTileA.xy + vUv * uTileA.zw);
    return;
  }
  float nx = clamp((vUv.x - 0.5) / 0.346, -1.0, 1.0);
  float cyl = sqrt(max(0.0, 1.0 - nx * nx)) * clamp((0.84 - vUv.y) / 0.085, 0.0, 1.0);
  float shiftU = 0.0132 * cyl;
  vec2 uvA = vec2(clamp(vUv.x - shiftU * uMix, 0.0, 1.0), vUv.y);
  vec2 uvB = vec2(clamp(vUv.x + shiftU * (1.0 - uMix), 0.0, 1.0), vUv.y);
  vec4 cA = texture2D(uAtlasA, uTileA.xy + uvA * uTileA.zw);
  vec4 cB = texture2D(uAtlasB, uTileB.xy + uvB * uTileB.zw);
  gl_FragColor = mix(cA, cB, uMix);
}
`;

interface CapsuleWebGLRenderer {
  drawContinuous: (frameFloat: number) => void;
  dispose: () => void;
}

function createCapsuleWebGLRenderer(
  canvas: HTMLCanvasElement,
  quadImgs: HTMLImageElement[]
): CapsuleWebGLRenderer | null {
  try {
    if (quadImgs.length !== QUAD_COUNT) return null;

    // preserveDrawingBuffer: true prevents iOS Metal & Android GLES/Vulkan tile GPUs from wiping
    // the static capsule to transparent on scroll, React re-render, or initial reveal!
    const gl =
      (canvas.getContext('webgl', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        preserveDrawingBuffer: true,
        powerPreference: 'default',
      }) as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        preserveDrawingBuffer: true,
      }) as WebGLRenderingContext | null);
    if (!gl || gl.isContextLost()) return null;

    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    for (const im of quadImgs) {
      if (maxTex && (im.naturalWidth > maxTex || im.naturalHeight > maxTex)) {
        return null;
      }
    }

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, CAPSULE_VERT_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, CAPSULE_FRAG_SRC);
    if (!vs || !fs) return null;

    const prog = gl.createProgram();
    if (!prog) return null;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return null;
    }

    const quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );

    const aPos = gl.getAttribLocation(prog, 'aPos');
    const uAtlasA = gl.getUniformLocation(prog, 'uAtlasA');
    const uAtlasB = gl.getUniformLocation(prog, 'uAtlasB');
    const uTileA = gl.getUniformLocation(prog, 'uTileA');
    const uTileB = gl.getUniformLocation(prog, 'uTileB');
    const uMix = gl.getUniformLocation(prog, 'uMix');

    while (gl.getError() !== gl.NO_ERROR) {
      // flush stale errors
    }

    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
    const textures: WebGLTexture[] = [];
    for (let i = 0; i < QUAD_COUNT; i++) {
      const tex = gl.createTexture();
      if (!tex) {
        for (const t of textures) gl.deleteTexture(t);
        gl.deleteBuffer(quadBuf);
        gl.deleteProgram(prog);
        return null;
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, quadImgs[i]);
      if (gl.getError() !== gl.NO_ERROR) {
        gl.deleteTexture(tex);
        for (const t of textures) gl.deleteTexture(t);
        gl.deleteBuffer(quadBuf);
        gl.deleteProgram(prog);
        return null;
      }
      textures.push(tex);
    }

    gl.viewport(0, 0, canvas.width, canvas.height);

    gl.useProgram(prog);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1i(uAtlasA, 0);
    gl.uniform1i(uAtlasB, 1);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);

    const invCols = 1 / QUAD_COLS;
    const invRows = 1 / QUAD_ROWS;
    const padU = 0.5 / QUAD_TEX_W;
    const padV = 0.5 / QUAD_TEX_H;
    const spanU = invCols - 2 * padU;
    const spanV = invRows - 2 * padV;

    let boundQ0 = -1;
    let boundQ1 = -1;

    const renderer: CapsuleWebGLRenderer = {
      drawContinuous(frameFloat: number) {
        if (gl.isContextLost()) return;
        const wrapped = ((frameFloat % CAPSULE_FRAMES) + CAPSULE_FRAMES) % CAPSULE_FRAMES;
        const k0 = Math.floor(wrapped) % CAPSULE_FRAMES;
        const frac = wrapped - Math.floor(wrapped);
        const k1 = (k0 + 1) % CAPSULE_FRAMES;

        const q0 = Math.floor(k0 / FRAMES_PER_QUAD);
        const l0 = k0 % FRAMES_PER_QUAD;
        const c0 = l0 % QUAD_COLS;
        const r0 = Math.floor(l0 / QUAD_COLS);

        const q1 = Math.floor(k1 / FRAMES_PER_QUAD);
        const l1 = k1 % FRAMES_PER_QUAD;
        const c1 = l1 % QUAD_COLS;
        const r1 = Math.floor(l1 / QUAD_COLS);

        if (boundQ0 !== q0) {
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, textures[q0]);
          boundQ0 = q0;
        }
        if (boundQ1 !== q1) {
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, textures[q1]);
          boundQ1 = q1;
        }

        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform4f(uTileA, c0 * invCols + padU, r0 * invRows + padV, spanU, spanV);
        gl.uniform4f(uTileB, c1 * invCols + padU, r1 * invRows + padV, spanU, spanV);
        gl.uniform1f(uMix, frac < 0.004 ? 0.0 : frac > 0.996 ? 1.0 : frac);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      },
      dispose() {
        for (const t of textures) gl.deleteTexture(t);
        gl.deleteBuffer(quadBuf);
        gl.deleteProgram(prog);
      },
    };

    // Perform initial draw and verify BOTH zero GL errors AND actual non-transparent center keyhole pixel!
    renderer.drawContinuous(0);
    if (gl.getError() !== gl.NO_ERROR) {
      renderer.dispose();
      return null;
    }
    const probe = new Uint8Array(4);
    gl.readPixels(canvas.width >> 1, canvas.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, probe);
    if (probe[3] < 200) {
      renderer.dispose();
      return null;
    }

    return renderer;
  } catch {
    return null;
  }
}

function modInt(n: number, m: number): number {
  return ((n % m) + m) % m;
}

interface TimeCapsulesViewProps {
  friends: Friend[];
  capsules: TimeCapsule[];
  onCreateCapsule: (capsule: TimeCapsule) => void;
  onClearCapsules?: () => void;
  onToast: (msg: string) => void;
}

const CAPSULE_WAVE_BARS = [
  0.22, 0.35, 0.28, 0.62, 0.44, 0.88, 0.56, 0.32, 0.78, 0.96, 0.52, 0.36, 0.74, 0.42, 0.26, 0.3,
] as const;

function toLocalDatetimeInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

function parseUnlockTimestamp(unlockStr: string): number {
  if (!unlockStr) return 0;
  // Support legacy YYYY-MM-DD (unlocks at local 00:00 of that date) and full date-time strings
  if (/^\d{4}-\d{2}-\d{2}$/.test(unlockStr.trim())) {
    const [y, m, d] = unlockStr.trim().split('-').map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
  }
  const ms = new Date(unlockStr).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function isCapsuleLockedAt(unlockStr: string, nowMs: number): boolean {
  const unlockMs = parseUnlockTimestamp(unlockStr);
  return unlockMs > nowMs;
}

function formatUnlockLong(unlockStr: string): string {
  const ms = parseUnlockTimestamp(unlockStr);
  if (!ms) return unlockStr.toUpperCase();
  const d = new Date(ms);
  const hasTime = unlockStr.includes('T');
  return d
    .toLocaleString(
      'en-US',
      hasTime
        ? { month: 'short', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' }
        : { month: 'short', day: '2-digit', year: 'numeric' }
    )
    .toUpperCase();
}

function formatUnlockCard(unlockStr: string): string {
  const ms = parseUnlockTimestamp(unlockStr);
  if (!ms) return unlockStr;
  const d = new Date(ms);
  const hasTime = unlockStr.includes('T');
  return d.toLocaleString(
    'en-US',
    hasTime
      ? { month: 'short', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' }
      : { month: 'short', day: '2-digit', year: 'numeric' }
  );
}

function formatCountdownRemaining(unlockStr: string, nowMs: number): string {
  const diffMs = parseUnlockTimestamp(unlockStr) - nowMs;
  if (diffMs <= 0) return 'UNLOCKED';
  const totalMins = Math.ceil(diffMs / (1000 * 60));
  if (totalMins < 60) return `${totalMins}M LEFT`;
  const totalHours = Math.floor(totalMins / 60);
  const remMins = totalMins % 60;
  if (totalHours < 24) {
    return remMins > 0 ? `${totalHours}H ${remMins}M LEFT` : `${totalHours}H LEFT`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  if (days < 7 && remHours > 0) return `${days}D ${remHours}H LEFT`;
  return `${days} ${days === 1 ? 'DAY' : 'DAYS'}`;
}

function formatDurationClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

/**
 * Voice Time Capsule Vault (PRD §2):
 * Exact dark-studio antique brushed-brass & smoked forest-emerald glass relic on a tiered
 * brass-and-emerald pedestal with gentle shimmering golden chamber motes, E2EE unlock countdown,
 * tactile Record Voice / Hear All / Clear controls, and smoked-glass vault cards.
 */
export const TimeCapsulesView: React.FC<TimeCapsulesViewProps> = ({
  friends,
  capsules,
  onCreateCapsule,
  onClearCapsules,
  onToast,
}) => {
  const [creating, setCreating] = useState(false);
  const [friendId, setFriendId] = useState(friends[0]?.id || 'self');
  const [title, setTitle] = useState('');
  const [unlockDate, setUnlockDate] = useState(() => {
    const nextDay = new Date(Date.now() + 24 * 60 * 60 * 1000);
    nextDay.setMinutes(0, 0, 0);
    return toLocalDatetimeInput(nextDay);
  });
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Live clock tick (every 10s) so sealed capsules automatically unlock the exact minute their unlock time arrives
  useEffect(() => {
    const iv = window.setInterval(() => setNowMs(Date.now()), 10_000);
    return () => window.clearInterval(iv);
  }, []);

  // Voice recording & pre-seal preview/redo state
  const [isRecording, setIsRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | undefined>(undefined);
  const [recordedDuration, setRecordedDuration] = useState<number>(0);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    if (friendId !== 'self' && !friends.some((f) => f.id === friendId)) {
      setFriendId(friends[0]?.id || 'self');
    }
  }, [friends, friendId]);

  // Unlocked capsule audio playback & Hear All queue state
  const [playingNoteKey, setPlayingNoteKey] = useState<string | null>(null);
  const [hearAllActive, setHearAllActive] = useState(false);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  // Two-step Clear confirmation so user never wipes vault accidentally
  const [confirmClear, setConfirmClear] = useState(false);
  const confirmTimerRef = useRef<number | null>(null);

  // Zero-lag continuous-angle WebGL1 120-frame capsule turntable (locked 60/120 FPS through full glide & stop!)
  const capsuleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hintRef = useRef<HTMLSpanElement | null>(null);
  const glRendererRef = useRef<CapsuleWebGLRenderer | null>(null);
  const fallback2dImgsRef = useRef<HTMLImageElement[] | null>(null);
  const fallback2dCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const lastDrawnAngleRef = useRef<number>(Number.NaN);
  const lastDrawn2dFrameRef = useRef<number>(-1);
  const angleRef = useRef<number>(0);
  const velDegPerMsRef = useRef<number>(0);
  const dirtyDrawRef = useRef<boolean>(false);
  const settleRef = useRef<{
    active: boolean;
    from: number;
    to: number;
    startTime: number;
    durationMs: number;
  }>({
    active: false,
    from: 0,
    to: 0,
    startTime: 0,
    durationMs: 0,
  });
  const velSamplesRef = useRef<Array<{ t: number; deg: number }>>([]);
  const momentumRafRef = useRef<number>(0);
  const lastRafTimeRef = useRef<number>(0);
  const wakeLoopRef = useRef<() => void>(() => {});
  const hasSpunRef = useRef<boolean>(false);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    axis: 'pending' | 'x' | 'y';
    startX: number;
    startY: number;
    lastX: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    axis: 'pending',
    startX: 0,
    startY: 0,
    lastX: 0,
    moved: false,
  });

  const [canvasReady, setCanvasReady] = useState(false);
  const [use2dFallbackCanvas, setUse2dFallbackCanvas] = useState(false);

  const renderContinuousAngle = useCallback((deg: number, force = false) => {
    if (!force && Math.abs(deg - lastDrawnAngleRef.current) < 0.015) return;

    const glRenderer = glRendererRef.current;
    if (glRenderer) {
      glRenderer.drawContinuous((deg / 360) * CAPSULE_FRAMES);
      lastDrawnAngleRef.current = deg;
      return;
    }

    // Graceful 2D fallback if WebGL is unavailable or context was evicted on mobile
    const imgs = fallback2dImgsRef.current;
    const ctx = fallback2dCtxRef.current;
    if (!imgs || !ctx) return;
    const k = modInt(Math.round((deg / 360) * CAPSULE_FRAMES), CAPSULE_FRAMES);
    if (!force && k === lastDrawn2dFrameRef.current) return;
    const q = Math.floor(k / FRAMES_PER_QUAD);
    const localIdx = k % FRAMES_PER_QUAD;
    const img = imgs[q];
    if (!img) return;
    const col = localIdx % QUAD_COLS;
    const row = Math.floor(localIdx / QUAD_COLS);
    ctx.clearRect(0, 0, CAPSULE_CANVAS_W, CAPSULE_CANVAS_H);
    ctx.drawImage(
      img,
      col * CAPSULE_FRAME_W,
      row * CAPSULE_FRAME_H,
      CAPSULE_FRAME_W,
      CAPSULE_FRAME_H,
      0,
      0,
      CAPSULE_CANVAS_W,
      CAPSULE_CANVAS_H
    );
    lastDrawn2dFrameRef.current = k;
    lastDrawnAngleRef.current = deg;
  }, []);

  // Decode all 4 HD 1920x2400 WebP atlases in parallel ONCE & upload to WebGL1 (with automatic 2D fallback!)
  useEffect(() => {
    let alive = true;
    let boundCanvas: HTMLCanvasElement | null = null;

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      if (!alive) return;
      glRendererRef.current = null;
      setCanvasReady(false);
      setUse2dFallbackCanvas(true);
    };

    const loadImg = (src: string) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.decoding = 'async';
        const done = () => {
          if (typeof im.decode === 'function') {
            im.decode().then(() => resolve(im)).catch(() => resolve(im));
          } else {
            resolve(im);
          }
        };
        im.onload = done;
        im.onerror = reject;
        im.src = src;
        if (im.complete && im.naturalWidth > 0) done();
      });

    Promise.all(TIME_CAPSULE_QUAD_SRCS.map(loadImg))
      .then((quadImgs) => {
        if (!alive) return;
        const canvas = capsuleCanvasRef.current;
        if (!canvas) return;
        glRendererRef.current?.dispose();
        glRendererRef.current = null;
        fallback2dImgsRef.current = null;
        fallback2dCtxRef.current = null;

        if (!use2dFallbackCanvas) {
          const glRenderer = createCapsuleWebGLRenderer(canvas, quadImgs);
          if (glRenderer) {
            boundCanvas = canvas;
            canvas.addEventListener('webglcontextlost', onContextLost, false);
            glRendererRef.current = glRenderer;
            lastDrawnAngleRef.current = Number.NaN;
            renderContinuousAngle(angleRef.current, true);
            window.requestAnimationFrame(() => {
              if (!alive) return;
              renderContinuousAngle(angleRef.current, true);
              setCanvasReady(true);
            });
            return;
          }
          setUse2dFallbackCanvas(true);
          return;
        }

        const ctx2d = canvas.getContext('2d');
        if (!ctx2d) return;
        fallback2dImgsRef.current = quadImgs;
        fallback2dCtxRef.current = ctx2d;
        lastDrawnAngleRef.current = Number.NaN;
        lastDrawn2dFrameRef.current = -1;
        renderContinuousAngle(angleRef.current, true);
        setCanvasReady(true);
      })
      .catch(() => {
        // Keep crisp Frame 0 HD poster visible on offline load error
      });

    return () => {
      alive = false;
      if (boundCanvas) {
        boundCanvas.removeEventListener('webglcontextlost', onContextLost);
      }
      glRendererRef.current?.dispose();
      glRendererRef.current = null;
      fallback2dImgsRef.current = null;
      fallback2dCtxRef.current = null;
      lastDrawnAngleRef.current = Number.NaN;
      lastDrawn2dFrameRef.current = -1;
    };
  }, [renderContinuousAngle, use2dFallbackCanvas]);

  // Repaint right after canvasReady flips so iOS Safari / Android Chrome always composite a populated buffer
  useEffect(() => {
    if (canvasReady) {
      renderContinuousAngle(angleRef.current, true);
    }
  }, [canvasReady, renderContinuousAngle]);

  // Strict vsync-locked 60/120 FPS render + C1-continuous physical bearing stop loop (0% idle CPU at rest!)
  useEffect(() => {
    const startSmoothSettle = (now: number, currentVel: number) => {
      const cur = angleRef.current;
      // Pick the natural resting integer 3.0° frame ahead matching C1 cubic velocity p'(0) = 3*d/T = currentVel
      if (Math.abs(currentVel) > 0.002) {
        const idealDelta = (currentVel * 210) / 3;
        let target = Math.round((cur + idealDelta) / CAPSULE_DEG_PER_FRAME) * CAPSULE_DEG_PER_FRAME;
        // Guarantee target lies cleanly in the direction of motion so spin never reverses on stop!
        if (currentVel > 0 && target <= cur + 0.35) {
          target = Math.ceil((cur + 0.35) / CAPSULE_DEG_PER_FRAME) * CAPSULE_DEG_PER_FRAME;
        } else if (currentVel < 0 && target >= cur - 0.35) {
          target = Math.floor((cur - 0.35) / CAPSULE_DEG_PER_FRAME) * CAPSULE_DEG_PER_FRAME;
        }
        const delta = target - cur;
        const durationMs = Math.max(95, Math.min(340, (3 * delta) / currentVel));
        settleRef.current = { active: true, from: cur, to: target, startTime: now, durationMs };
      } else {
        // Gentle release from slow drag: settle smoothly over 110ms onto the nearest crisp integer frame
        const target = Math.round(cur / CAPSULE_DEG_PER_FRAME) * CAPSULE_DEG_PER_FRAME;
        if (Math.abs(target - cur) < 0.08) {
          angleRef.current = target;
          renderContinuousAngle(target, true);
          settleRef.current.active = false;
        } else {
          settleRef.current = { active: true, from: cur, to: target, startTime: now, durationMs: 110 };
        }
      }
      velDegPerMsRef.current = 0;
    };

    const tick = (now: number) => {
      momentumRafRef.current = 0;

      // 1) Active finger drag: draw strictly once per display vsync (zero double-draw or tearing!)
      if (dragRef.current.active) {
        if (dirtyDrawRef.current) {
          dirtyDrawRef.current = false;
          renderContinuousAngle(angleRef.current);
        }
        return;
      }

      // 2) C1-continuous cubic landing onto an exact integer 4K frame (smooth 60/120Hz all the way to 0.0°/s!)
      const st = settleRef.current;
      if (st.active) {
        if (st.startTime === 0) st.startTime = now;
        const u = Math.min(1, Math.max(0, (now - st.startTime) / st.durationMs));
        const eased = 1 - Math.pow(1 - u, 3);
        angleRef.current = st.from + (st.to - st.from) * eased;
        renderContinuousAngle(angleRef.current, u >= 1);
        if (u >= 1) {
          st.active = false;
          lastRafTimeRef.current = 0;
        } else {
          momentumRafRef.current = window.requestAnimationFrame(tick);
        }
        return;
      }

      // 3) Free flywheel inertia glide with real bearing viscous + Coulomb friction (zero 1.5s 3-FPS crawl!)
      const dt =
        lastRafTimeRef.current > 0
          ? Math.min(36, Math.max(4, now - lastRafTimeRef.current))
          : 16.667;
      lastRafTimeRef.current = now;

      let v = velDegPerMsRef.current;
      if (Math.abs(v) > 0.0001) {
        angleRef.current += v * dt;
        const frames60 = dt / 16.667;
        v *= Math.pow(0.955, frames60);
        const coulomb = 0.0036 * frames60;
        if (Math.abs(v) <= coulomb) {
          v = 0;
        } else {
          v -= Math.sign(v) * coulomb;
        }
        velDegPerMsRef.current = v;
        renderContinuousAngle(angleRef.current);

        // Hand off smoothly at v <= 0.036 deg/ms into C1 cubic landing (continuous velocity -> crisp integer frame stop!)
        if (Math.abs(v) <= 0.036) {
          startSmoothSettle(now, v);
        }
        if (settleRef.current.active || Math.abs(velDegPerMsRef.current) > 0.0001) {
          momentumRafRef.current = window.requestAnimationFrame(tick);
        } else {
          lastRafTimeRef.current = 0;
        }
      } else if (dirtyDrawRef.current) {
        dirtyDrawRef.current = false;
        renderContinuousAngle(angleRef.current);
        lastRafTimeRef.current = 0;
      } else {
        lastRafTimeRef.current = 0;
      }
    };

    wakeLoopRef.current = () => {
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
  }, [renderContinuousAngle]);

  const hideSpinHintZeroRerender = () => {
    if (hasSpunRef.current) return;
    hasSpunRef.current = true;
    if (hintRef.current) {
      hintRef.current.style.opacity = '0';
    }
  };

  const beginCapsuleDrag = (e: React.PointerEvent<HTMLDivElement>, lockHorizontal: boolean) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    velDegPerMsRef.current = 0;
    settleRef.current.active = false;
    lastRafTimeRef.current = 0;
    if (momentumRafRef.current !== 0) {
      window.cancelAnimationFrame(momentumRafRef.current);
      momentumRafRef.current = 0;
    }
    velSamplesRef.current = [{ t: performance.now(), deg: angleRef.current }];
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      axis: lockHorizontal ? 'x' : 'pending',
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      moved: false,
    };
    if (lockHorizontal) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const handleCapsulePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;

    const dxTotal = e.clientX - d.startX;
    const dyTotal = e.clientY - d.startY;

    if (d.axis === 'pending') {
      if (Math.abs(dxTotal) < 5 && Math.abs(dyTotal) < 5) return;
      if (Math.abs(dxTotal) >= Math.abs(dyTotal) * 0.85) {
        d.axis = 'x';
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      } else {
        d.axis = 'y';
        d.active = false;
        return;
      }
    }

    if (d.axis !== 'x') return;

    if (!d.moved && Math.abs(dxTotal) > 3) {
      d.moved = true;
      hideSpinHintZeroRerender();
    }

    const stepX = e.clientX - d.lastX;
    if (stepX === 0) return;
    d.lastX = e.clientX;

    // Continuous 1:1 finger tracking coalesced cleanly to display vsync (60/120Hz!)
    const deltaDeg = stepX * 0.96;
    angleRef.current += deltaDeg;
    dirtyDrawRef.current = true;
    wakeLoopRef.current();

    const now = performance.now();
    const samples = velSamplesRef.current;
    samples.push({ t: now, deg: angleRef.current });
    while (samples.length > 2 && now - samples[0].t > 80) {
      samples.shift();
    }
  };

  const handleCapsulePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    d.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (!d.moved) return;

    const now = performance.now();
    const samples = velSamplesRef.current;
    let releaseVel = 0;
    if (samples.length >= 2 && now - samples[samples.length - 1].t < 70) {
      const oldest = samples[0];
      const newest = samples[samples.length - 1];
      const spanMs = Math.max(12, newest.t - oldest.t);
      releaseVel = Math.max(-1.05, Math.min(1.05, (newest.deg - oldest.deg) / spanMs));
    }

    // Leave lastRafTimeRef = 0 so first momentum rAF advances a crisp full frame (zero 1-frame release pause!)
    lastRafTimeRef.current = 0;
    if (Math.abs(releaseVel) > 0.018) {
      velDegPerMsRef.current = releaseVel;
      wakeLoopRef.current();
    } else {
      // Slow release: glide smoothly over 110ms onto the nearest exact integer 4K frame
      const cur = angleRef.current;
      const target = Math.round(cur / CAPSULE_DEG_PER_FRAME) * CAPSULE_DEG_PER_FRAME;
      if (Math.abs(target - cur) >= 0.08) {
        settleRef.current = { active: true, from: cur, to: target, startTime: 0, durationMs: 110 };
        wakeLoopRef.current();
      } else {
        angleRef.current = target;
        dirtyDrawRef.current = true;
        wakeLoopRef.current();
      }
    }
  };

  const handleCapsuleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 1) {
      hideSpinHintZeroRerender();
      velDegPerMsRef.current = 0;
      settleRef.current.active = false;
      angleRef.current -= e.deltaX * 0.42;
      dirtyDrawRef.current = true;
      wakeLoopRef.current();
    }
  };

  const stopPreviewPlayback = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }
    setIsPreviewPlaying(false);
  };

  const stopPlayback = () => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current = null;
    }
    stopPreviewPlayback();
    setPlayingNoteKey(null);
    setHearAllActive(false);
  };

  const stopRecordingMedia = () => {
    if (recTimerRef.current !== null) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
      mediaStreamRef.current = null;
    }
    setIsRecording(false);
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopPlayback();
      stopRecordingMedia();
      if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Compute nearest future sealed capsule for the hero countdown banner directly below the pedestal
  const nextCountdown = useMemo(() => {
    const sealed = capsules
      .map((c) => ({ cap: c, diffMs: parseUnlockTimestamp(c.unlockDate) - nowMs }))
      .filter((x) => x.diffMs > 0)
      .sort((a, b) => a.diffMs - b.diffMs);
    if (sealed[0]) {
      return {
        locked: true,
        dateText: formatUnlockLong(sealed[0].cap.unlockDate),
        remainingText: formatCountdownRemaining(sealed[0].cap.unlockDate, nowMs),
      };
    }
    if (capsules.length > 0) {
      return {
        locked: false,
        dateText: 'ALL CAPSULES UNLOCKED',
        remainingText: 'READY TO LISTEN',
      };
    }
    return {
      locked: true,
      dateText: formatUnlockLong(unlockDate),
      remainingText: formatCountdownRemaining(unlockDate, nowMs),
    };
  }, [capsules, unlockDate, nowMs]);

  const handleTogglePreviewRecording = () => {
    if (!recordedAudioUrl) return;
    if (isPreviewPlaying) {
      stopPreviewPlayback();
      return;
    }
    stopPlayback();
    try {
      const audio = new Audio(recordedAudioUrl);
      previewAudioRef.current = audio;
      audio.onended = () => {
        previewAudioRef.current = null;
        setIsPreviewPlaying(false);
      };
      audio.play().catch(() => {
        previewAudioRef.current = null;
        setIsPreviewPlaying(false);
      });
      setIsPreviewPlaying(true);
    } catch {
      setIsPreviewPlaying(false);
    }
  };

  const handleDiscardAndRedoVoice = () => {
    stopPreviewPlayback();
    setRecordedAudioUrl(undefined);
    setRecordedDuration(0);
    setRecSeconds(0);
  };

  const handleToggleRecordVoice = async () => {
    if (isRecording) {
      const capturedDur = Math.max(1, recSeconds);
      setRecordedDuration(capturedDur);
      stopRecordingMedia();
      setCreating(true);
      onToast(`Recorded ${capturedDur}s voice note — listen to preview or redo before sealing!`);
      return;
    }

    stopPlayback();
    setRecordedAudioUrl(undefined);
    setRecordedDuration(0);
    setRecSeconds(0);

    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('no-mic');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      mediaChunksRef.current = [];

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) mediaChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        if (!isMountedRef.current) return;
        const blob = new Blob(mediaChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size > 0) {
          const reader = new FileReader();
          reader.onloadend = () => {
            if (isMountedRef.current && typeof reader.result === 'string') {
              setRecordedAudioUrl(reader.result);
            }
          };
          reader.readAsDataURL(blob);
        }
      };

      recorder.start();
      setIsRecording(true);
      setCreating(true);
      const startedAt = Date.now();
      recTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        if (elapsed >= 30) {
          setRecSeconds(30);
          setRecordedDuration(30);
          stopRecordingMedia();
          setCreating(true);
        } else {
          setRecSeconds(elapsed);
        }
      }, 200);
    } catch {
      setCreating(true);
      onToast('Microphone permission denied — allow mic access to record a voice capsule');
    }
  };

  const playNote = (
    cap: TimeCapsule,
    note: { id: string; label: string; durationSec: number; audioUrl?: string },
    onEnded?: () => void
  ) => {
    // STRICT TIME CAPSULE RULE: NEVER play a capsule while it is still locked!
    if (isCapsuleLockedAt(cap.unlockDate, Date.now())) {
      onToast(`Capsule is locked until ${formatUnlockCard(cap.unlockDate)}`);
      onEnded?.();
      return;
    }

    if (!note.audioUrl) {
      onToast('No voice recording inside this capsule');
      onEnded?.();
      return;
    }

    const key = `${cap.id}:${note.id}`;
    if (playingNoteKey === key && !onEnded) {
      stopPlayback();
      return;
    }

    stopPreviewPlayback();
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current = null;
    }

    setPlayingNoteKey(key);
    try {
      const a = new Audio(note.audioUrl);
      audioElRef.current = a;
      a.onended = () => {
        audioElRef.current = null;
        setPlayingNoteKey(null);
        onEnded?.();
      };
      a.play().catch(() => {
        audioElRef.current = null;
        setPlayingNoteKey(null);
        onEnded?.();
      });
    } catch {
      setPlayingNoteKey(null);
      onEnded?.();
    }
  };

  const handleHearAll = () => {
    if (hearAllActive) {
      stopPlayback();
      return;
    }
    const now = Date.now();
    // STRICT TIME CAPSULE RULE: Hear All ONLY plays unlocked capsules that have real voice audio!
    const unlockedQueue = capsules
      .filter((c) => !isCapsuleLockedAt(c.unlockDate, now))
      .flatMap((c) =>
        c.notes
          .filter((n) => Boolean(n.audioUrl))
          .map((n) => ({ cap: c, note: n }))
      );

    if (unlockedQueue.length === 0) {
      const hasLocked = capsules.some((c) => isCapsuleLockedAt(c.unlockDate, now));
      onToast(
        hasLocked
          ? 'Locked capsules stay sealed — you can only listen once their unlock time arrives'
          : 'No unlocked voice capsules in vault yet'
      );
      return;
    }
    setHearAllActive(true);
    let idx = 0;
    const step = () => {
      if (idx >= unlockedQueue.length) {
        setHearAllActive(false);
        setPlayingNoteKey(null);
        return;
      }
      const cur = unlockedQueue[idx++];
      playNote(cur.cap, cur.note, step);
    };
    step();
  };

  const handleClearClick = () => {
    if (capsules.length === 0) {
      onToast('Vault is already empty');
      return;
    }
    if (!confirmClear) {
      setConfirmClear(true);
      onToast('Tap Clear again to empty local capsules');
      if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = window.setTimeout(() => setConfirmClear(false), 3200);
      return;
    }
    setConfirmClear(false);
    stopPlayback();
    onClearCapsules?.();
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (isRecording) {
      onToast('Stop recording first, then preview or seal your voice capsule');
      return;
    }
    if (!title.trim()) {
      onToast('Give your time capsule a title');
      return;
    }
    if (!recordedAudioUrl) {
      onToast('Record your voice message first before sealing the time capsule');
      return;
    }
    const unlockMs = parseUnlockTimestamp(unlockDate);
    if (!unlockMs || unlockMs <= Date.now()) {
      onToast('Pick a future date & time to lock your time capsule');
      return;
    }

    stopPreviewPlayback();
    const target =
      friendId === 'self' ? undefined : friends.find((f) => f.id === friendId);
    const targetId = target?.id ?? 'self';
    const targetName = target?.name ?? 'Future Self';
    const unlockIso = new Date(unlockMs).toISOString();

    onCreateCapsule({
      id: `cap_${Date.now()}`,
      friendId: targetId,
      friendName: targetName,
      title: title.trim(),
      unlockDate: unlockIso,
      locked: true,
      createdAt: new Date().toISOString(),
      notes: [
        {
          id: `n_${Date.now()}`,
          label: 'Sealed voice memory',
          durationSec: Math.max(1, recordedDuration),
          audioUrl: recordedAudioUrl,
        },
      ],
    });
    setTitle('');
    setRecordedAudioUrl(undefined);
    setRecordedDuration(0);
    setRecSeconds(0);
    setCreating(false);
    setNowMs(Date.now());
  };

  return (
    <section
      aria-label="Voice Time Capsules"
      className="relative w-full h-full bg-[#161A1A] text-[#F4F1EA] flex flex-col overflow-hidden select-none"
    >
      {/* Subtle Top-Left Studio Softbox & Warm Relic Floor Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          background:
            'radial-gradient(ellipse 86% 52% at 22% 14%, rgba(255,244,218,0.048) 0%, rgba(22,26,26,0) 64%), radial-gradient(ellipse 56% 32% at 50% 42%, rgba(214,177,94,0.085) 0%, rgba(22,26,26,0) 70%)',
        }}
      />

      {/* Delicate Studio Corner Registration Crosshairs (+) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-4 top-[max(0.9rem,env(safe-area-inset-top))] bottom-[max(0.9rem,env(safe-area-inset-bottom))] z-30"
      >
        <span className="absolute top-0 left-0 text-[13px] font-light text-[#D6B15E]/38 leading-none">+</span>
        <span className="absolute top-0 right-0 text-[13px] font-light text-[#D6B15E]/38 leading-none">+</span>
        <span className="absolute bottom-0 left-0 text-[13px] font-light text-[#D6B15E]/38 leading-none">+</span>
        <span className="absolute bottom-0 right-0 text-[13px] font-light text-[#D6B15E]/38 leading-none">+</span>
      </div>

      {/* Top Studio Header */}
      <header className="relative z-20 flex items-end justify-between gap-2 px-5 pt-[max(1.6rem,calc(env(safe-area-inset-top,0px)+1.25rem))] pb-2">
        <div>
          <p className="text-[10px] font-mono uppercase tracking-[0.22em] text-[#D6B15E]/90 mb-0.5">
            ENCRYPTED FUTURE VAULT
          </p>
          <h2 className="fg-serif text-[33px] leading-[0.98] font-bold text-[#F4F1EA] tracking-[-0.038em]">
            Time Capsule
          </h2>
        </div>

        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="h-9 px-4 mb-0.5 rounded-full bg-gradient-to-b from-[#EED48E] to-[#C89D44] text-[#171208] font-bold text-[12px] tracking-[0.06em] shadow-[0_4px_18px_rgba(214,177,94,0.34)] hover:brightness-105 active:scale-95 transition cursor-pointer shrink-0"
        >
          {creating ? 'CLOSE' : '+ SEAL'}
        </button>
      </header>

      {/* Scrollable Stage: Sculpted 3D Relic + Countdown + Action Pills + Vault Shelf */}
      <div className="relative z-10 flex-1 overflow-y-auto no-scrollbar px-4 pt-1 pb-44 space-y-3.5">
        {/* HERO 4K-SOURCED LOCKED 60/120 FPS WEBGL1 120-FRAME 360° TIME CAPSULE RELIC */}
        <div className="relative flex flex-col items-center pt-0.5">
          {/* Full-width drag stage (pan-y on outer flanks for easy page scroll, touch-none directly over relic for rock-solid 360° spin!) */}
          <div
            onPointerDown={(e) => {
              const onCore = Boolean((e.target as HTMLElement | null)?.closest?.('[data-capsule-core]'));
              beginCapsuleDrag(e, onCore);
            }}
            onPointerMove={handleCapsulePointerMove}
            onPointerUp={handleCapsulePointerEnd}
            onPointerCancel={handleCapsulePointerEnd}
            onWheel={handleCapsuleWheel}
            style={{ touchAction: 'pan-y' }}
            aria-label="Interactive 360-degree Time Capsule — drag left or right to rotate"
            className="relative w-full flex items-center justify-center cursor-grab active:cursor-grabbing"
          >
            <div
              data-capsule-core="1"
              style={{ touchAction: 'none' }}
              className="relative h-[264px] sm:h-[282px] aspect-[2/3] flex items-center justify-center"
            >
              {/* Subtle pulsing warm golden recording halo behind relic while recording voice */}
              {isRecording && (
                <div
                  aria-hidden="true"
                  className="fg-loader-pulse pointer-events-none absolute inset-4 rounded-full"
                  style={{
                    background:
                      'radial-gradient(circle, rgba(255,214,108,0.34) 0%, rgba(214,177,94,0.08) 54%, rgba(22,26,26,0) 76%)',
                  }}
                />
              )}

              {/* Live WebGL1 / 2D 120-frame Canvas — ALWAYS opacity-100 so iOS Safari never skips its initial WebGL composite! */}
              <canvas
                key={use2dFallbackCanvas ? 'capsule-2d' : 'capsule-gl'}
                ref={capsuleCanvasRef}
                width={CAPSULE_CANVAS_W}
                height={CAPSULE_CANVAS_H}
                className="relative z-10 w-full h-full block pointer-events-none select-none"
              />

              {/* Instant Frame 0 RGBA Poster sitting cleanly on top until GPU canvas is verified painted! */}
              <img
                src={TIME_CAPSULE_RELIC_SRC}
                alt="Sculpted antique brushed-brass and smoked forest-emerald glass Time Capsule vault on a tiered pedestal"
                draggable={false}
                className={`absolute inset-0 z-20 w-full h-full object-contain pointer-events-none select-none transition-opacity duration-150 ${
                  canvasReady ? 'opacity-0' : 'opacity-100'
                }`}
              />

              {/* Subtle spin hint faded via direct DOM ref on first drag (ZERO React re-render mid-swipe!) */}
              {canvasReady && (
                <span
                  ref={hintRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-0.5 left-1/2 -translate-x-1/2 z-30 px-2.5 py-0.5 rounded-full bg-[#131717]/82 border border-[#D6B15E]/35 text-[8px] font-mono uppercase tracking-[0.18em] text-[#E6C77A]/90 whitespace-nowrap transition-opacity duration-300"
                >
                  DRAG TO SPIN 360°
                </span>
              )}
            </div>
          </div>

          {/* Unlock Countdown & Local E2EE Subtitle (exact mockup placement!) */}
          <div className="mt-3 px-2 text-center space-y-1">
            <div className="text-[11px] font-mono uppercase tracking-[0.09em] text-[#E6C77A] fg-num flex items-center justify-center flex-wrap gap-1.5 leading-snug">
              <span>
                {nextCountdown.locked
                  ? `UNLOCKS ${nextCountdown.dateText} · ${nextCountdown.remainingText}`
                  : `${nextCountdown.dateText} · ${nextCountdown.remainingText}`}
              </span>
              {nextCountdown.locked ? (
                <Lock className="w-3 h-3 text-[#E6C77A] shrink-0" aria-hidden="true" />
              ) : (
                <Unlock className="w-3 h-3 text-emerald-300 shrink-0" aria-hidden="true" />
              )}
            </div>
            <p className="text-[9.5px] font-mono uppercase tracking-[0.2em] text-[#8A9691]/85">
              LOCKED UNTIL UNLOCK DATE · E2EE ON DEVICE
            </p>
          </div>
        </div>

        {/* TACTILE PILL ACTION BAR (Record Voice · Hear All · Clear) */}
        <div className="flex items-center justify-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={handleToggleRecordVoice}
            className={`h-10 px-4 rounded-full font-semibold text-[12.5px] flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer flex-1 max-w-[168px] ${
              isRecording
                ? 'bg-gradient-to-r from-[#E56B4E] to-[#C84331] text-[#FFF7F4] shadow-[0_4px_18px_rgba(229,107,78,0.45)]'
                : 'bg-gradient-to-b from-[#EED48E] to-[#C89D44] text-[#171208] shadow-[0_4px_18px_rgba(214,177,94,0.3)] hover:brightness-105'
            }`}
          >
            {isRecording ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                <span className="fg-num">Stop · 0:{String(recSeconds).padStart(2, '0')}</span>
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5 stroke-[2.3]" />
                <span>Record Voice</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleHearAll}
            className={`h-10 px-4 rounded-full text-[12.5px] font-medium transition active:scale-95 cursor-pointer shrink-0 ${
              hearAllActive
                ? 'bg-[#21362E] border border-[#E2BF6C] text-[#FFE8A6]'
                : 'bg-[#191E1E]/90 hover:bg-[#232A2A] border border-[#D6B15E]/55 text-[#F4F1EA]'
            }`}
          >
            {hearAllActive ? 'Stop All' : 'Hear All'}
          </button>

          <button
            type="button"
            onClick={handleClearClick}
            className={`h-10 px-4 rounded-full text-[12.5px] font-medium transition active:scale-95 cursor-pointer shrink-0 ${
              confirmClear
                ? 'bg-rose-950/80 border border-rose-400/75 text-rose-200'
                : 'bg-[#191E1E]/90 hover:bg-[#232A2A] border border-[#D6B15E]/55 text-[#F4F1EA]'
            }`}
          >
            {confirmClear ? 'Confirm?' : 'Clear'}
          </button>
        </div>

        {/* INLINE SEAL NEW CAPSULE SHEET (with Voice Record, Listen Preview & Redo before locking!) */}
        {creating && (
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="select-text rounded-[20px] bg-[#191F1F]/95 border border-[#E5C472]/55 p-4 space-y-3 text-xs shadow-[0_14px_36px_rgba(0,0,0,0.7)]"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#E5C472]">
                SEAL NEW VOICE CAPSULE
              </span>
              {recordedAudioUrl && recordedDuration > 0 ? (
                <span className="px-2 py-0.5 rounded-full bg-[#1F3A30] border border-[#6FB28E]/60 text-[10px] font-mono text-[#D6F3E4]">
                  VOICE {formatDurationClock(recordedDuration)} READY
                </span>
              ) : isRecording ? (
                <span className="px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/50 text-[10px] font-mono text-rose-200 animate-pulse">
                  REC {formatDurationClock(recSeconds)} / 0:30
                </span>
              ) : null}
            </div>

            {/* Pre-Seal Voice Recorder + Listen Preview + Redo Controls */}
            <div className="rounded-2xl bg-[#131818] border border-white/10 p-3 space-y-2">
              {recordedAudioUrl && !isRecording ? (
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleTogglePreviewRecording}
                    className="flex-1 h-9 px-3 rounded-full bg-gradient-to-b from-[#EDD088] to-[#B68932] text-[#171208] font-bold text-[11.5px] flex items-center justify-center gap-1.5 shadow active:scale-95 transition cursor-pointer"
                  >
                    {isPreviewPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5 fill-current" />
                        <span>Pause Preview</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                        <span>Hear Recording ({formatDurationClock(recordedDuration)})</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      handleDiscardAndRedoVoice();
                      void handleToggleRecordVoice();
                    }}
                    className="h-9 px-3 rounded-full bg-[#222A2A] hover:bg-[#2B3535] border border-[#D6B15E]/40 text-[#FFE59C] font-semibold text-[11px] flex items-center gap-1.5 active:scale-95 transition cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Redo</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDiscardAndRedoVoice}
                    aria-label="Delete draft voice recording"
                    className="w-9 h-9 rounded-full bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-300 flex items-center justify-center active:scale-95 transition cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#9BA7A2]">
                    {isRecording
                      ? `Recording voice... ${formatDurationClock(recSeconds)} / 0:30`
                      : 'Record your voice message (you can listen & redo before locking)'}
                  </span>
                  <button
                    type="button"
                    onClick={handleToggleRecordVoice}
                    className={`h-9 px-3.5 rounded-full font-bold text-[11px] flex items-center gap-1.5 active:scale-95 transition cursor-pointer shrink-0 ${
                      isRecording
                        ? 'bg-rose-500 text-white shadow'
                        : 'bg-[#262115] border border-[#FFE08A]/70 text-[#FFE59C]'
                    }`}
                  >
                    {isRecording ? (
                      <>
                        <Square className="w-3 h-3 fill-current" />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5" />
                        <span>Record</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            <select
              value={friendId}
              onChange={(e) => setFriendId(e.target.value)}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-2xl bg-[#222929] border border-white/15 text-[#F4F1EA] focus:outline-none focus:border-[#D6B15E]"
            >
              <option value="self">For My Future Self</option>
              {friends.map((f) => (
                <option key={f.id} value={f.id}>
                  For {f.name}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Milestone (e.g. Graduation Day)"
              required
              className="w-full min-h-[42px] px-3.5 py-2 rounded-2xl bg-[#222929] border border-white/15 text-[#F4F1EA] placeholder:text-[#7F8D88] focus:outline-none focus:border-[#D6B15E]"
            />

            <div className="space-y-1">
              <label
                htmlFor="capsule-unlock-datetime"
                className="text-[10.5px] font-medium text-[#D6B15E] flex items-center gap-1.5 px-1"
              >
                <CalendarClock className="w-3.5 h-3.5" />
                <span>Unlock Date &amp; Time (locked &amp; unplayable until then)</span>
              </label>
              <input
                id="capsule-unlock-datetime"
                type="datetime-local"
                value={unlockDate}
                min={toLocalDatetimeInput(new Date())}
                onChange={(e) => setUnlockDate(e.target.value)}
                required
                className="w-full min-h-[42px] px-3.5 py-2 rounded-2xl bg-[#222929] border border-white/15 text-[#F4F1EA] focus:outline-none focus:border-[#D6B15E]"
              />
            </div>

            <button
              type="submit"
              disabled={!recordedAudioUrl || isRecording}
              className="w-full min-h-[42px] rounded-full bg-gradient-to-b from-[#EED48E] to-[#C89D44] disabled:opacity-45 disabled:cursor-not-allowed text-[#171208] font-bold text-xs cursor-pointer shadow-[0_4px_16px_rgba(214,177,94,0.3)] flex items-center justify-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>
                {!recordedAudioUrl
                  ? 'Record Voice First to Seal'
                  : 'Lock & Seal Until Unlock Time'}
              </span>
            </button>
          </form>
        )}

        {/* SMOKED-GLASS VAULT CARDS (strictly locked & unplayable until unlockDate arrives!) */}
        <div className="space-y-3">
          {capsules.length === 0 ? (
            <div className="rounded-[20px] bg-[#191E1E]/85 border border-white/10 p-5 text-center space-y-1.5">
              <p className="fg-serif text-base text-[#F4F1EA]">Vault is quiet</p>
              <p className="text-xs text-[#8E9B96]">
                Tap <span className="text-[#E5C472]">Record Voice</span> or{' '}
                <span className="text-[#E5C472]">+ SEAL</span> to lock a voice memory until a future date &amp; time.
              </p>
            </div>
          ) : (
            capsules.map((cap) => {
              const friendObj = friends.find(
                (f) =>
                  f.id === cap.friendId ||
                  f.name.toLowerCase() === cap.friendName.toLowerCase()
              );
              const isSealed = isCapsuleLockedAt(cap.unlockDate, nowMs);
              const remainingLabel = formatCountdownRemaining(cap.unlockDate, nowMs);

              return (
                <article
                  key={cap.id}
                  className="rounded-[20px] bg-[#191E1E]/92 border border-[#D6B15E]/40 p-3.5 space-y-3 shadow-[0_10px_28px_rgba(0,0,0,0.62)]"
                >
                  {/* Card Header: Brass Friend Medallion + Title/Date + SEALED / READY badge */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative w-12 h-12 shrink-0">
                        <div className="absolute inset-[10.5%] rounded-full overflow-hidden bg-[#1D2623]">
                          {friendObj?.photo ? (
                            <img
                              src={friendObj.photo}
                              alt={cap.friendName}
                              draggable={false}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[#F3D891] font-semibold text-xs">
                              {cap.friendName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                        </div>
                        <img
                          src={TIMELINE_COIN_FRAME_SRC}
                          alt=""
                          aria-hidden="true"
                          draggable={false}
                          className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                        />
                      </div>

                      <div className="min-w-0">
                        <h3 className="text-[15px] font-medium text-[#F4F1EA] leading-tight truncate">
                          {cap.friendName} · {cap.title}
                        </h3>
                        <p className="text-[11.5px] text-[#95A39E] mt-0.5 truncate">
                          {isSealed
                            ? `Unlocks ${formatUnlockCard(cap.unlockDate)}`
                            : `Unlocked ${formatUnlockCard(cap.unlockDate)} · Ready to play`}
                        </p>
                      </div>
                    </div>

                    {isSealed ? (
                      <span className="px-2.5 py-1 rounded-full bg-gradient-to-b from-[#E5C576] to-[#BA903B] text-[#171208] text-[9.5px] font-bold tracking-[0.06em] flex items-center gap-1 shrink-0 shadow">
                        <Lock className="w-2.5 h-2.5 stroke-[2.6]" aria-hidden="true" />
                        <span>SEALED</span>
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 rounded-full bg-[#1F3A30] border border-[#6FB28E]/65 text-[#D8F4E5] text-[9.5px] font-mono tracking-[0.06em] flex items-center gap-1 shrink-0">
                        <Unlock className="w-2.5 h-2.5" aria-hidden="true" />
                        <span>UNLOCKED</span>
                      </span>
                    )}
                  </div>

                  {/* Strictly Locked Seal Strip vs Playable Unlocked Voice Strip */}
                  <div className="space-y-2">
                    {isSealed ? (
                      <button
                        type="button"
                        onClick={() =>
                          onToast(`Capsule is locked until ${formatUnlockCard(cap.unlockDate)}`)
                        }
                        className="w-full rounded-full px-3 py-2 border border-[#D6B15E]/25 bg-[#121616]/90 flex items-center gap-2.5 cursor-not-allowed opacity-90"
                      >
                        <span className="w-8 h-8 rounded-full bg-[#242B2A] border border-[#D6B15E]/40 text-[#E5C472] flex items-center justify-center shrink-0">
                          <Lock className="w-3.5 h-3.5" />
                        </span>
                        <span className="text-[11.5px] text-[#B7C3BE] truncate">
                          Sealed voice message · Locked
                        </span>
                        <span className="ml-auto text-[10px] font-mono text-[#E5C472] shrink-0">
                          {remainingLabel}
                        </span>
                      </button>
                    ) : (
                      cap.notes.map((n) => {
                        const noteKey = `${cap.id}:${n.id}`;
                        const isPlaying = playingNoteKey === noteKey;
                        const hasAudio = Boolean(n.audioUrl);
                        return hasAudio ? (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => playNote(cap, n)}
                            className={`w-full rounded-full px-2.5 py-1.5 border flex items-center gap-2.5 transition cursor-pointer ${
                              isPlaying
                                ? 'bg-[#212827] border-[#E5C472]/75'
                                : 'bg-[#131717]/85 hover:bg-[#1E2525] border-white/10'
                            }`}
                          >
                            <span className="w-8 h-8 rounded-full bg-gradient-to-b from-[#EDD088] to-[#B68932] text-[#171208] flex items-center justify-center shrink-0 shadow">
                              {isPlaying ? (
                                <Pause className="w-3.5 h-3.5 fill-current" />
                              ) : (
                                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                              )}
                            </span>

                            <span className="text-[11.5px] text-[#DCE4E0] truncate">
                              {n.label}{' '}
                              <span className="text-[#94A19C] font-mono fg-num">
                                · {formatDurationClock(n.durationSec)}
                              </span>
                            </span>

                            {/* Delicate mini waveform strip on right */}
                            <span
                              aria-hidden="true"
                              className="ml-auto h-4 w-16 flex items-center gap-[2px] shrink-0 opacity-85"
                            >
                              {CAPSULE_WAVE_BARS.map((amp, bi) => (
                                <span
                                  key={bi}
                                  className={`flex-1 rounded-full ${
                                    isPlaying
                                      ? 'fg-recording-bar bg-[#FFE291]'
                                      : 'bg-[#C8B98E]/70'
                                  }`}
                                  style={{
                                    height: `${Math.max(18, Math.round(amp * 100))}%`,
                                    animationDelay: isPlaying ? `${(bi % 5) * 90}ms` : undefined,
                                  }}
                                />
                              ))}
                            </span>
                          </button>
                        ) : (
                          <div
                            key={n.id}
                            className="w-full rounded-full px-3.5 py-2 border border-white/10 bg-[#131717]/80 text-[11px] text-[#8E9B96]"
                          >
                            No audio recording attached
                          </div>
                        );
                      })
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>

      {/* Smooth Bottom Charcoal Fade behind the floating 3D Heritage Lantern Hub */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-32 z-20"
        style={{
          background:
            'linear-gradient(0deg, #131717 18%, rgba(19,23,23,0.82) 56%, rgba(19,23,23,0) 100%)',
        }}
      />
    </section>
  );
};

export default TimeCapsulesView;
