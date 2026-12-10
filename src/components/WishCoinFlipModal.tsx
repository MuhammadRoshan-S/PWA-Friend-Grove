import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import gsap from 'gsap';
import {
  ArrowLeft,
  CalendarClock,
  Download,
  Film,
  Image as ImageIcon,
  Lock,
  Mic,
  Pause,
  Play,
  Reply,
  RotateCcw,
  RotateCw,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import type { DeviceIdentity, Friend, VoiceWish } from '../types';
import { daysUntilAnnualDate, daysUntilRealAnniversary } from '../lib/dates';
import { BrassMedallionAvatar } from './BrassMedallionAvatar';
import { WISH_TREE_SLOTS_PER_SIDE } from '../data/wishes';
import { createIllustratedAvatar } from '../data/catalog';
import { getDevicePerfProfile } from '../lib/perfTier';
import {
  MAX_IMAGE_UPLOAD_MB,
  MAX_VIDEO_UPLOAD_MB,
  blobToDataUrl,
  formatBytes,
  validateMediaFileSize,
} from '../lib/s3Media';
import {
  acquireCoinWebGLStage,
  acquireCoinWebGLStageSync,
  allocateCoinSessionId,
  getDefaultBrassPortraitMap,
  loadPortraitCanvasTexture,
  releaseCoinWebGLStage,
  type CoinWebGLSession,
} from '../lib/coinWebGLPool';
import type { CoinOriginMetrics } from './CoinFlipStage3D';

export interface WishCoinFlipModalProps {
  initialMode: 'player' | 'recorder';
  slotIndex: number;
  origin: CoinOriginMetrics;
  wish?: VoiceWish | null;
  preselectFriendId?: string;
  identity: DeviceIdentity;
  friends: Friend[];
  wishesCount: number;
  onSaveWish: (wish: VoiceWish, mediaFile?: Blob) => void | Promise<void>;
  onDeleteWish: (id: string) => void;
  onCloseComplete: () => void;
  onToast: (msg: string) => void;
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function toLocalDatetimeInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

function getNextBirthdayMidnightLocal(dateStr?: string): string | null {
  if (!dateStr) return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const now = new Date();
  const next = new Date(now.getFullYear(), parts[1] - 1, parts[2], 0, 0, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setFullYear(now.getFullYear() + 1);
  }
  return toLocalDatetimeInput(next);
}

function formatScheduledLabel(localValue: string): string {
  const d = new Date(localValue);
  if (Number.isNaN(d.getTime())) return 'Select date & time';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** 60fps Radial Molten-Gold Soundwave Equalizer Ring framing the zoomed-in 3D Brass Coin */
const RadialSoundwaveRing: React.FC<{
  active: boolean;
  progress: number;
  liveLevelRef?: React.RefObject<number>;
  sizePx?: number;
}> = ({ active, progress, liveLevelRef, sizePx = 236 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const BARS = 64;
    const W = canvas.width;
    const H = canvas.height;
    const cx = W / 2;
    const cy = H / 2;
    const baseR = W * 0.355;

    const draw = (now: number) => {
      ctx.clearRect(0, 0, W, H);
      const t = now * 0.0044;
      const micBoost = liveLevelRef ? Math.min(1.6, 0.35 + liveLevelRef.current * 4.5) : 1.0;

      ctx.beginPath();
      ctx.arc(cx, cy, baseR - 2, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(214, 177, 94, 0.24)';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (progress > 0.002) {
        ctx.beginPath();
        ctx.arc(
          cx,
          cy,
          baseR - 2,
          -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * Math.min(1, progress)
        );
        ctx.strokeStyle = 'rgba(255, 224, 138, 0.94)';
        ctx.lineWidth = 3.5;
        ctx.shadowColor = 'rgba(245, 186, 74, 0.85)';
        ctx.shadowBlur = 10;
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      for (let i = 0; i < BARS; i++) {
        const angle = (i / BARS) * Math.PI * 2 - Math.PI / 2;
        const frac = i / BARS;
        const isPast = frac <= progress;
        const wave = active
          ? (0.26 +
              0.38 * Math.abs(Math.sin(t * 1.45 + i * 0.48)) +
              0.24 * Math.abs(Math.cos(t * 2.35 - i * 0.85))) *
            micBoost
          : 0.14 + 0.06 * Math.sin(t * 0.35 + i * 0.5);

        const len = Math.max(5, Math.min(38, wave * (active ? 32 : 11)));
        const r0 = baseR + 4;
        const r1 = r0 + len;

        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0);
        ctx.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
        ctx.lineCap = 'round';
        ctx.lineWidth = active ? 3.2 : 2.5;
        ctx.strokeStyle =
          isPast || active
            ? isPast
              ? 'rgba(255, 232, 162, 0.96)'
              : 'rgba(232, 186, 86, 0.78)'
            : 'rgba(214, 177, 94, 0.32)';
        ctx.stroke();
      }
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [active, progress, liveLevelRef]);

  return (
    <canvas
      ref={canvasRef}
      width={360}
      height={360}
      style={{ maxWidth: `${sizePx}px`, maxHeight: `${sizePx}px` }}
      className="pointer-events-none h-[92%] w-auto aspect-square"
      aria-hidden="true"
    />
  );
};

/**
 * Reusable Inner-Circle 3D Brass Coin Flip Stage for the Wish Tree!
 * - Launches the sculpted 3D brushed-brass medallion (`brass-coin.glb`) straight off the tapped branch tip,
 *   flips 360° with realistic metallic momentum & gyroscopic wobble, and lands into the radial soundwave showcase!
 * - Reverses smoothly back onto the exact branch-tip coin on close or after hanging a wish.
 */
export const WishCoinFlipModal: React.FC<WishCoinFlipModalProps> = ({
  initialMode,
  slotIndex,
  origin,
  wish,
  preselectFriendId,
  identity,
  friends,
  wishesCount,
  onSaveWish,
  onDeleteWish,
  onCloseComplete,
  onToast,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const webglHostRef = useRef<HTMLDivElement | null>(null);
  const showcaseZoneRef = useRef<HTMLDivElement | null>(null);
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);

  const [mode, setMode] = useState<'player' | 'recorder'>(
    initialMode === 'player' && wish ? 'player' : 'recorder'
  );
  const [reelOpen, setReelOpen] = useState(false);
  const [isShowingBack, setIsShowingBack] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [panelVisible, setPanelVisible] = useState(false);
  const syncWebglSizeRef = useRef<() => void>(() => {});

  // Player state
  const [isPlaying, setIsPlaying] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  // Composer state: Audio, Video (<= 200 MB), Photo (<= 15 MB) + optional Scheduled Delivery
  const [recRecipientId, setRecRecipientId] = useState<string>(() => preselectFriendId ?? '');
  const [wishMediaTab, setWishMediaTab] = useState<'audio' | 'video' | 'photo'>('audio');
  const [recNote, setRecNote] = useState<string>('');
  const [isRecording, setIsRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [recAudioUrl, setRecAudioUrl] = useState<string | undefined>(undefined);
  const [recMicError, setRecMicError] = useState<string | null>(null);
  const [recQuietWarning, setRecQuietWarning] = useState(false);
  const [recPreviewPlaying, setRecPreviewPlaying] = useState(false);

  // Video & Photo attachment state (with strict client + server size enforcement)
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [videoDurationSec, setVideoDurationSec] = useState<number>(0);
  const [videoError, setVideoError] = useState<string | null>(null);

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Birthday message scheduling state
  const [scheduleEnabled, setScheduleEnabled] = useState<boolean>(false);
  const [scheduledLocal, setScheduledLocal] = useState<string>(() => {
    const plusOneHour = new Date(Date.now() + 60 * 60 * 1000);
    plusOneHour.setSeconds(0, 0);
    return toLocalDatetimeInput(plusOneHour);
  });

  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const recAudioBlobRef = useRef<Blob | null>(null);
  const handedOffUrlRef = useRef<string | null>(null);
  const videoPreviewUrlRef = useRef<string | null>(null);
  const photoPreviewUrlRef = useRef<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const analyserCtxRef = useRef<AudioContext | null>(null);
  const liveMicLevelRef = useRef<number>(0);
  const peakMicLevelRef = useRef<number>(0);
  const micMeterRafRef = useRef<number>(0);

  // Three.js & GSAP animation refs (exact Inner Circle coin physics)
  const coinGroupRef = useRef<THREE.Group | null>(null);
  const portraitMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const activeCustomTexRef = useRef<THREE.Texture | null>(null);
  const animStateRef = useRef({
    phase: 'entering' as 'entering' | 'idle' | 'closing',
    baseRotY: 0,
    dragRotY: 0,
    targetTiltX: 0,
    targetTiltY: 0,
    curTiltX: 0,
    curTiltY: 0,
    heroY: 0.72,
    heroZ: 1.65,
    heroScale: 0.88,
    startX: 0,
    startY: 0,
    startScale: 0.22,
  });
  const dragRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    moved: false,
    startRotY: 0,
  });

  // Strictly restrict Wish Tree recipients to friends with a birthday or 1+ year friendversary within 15 days
  const eligibleFriends = useMemo(
    () =>
      friends.filter((f) => {
        if (!f.name?.trim()) return false;
        return (
          daysUntilAnnualDate(f.birthday) <= 15 ||
          daysUntilRealAnniversary(f.anniversary) <= 15
        );
      }),
    [friends]
  );

  const activeRecFriend = recRecipientId
    ? eligibleFriends.find((f) => f.id === recRecipientId)
    : undefined;
  const activeRecBdayDays = activeRecFriend ? daysUntilAnnualDate(activeRecFriend.birthday) : 999;
  const activeRecAnnivDays = activeRecFriend
    ? daysUntilRealAnniversary(activeRecFriend.anniversary)
    : 999;
  const activeRecOccasionSuffix = activeRecFriend
    ? activeRecBdayDays <= 15
      ? activeRecBdayDays === 0
        ? ' · TODAY'
        : ` · IN ${activeRecBdayDays}D`
      : activeRecAnnivDays <= 15
      ? activeRecAnnivDays === 0
        ? ' · ANNIV TODAY'
        : ` · ANNIV IN ${activeRecAnnivDays}D`
      : ''
    : '';

  // Determine the live portrait shown on the 3D coin face (pure radial-brushed gold when no friend is selected)
  const activeCoinPhoto =
    mode === 'player' && wish
      ? wish.senderPhoto
      : activeRecFriend?.photo ?? '';

  const applyCoinTexture = useCallback((photoUrl: string, spinCelebrate = false) => {
    const mat = portraitMatRef.current;
    if (!mat) return;

    if (!photoUrl) {
      if (activeCustomTexRef.current) {
        activeCustomTexRef.current.dispose();
        activeCustomTexRef.current = null;
      }
      mat.map = getDefaultBrassPortraitMap();
      mat.metalness = 0.82;
      mat.roughness = 0.24;
      mat.envMapIntensity = 1.0;
      mat.color.setHex(0xffffff);
      mat.needsUpdate = true;
      return;
    }

    loadPortraitCanvasTexture(photoUrl)
      .then((tex) => {
        if (!portraitMatRef.current) {
          tex.dispose();
          return;
        }
        if (activeCustomTexRef.current) {
          activeCustomTexRef.current.dispose();
        }
        activeCustomTexRef.current = tex;
        portraitMatRef.current.map = tex;
        portraitMatRef.current.metalness = 0.04;
        portraitMatRef.current.roughness = 0.56;
        portraitMatRef.current.envMapIntensity = 0.35;
        portraitMatRef.current.color.setHex(0xffffff);
        portraitMatRef.current.needsUpdate = true;

        if (spinCelebrate && animStateRef.current.phase === 'idle') {
          setIsShowingBack(false);
          gsap.to(animStateRef.current, {
            baseRotY:
              Math.round(animStateRef.current.baseRotY / (Math.PI * 2)) * Math.PI * 2 +
              Math.PI * 2,
            dragRotY: 0,
            duration: 0.78,
            ease: 'power3.out',
            overwrite: 'auto',
          });
        }
      })
      .catch(() => {
        // Keep current texture on error
      });
  }, []);

  // Swap 3D coin portrait smoothly whenever recipient friend or mode changes
  const prevCoinPhotoRef = useRef<string>(activeCoinPhoto);
  useEffect(() => {
    if (!portraitMatRef.current) return;
    const changed = prevCoinPhotoRef.current !== activeCoinPhoto;
    prevCoinPhotoRef.current = activeCoinPhoto;
    applyCoinTexture(activeCoinPhoto, changed);
  }, [activeCoinPhoto, applyCoinTexture]);

  // Audio playback & recording cleanup helpers
  const stopPlayback = useCallback(() => {
    setIsPlaying(false);
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current = null;
    }
  }, []);

  const stopRecordingMedia = useCallback(() => {
    if (recTimerRef.current !== null) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (micMeterRafRef.current) {
      window.cancelAnimationFrame(micMeterRafRef.current);
      micMeterRafRef.current = 0;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (analyserCtxRef.current) {
      analyserCtxRef.current.close().catch(() => {});
      analyserCtxRef.current = null;
    }
    liveMicLevelRef.current = 0;
    setIsRecording(false);
  }, []);

  useEffect(() => {
    return () => {
      stopPlayback();
      stopRecordingMedia();
      if (previewAudioRef.current) previewAudioRef.current.pause();
      if (
        videoPreviewUrlRef.current &&
        videoPreviewUrlRef.current !== handedOffUrlRef.current &&
        videoPreviewUrlRef.current.startsWith('blob:')
      ) {
        URL.revokeObjectURL(videoPreviewUrlRef.current);
      }
      if (
        photoPreviewUrlRef.current &&
        photoPreviewUrlRef.current !== handedOffUrlRef.current &&
        photoPreviewUrlRef.current.startsWith('blob:')
      ) {
        URL.revokeObjectURL(photoPreviewUrlRef.current);
      }
    };
  }, [stopPlayback, stopRecordingMedia]);

  // Playback progress ticker driven directly by real audio element (zero interval churn!)
  useEffect(() => {
    if (!isPlaying || !wish) return;
    const id = window.setInterval(() => {
      const a = audioElRef.current;
      if (!a) return;
      if (a.ended) {
        setElapsedSec(0);
        stopPlayback();
      } else {
        setElapsedSec(a.currentTime || 0);
      }
    }, 80);
    return () => window.clearInterval(id);
  }, [isPlaying, wish, stopPlayback]);

  // Acquire persistent pre-compiled Three.js WebGL stage + launch 360° brass coin flip (< 1ms init, StrictMode-safe!)
  useEffect(() => {
    const host = webglHostRef.current;
    const rootEl = rootRef.current;
    if (!host || !rootEl) return;

    const sessionId = allocateCoinSessionId();
    let disposed = false;
    let rafId = 0;
    let panelTimer: number | null = null;
    let ro: ResizeObserver | null = null;

    const fov = 34;
    const camZ = 6.2;

    const computeMetrics = (w: number, h: number) => {
      const visH0 = 2 * camZ * Math.tan(THREE.MathUtils.degToRad(fov / 2));
      const visW0 = visH0 * (w / h);

      const startX = (origin.cx / w - 0.5) * visW0;
      const startY = (0.5 - origin.cy / h) * visH0;
      const startScale = ((origin.diam / h) * visH0) / 2.0;

      const zoneRect = showcaseZoneRef.current?.getBoundingClientRect();
      const rootRect = rootEl.getBoundingClientRect();
      const targetScreenCy = zoneRect
        ? zoneRect.top - rootRect.top + zoneRect.height * 0.5
        : h * 0.24;
      const targetDiamPx = Math.min(w * 0.37, (zoneRect?.height ?? h * 0.26) * 0.66, 152);

      const heroZ = 1.65;
      const visHAtHero = 2 * (camZ - heroZ) * Math.tan(THREE.MathUtils.degToRad(fov / 2));
      const heroY = (0.5 - targetScreenCy / h) * visHAtHero;
      const heroScale = ((targetDiamPx / h) * visHAtHero) / 2.0;

      animStateRef.current.startX = startX;
      animStateRef.current.startY = startY;
      animStateRef.current.startScale = startScale;
      animStateRef.current.heroY = heroY;
      animStateRef.current.heroZ = heroZ;
      animStateRef.current.heroScale = heroScale;
    };

    const width = Math.max(1, rootEl.clientWidth);
    const height = Math.max(1, rootEl.clientHeight);
    computeMetrics(width, height);

    const startWithSession = (session: CoinWebGLSession) => {
      if (disposed) {
        releaseCoinWebGLStage(sessionId, host);
        return;
      }

      const { renderer, scene, camera, wrapper, portraitMat } = session;
      coinGroupRef.current = wrapper;
      portraitMatRef.current = portraitMat;

      if (activeCoinPhoto) {
        applyCoinTexture(activeCoinPhoto, false);
      }

      gsap.killTweensOf(wrapper.position);
      gsap.killTweensOf(wrapper.scale);
      gsap.killTweensOf(wrapper.rotation);

      const st = animStateRef.current;
      st.phase = 'entering';
      st.baseRotY = 0;
      st.dragRotY = 0;
      wrapper.visible = true;
      wrapper.position.set(st.startX, st.startY, 0);
      wrapper.scale.setScalar(st.startScale);
      wrapper.rotation.set(0, 0, 0);

      // Paint Frame 0 immediately so the coin appears synchronously on tap
      renderer.render(scene, camera);

      const tl = gsap.timeline({
        onComplete: () => {
          if (!disposed) {
            st.phase = 'idle';
            st.baseRotY = Math.PI * 2;
          }
        },
      });

      tl.to(
        wrapper.position,
        {
          x: 0,
          z: st.heroZ,
          duration: 0.84,
          ease: 'power3.out',
        },
        0
      );
      tl.to(
        wrapper.position,
        {
          y: Math.max(st.startY, st.heroY) + 0.26,
          duration: 0.34,
          ease: 'power2.out',
        },
        0
      ).to(
        wrapper.position,
        {
          y: st.heroY,
          duration: 0.52,
          ease: 'power3.out',
        },
        0.34
      );

      tl.to(
        wrapper.scale,
        {
          x: st.heroScale,
          y: st.heroScale,
          z: st.heroScale,
          duration: 0.84,
          ease: 'power3.out',
        },
        0
      );

      tl.to(
        wrapper.rotation,
        {
          y: Math.PI * 2,
          duration: 0.9,
          ease: 'power3.out',
        },
        0
      );

      const tiltSign = slotIndex % 2 === 1 ? -1 : 1;
      tl.to(
        wrapper.rotation,
        {
          x: -0.42,
          z: tiltSign * 0.22,
          duration: 0.3,
          ease: 'power2.out',
        },
        0
      )
        .to(
          wrapper.rotation,
          {
            x: 0.14,
            z: tiltSign * -0.06,
            duration: 0.3,
            ease: 'sine.inOut',
          },
          0.3
        )
        .to(
          wrapper.rotation,
          {
            x: 0.04,
            z: 0,
            duration: 0.3,
            ease: 'power2.out',
          },
          0.6
        );

      panelTimer = window.setTimeout(() => {
        if (!disposed) setPanelVisible(true);
      }, 280);

      const syncRendererLayout = () => {
        if (disposed || !rootEl) return;
        const w = Math.max(1, rootEl.clientWidth);
        const h = Math.max(1, rootEl.clientHeight);
        // ALWAYS sync camera aspect & renderer backing size so the 3D coin NEVER squashes into an oval!
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        computeMetrics(w, h);
        if (animStateRef.current.phase === 'idle' && coinGroupRef.current) {
          coinGroupRef.current.position.y = animStateRef.current.heroY;
          coinGroupRef.current.scale.setScalar(animStateRef.current.heroScale);
        }
        renderer.render(scene, camera);
      };
      syncWebglSizeRef.current = syncRendererLayout;

      ro = new ResizeObserver(syncRendererLayout);
      ro.observe(rootEl);

      const clock = new THREE.Clock();
      const renderLoop = () => {
        if (disposed) return;
        const t = clock.getElapsedTime();
        const curWrapper = coinGroupRef.current;
        const curSt = animStateRef.current;

        if (curWrapper && curSt.phase === 'idle') {
          curSt.curTiltX += (curSt.targetTiltX - curSt.curTiltX) * 0.1;
          curSt.curTiltY += (curSt.targetTiltY - curSt.curTiltY) * 0.1;

          curWrapper.position.y = curSt.heroY + Math.sin(t * 2.1) * 0.028;
          curWrapper.rotation.y =
            curSt.baseRotY + curSt.dragRotY + curSt.curTiltY + Math.sin(t * 1.15) * 0.065;
          curWrapper.rotation.x = 0.05 + curSt.curTiltX + Math.cos(t * 1.4) * 0.032;
        }

        renderer.render(scene, camera);
        rafId = window.requestAnimationFrame(renderLoop);
      };
      rafId = window.requestAnimationFrame(renderLoop);
    };

    const syncSession = acquireCoinWebGLStageSync(host, width, height, sessionId);
    if (syncSession) {
      startWithSession(syncSession);
    } else {
      acquireCoinWebGLStage(host, width, height, sessionId).then(startWithSession);
    }

    return () => {
      disposed = true;
      if (panelTimer !== null) window.clearTimeout(panelTimer);
      ro?.disconnect();
      window.cancelAnimationFrame(rafId);
      if (coinGroupRef.current) {
        gsap.killTweensOf(coinGroupRef.current.position);
        gsap.killTweensOf(coinGroupRef.current.scale);
        gsap.killTweensOf(coinGroupRef.current.rotation);
      }
      gsap.killTweensOf(animStateRef.current);
      if (activeCustomTexRef.current) {
        activeCustomTexRef.current.dispose();
        activeCustomTexRef.current = null;
      }
      portraitMatRef.current = null;
      coinGroupRef.current = null;
      releaseCoinWebGLStage(sessionId, host);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotIndex, origin.cx, origin.cy, origin.diam]);

  // Smooth reverse 3D flip & fly-back onto the exact forged branch medallion!
  const flyBackAndFinish = useCallback(
    (afterReturn: () => void) => {
      if (isClosing) return;
      (document.activeElement as HTMLElement | null)?.blur?.();
      window.scrollTo(0, 0);
      stopPlayback();
      stopRecordingMedia();
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
      setReelOpen(false);
      setIsClosing(true);
      setPanelVisible(false);

      const wrapper = coinGroupRef.current;
      const st = animStateRef.current;
      st.phase = 'closing';

      if (!wrapper) {
        afterReturn();
        return;
      }

      gsap.killTweensOf(wrapper.position);
      gsap.killTweensOf(wrapper.scale);
      gsap.killTweensOf(wrapper.rotation);

      const currentY = wrapper.rotation.y;
      const targetY = Math.ceil(currentY / (Math.PI * 2)) * Math.PI * 2 + Math.PI * 2;

      const tl = gsap.timeline({
        onComplete: afterReturn,
      });

      tl.to(
        wrapper.position,
        {
          x: st.startX,
          y: st.startY,
          z: 0,
          duration: 0.54,
          ease: 'power3.inOut',
        },
        0
      );
      tl.to(
        wrapper.scale,
        {
          x: st.startScale,
          y: st.startScale,
          z: st.startScale,
          duration: 0.54,
          ease: 'power3.inOut',
        },
        0
      );
      tl.to(
        wrapper.rotation,
        {
          y: targetY,
          x: 0,
          z: 0,
          duration: 0.54,
          ease: 'power2.inOut',
        },
        0
      );
    },
    [isClosing, stopPlayback, stopRecordingMedia]
  );

  // Escape key closes cleanly with reverse 3D flight
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        flyBackAndFinish(onCloseComplete);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flyBackAndFinish, onCloseComplete]);

  // Play / Pause real recorded voice wish ONLY (never play synthetic audio when no recording exists)
  const togglePlayWish = useCallback(() => {
    if (!wish || !wish.audioDataUrl) return;
    if (isPlaying) {
      stopPlayback();
      return;
    }
    try {
      const audio = new Audio(wish.audioDataUrl);
      audio.currentTime = Math.min(elapsedSec, Math.max(0, wish.durationSec - 0.5));
      audio.onended = () => {
        setElapsedSec(0);
        stopPlayback();
      };
      audio.onerror = () => {
        setElapsedSec(0);
        stopPlayback();
      };
      audioElRef.current = audio;
      setIsPlaying(true);
      audio.play().catch(() => {
        stopPlayback();
      });
    } catch {
      // ignore
    }
  }, [wish, isPlaying, elapsedSec, stopPlayback]);

  // 30-second microphone recording handler
  const handleToggleRecord = useCallback(async () => {
    if (isRecording) {
      if (peakMicLevelRef.current < 0.015) setRecQuietWarning(true);
      stopRecordingMedia();
      return;
    }

    setRecMicError(null);
    setRecQuietWarning(false);
    setRecAudioUrl(undefined);
    setRecSeconds(0);
    peakMicLevelRef.current = 0;

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone unavailable');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      mediaChunksRef.current = [];

      try {
        const AudioCtx =
          window.AudioContext ||
          (window as Window & { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx) {
          const actx = new AudioCtx();
          analyserCtxRef.current = actx;
          const src = actx.createMediaStreamSource(stream);
          const analyser = actx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const dataArr = new Uint8Array(analyser.fftSize);
          const pollLevel = () => {
            analyser.getByteTimeDomainData(dataArr);
            let sumSq = 0;
            for (let i = 0; i < dataArr.length; i++) {
              const v = (dataArr[i] - 128) / 128;
              sumSq += v * v;
            }
            const rms = Math.sqrt(sumSq / dataArr.length);
            liveMicLevelRef.current = rms;
            if (rms > peakMicLevelRef.current) peakMicLevelRef.current = rms;
            micMeterRafRef.current = window.requestAnimationFrame(pollLevel);
          };
          micMeterRafRef.current = window.requestAnimationFrame(pollLevel);
        }
      } catch {
        // non-fatal
      }

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) mediaChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(mediaChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size > 0) {
          recAudioBlobRef.current = blob;
          const reader = new FileReader();
          reader.onloadend = () => {
            if (typeof reader.result === 'string') setRecAudioUrl(reader.result);
          };
          reader.readAsDataURL(blob);
        }
      };

      recorder.start();
      setIsRecording(true);
      const startedAt = Date.now();
      recTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        if (elapsed >= 30) {
          setRecSeconds(30);
          if (peakMicLevelRef.current < 0.015) setRecQuietWarning(true);
          stopRecordingMedia();
        } else {
          setRecSeconds(elapsed);
        }
      }, 200);
    } catch {
      setRecMicError(
        'Microphone permission not granted — you can still type a heartfelt wish note & hang a golden keepsake!'
      );
    }
  }, [isRecording, stopRecordingMedia]);

  const handleToggleRecPreview = () => {
    if (!recAudioUrl) return;
    if (recPreviewPlaying && previewAudioRef.current) {
      previewAudioRef.current.pause();
      setRecPreviewPlaying(false);
      return;
    }
    const audio = new Audio(recAudioUrl);
    previewAudioRef.current = audio;
    audio.onended = () => setRecPreviewPlaying(false);
    audio.play().catch(() => {});
    setRecPreviewPlaying(true);
  };

  // Interactive 3D coin drag-to-spin + tap-to-play/flip on Showcase Zone
  const handleShowcasePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (animStateRef.current.phase !== 'idle') return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      startRotY: animStateRef.current.dragRotY,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleShowcasePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (animStateRef.current.phase !== 'idle') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    animStateRef.current.targetTiltY = nx * 0.32;
    animStateRef.current.targetTiltX = ny * 0.22;

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 8) {
        dragRef.current.moved = true;
      }
      animStateRef.current.dragRotY = dragRef.current.startRotY + dx * 0.015;
    }
  };

  const handleShowcasePointerUp = () => {
    const wasMoved = dragRef.current.moved;
    const wasActive = dragRef.current.active;
    dragRef.current.active = false;
    if (wasActive && !wasMoved && animStateRef.current.phase === 'idle') {
      if (mode === 'player' && wish?.audioDataUrl) {
        togglePlayWish();
      } else {
        handleFlipToggle();
      }
    } else if (wasActive && wasMoved) {
      const total = animStateRef.current.baseRotY + animStateRef.current.dragRotY;
      const snapped = Math.round(total / Math.PI) * Math.PI;
      setIsShowingBack(Math.abs(Math.round(snapped / Math.PI) % 2) === 1);
      gsap.to(animStateRef.current, {
        baseRotY: snapped,
        dragRotY: 0,
        duration: 0.45,
        ease: 'power2.out',
      });
    }
  };

  const handleShowcasePointerLeave = () => {
    animStateRef.current.targetTiltX = 0;
    animStateRef.current.targetTiltY = 0;
  };

  const handleFlipToggle = () => {
    if (animStateRef.current.phase !== 'idle') return;
    const nextBack = !isShowingBack;
    setIsShowingBack(nextBack);
    gsap.to(animStateRef.current, {
      baseRotY: animStateRef.current.baseRotY + Math.PI,
      dragRotY: 0,
      duration: 0.68,
      ease: 'power3.inOut',
      overwrite: 'auto',
    });
  };

  const handleSelectVideoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setVideoError(null);
    const check = validateMediaFileSize(file, 'video');
    if (!check.ok) {
      setVideoError(check.error);
      onToast(check.error);
      return;
    }
    if (videoPreviewUrlRef.current?.startsWith('blob:')) {
      URL.revokeObjectURL(videoPreviewUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    videoPreviewUrlRef.current = url;
    setVideoFile(file);
    setVideoPreviewUrl(url);
    setVideoDurationSec(0);
  };

  const handleClearVideo = () => {
    if (videoPreviewUrlRef.current?.startsWith('blob:')) {
      URL.revokeObjectURL(videoPreviewUrlRef.current);
    }
    videoPreviewUrlRef.current = null;
    setVideoFile(null);
    setVideoPreviewUrl(null);
    setVideoDurationSec(0);
    setVideoError(null);
  };

  const handleSelectPhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError(null);
    const check = validateMediaFileSize(file, 'image');
    if (!check.ok) {
      setPhotoError(check.error);
      onToast(check.error);
      return;
    }
    if (photoPreviewUrlRef.current?.startsWith('blob:')) {
      URL.revokeObjectURL(photoPreviewUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    photoPreviewUrlRef.current = url;
    setPhotoFile(file);
    setPhotoPreviewUrl(url);
  };

  const handleClearPhoto = () => {
    if (photoPreviewUrlRef.current?.startsWith('blob:')) {
      URL.revokeObjectURL(photoPreviewUrlRef.current);
    }
    photoPreviewUrlRef.current = null;
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    setPhotoError(null);
  };

  const birthdayMidnightPreset = useMemo(
    () => getNextBirthdayMidnightLocal(activeRecFriend?.birthday),
    [activeRecFriend?.birthday]
  );

  const handleHangWishOnTree = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetFriend = recRecipientId
      ? eligibleFriends.find((f) => f.id === recRecipientId)
      : undefined;
    if (!targetFriend) {
      onToast('Select a friend with a birthday or friendversary in the next 15 days');
      return;
    }

    let scheduledIso: string | undefined;
    if (scheduleEnabled) {
      const parsedDate = new Date(scheduledLocal);
      if (Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() <= Date.now() + 15_000) {
        onToast('Pick a future date & time to schedule your birthday wish');
        return;
      }
      scheduledIso = parsedDate.toISOString();
    }

    stopRecordingMedia();

    // Determine active attachment based on selected media tab (with graceful fallback to any attached media)
    let mediaType: 'audio' | 'video' | 'image' | undefined;
    let mediaFileToUpload: Blob | undefined;
    let audioDataUrl: string | undefined;
    let mediaDataUrl: string | undefined;
    let mediaMimeType: string | undefined;
    let mediaSizeBytes: number | undefined;
    let durationSec = 0;

    if (wishMediaTab === 'video' && videoFile && videoPreviewUrl) {
      mediaType = 'video';
      mediaFileToUpload = videoFile;
      mediaDataUrl = videoPreviewUrl;
      handedOffUrlRef.current = videoPreviewUrl;
      mediaMimeType = videoFile.type || 'video/mp4';
      mediaSizeBytes = videoFile.size;
      durationSec = videoDurationSec;
    } else if (wishMediaTab === 'photo' && photoFile && photoPreviewUrl) {
      mediaType = 'image';
      mediaFileToUpload = photoFile;
      mediaMimeType = photoFile.type || 'image/jpeg';
      mediaSizeBytes = photoFile.size;
      mediaDataUrl =
        photoFile.size <= 8 * 1024 * 1024 ? await blobToDataUrl(photoFile) : photoPreviewUrl;
      if (mediaDataUrl === photoPreviewUrl) handedOffUrlRef.current = photoPreviewUrl;
    } else if (wishMediaTab === 'audio' && recAudioUrl) {
      mediaType = 'audio';
      mediaFileToUpload = recAudioBlobRef.current ?? undefined;
      audioDataUrl = recAudioUrl;
      mediaMimeType = recAudioBlobRef.current?.type || 'audio/webm';
      mediaSizeBytes = recAudioBlobRef.current?.size;
      durationSec = Math.max(1, recSeconds);
    } else if (videoFile && videoPreviewUrl) {
      mediaType = 'video';
      mediaFileToUpload = videoFile;
      mediaDataUrl = videoPreviewUrl;
      handedOffUrlRef.current = videoPreviewUrl;
      mediaMimeType = videoFile.type || 'video/mp4';
      mediaSizeBytes = videoFile.size;
      durationSec = videoDurationSec;
    } else if (photoFile && photoPreviewUrl) {
      mediaType = 'image';
      mediaFileToUpload = photoFile;
      mediaMimeType = photoFile.type || 'image/jpeg';
      mediaSizeBytes = photoFile.size;
      mediaDataUrl =
        photoFile.size <= 8 * 1024 * 1024 ? await blobToDataUrl(photoFile) : photoPreviewUrl;
      if (mediaDataUrl === photoPreviewUrl) handedOffUrlRef.current = photoPreviewUrl;
    } else if (recAudioUrl) {
      mediaType = 'audio';
      mediaFileToUpload = recAudioBlobRef.current ?? undefined;
      audioDataUrl = recAudioUrl;
      mediaMimeType = recAudioBlobRef.current?.type || 'audio/webm';
      mediaSizeBytes = recAudioBlobRef.current?.size;
      durationSec = Math.max(1, recSeconds);
    }

    const cleanNote = recNote.trim();
    if (!mediaType && !cleanNote) {
      onToast('Record audio, attach a video or photo, or write a birthday wish message');
      return;
    }

    const senderLabel =
      identity.displayName && identity.displayName !== 'You' ? identity.displayName : 'You';

    const newWish: VoiceWish = {
      id: `wish_${Date.now()}`,
      senderId: 'me',
      senderName: senderLabel,
      senderPhoto:
        identity.avatarUrl ||
        createIllustratedAvatar('#215A45', '#133326', '#E4B38A', '#1E1A18', '#E5C472'),
      recipientId: targetFriend.id,
      recipientName: targetFriend.name,
      prompt: activeRecBdayDays <= 15 ? 'Birthday Wish' : 'Friendversary Wish',
      transcript: cleanNote || undefined,
      mediaType,
      audioDataUrl,
      mediaDataUrl,
      mediaMimeType,
      mediaSizeBytes,
      durationSec,
      hasVideoReel: false,
      scheduledFor: scheduledIso,
      slotIndex: slotIndex >= 0 ? slotIndex % WISH_TREE_SLOTS_PER_SIDE : wishesCount % WISH_TREE_SLOTS_PER_SIDE,
      createdAt: new Date().toISOString(),
    };

    const mediaWord =
      mediaType === 'video'
        ? 'video '
        : mediaType === 'image'
        ? 'photo '
        : mediaType === 'audio'
        ? 'audio '
        : '';

    flyBackAndFinish(() => {
      void onSaveWish(newWish, mediaFileToUpload);
      onToast(
        scheduledIso
          ? `Scheduled ${mediaWord}wish for ${newWish.recipientName} (${formatScheduledLabel(scheduledLocal)})`
          : `Sent ${mediaWord}wish for ${newWish.recipientName} — added to Timeline!`
      );
      onCloseComplete();
    });
  };

  const handleDownloadReelCard = () => {
    if (!wish) return;
    const c = document.createElement('canvas');
    c.width = 720;
    c.height = 1280;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const bg = ctx.createRadialGradient(360, 420, 40, 360, 640, 760);
    bg.addColorStop(0, '#27312D');
    bg.addColorStop(0.55, '#161B1B');
    bg.addColorStop(1, '#0E1212');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 720, 1280);

    ctx.strokeStyle = 'rgba(214,177,94,0.45)';
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 36, 648, 1208);

    ctx.fillStyle = '#E5C472';
    ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('FRIEND GROVE · WISH TREE KEEPSAKE', 360, 140);

    ctx.fillStyle = '#F4F1EA';
    ctx.font = '700 44px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`From ${wish.senderName}`, 360, 620);

    ctx.fillStyle = '#D6B15E';
    ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(wish.prompt, 360, 680);

    ctx.fillStyle = '#E8EFEA';
    ctx.font = 'italic 500 28px "Plus Jakarta Sans", sans-serif';
    const words = `"${wish.transcript}"`.split(' ');
    let line = '';
    let y = 765;
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > 540) {
        ctx.fillText(line, 360, y);
        line = w;
        y += 42;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, 360, y);

    ctx.fillStyle = '#8FA099';
    ctx.font = '600 20px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      wish.audioDataUrl && wish.durationSec > 0
        ? `VOICE WISH · ${formatSec(wish.durationSec)}`
        : 'WISH TREE KEEPSAKE',
      360,
      1140
    );

    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = `friend-grove-wish-${wish.senderName.toLowerCase()}.png`;
    a.click();
    onToast('Saved 9:16 keepsake card');
  };

  const soundwaveActive = mode === 'player' ? isPlaying : isRecording || recPreviewPlaying;
  const soundwaveProgress =
    mode === 'player' && wish
      ? elapsedSec / Math.max(1, wish.durationSec)
      : recSeconds / 30;

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={
        mode === 'player' && wish
          ? `Voice wish medallion from ${wish.senderName}`
          : '30-Second Voice Wish Medallion Studio'
      }
      className="absolute inset-0 z-50 flex flex-col overflow-hidden"
    >
      {/* Smooth Studio Depth-of-Field Scrim behind the flying 3D coin (defers blur until coin settles on low/mid Android!) */}
      <div
        className={`absolute inset-0 transition-opacity duration-350 ${
          getDevicePerfProfile().tier === 'high'
            ? 'bg-[#0D1010]/84 backdrop-blur-[9px]'
            : panelVisible && !isClosing
            ? 'bg-[#0D1010]/88 backdrop-blur-[5px]'
            : 'bg-[#0D1010]/90'
        } ${isClosing ? 'opacity-0' : 'opacity-100'}`}
        onClick={() => flyBackAndFinish(onCloseComplete)}
      />

      {/* Ambient Golden Glow Halo behind the zoomed-in 3D Brass Coin */}
      <div
        className={`pointer-events-none absolute left-1/2 top-[22%] -translate-x-1/2 -translate-y-1/2 w-[250px] h-[250px] rounded-full transition-all duration-300 ${
          panelVisible && !isClosing && !reelOpen
            ? 'opacity-100 scale-100'
            : 'opacity-0 scale-75'
        }`}
        style={{
          background:
            'radial-gradient(circle, rgba(214,177,94,0.22) 0%, rgba(214,177,94,0.06) 45%, rgba(0,0,0,0) 72%)',
        }}
      />

      {/* Full-bleed Three.js WebGL 3D Brass Coin Stage (hides cleanly when 9:16 reel overlay is open) */}
      <div
        ref={webglHostRef}
        className={`pointer-events-none absolute inset-0 z-10 transition-opacity duration-200 ${
          reelOpen ? 'opacity-0' : 'opacity-100'
        }`}
      />

      {/* Top Bar (generous clearance below iOS Dynamic Island / Android PWA status bar) */}
      <div
        className={`relative z-30 flex items-center justify-between gap-2 px-4 pt-[max(1.25rem,calc(env(safe-area-inset-top,0px)+1rem))] pb-1.5 transition-opacity duration-300 ${
          panelVisible && !isClosing ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <button
          type="button"
          onClick={() => flyBackAndFinish(onCloseComplete)}
          className="h-10 px-3.5 rounded-full bg-[#1B2222]/92 hover:bg-[#273131] active:scale-95 border border-white/15 text-[11px] font-medium text-[#F4F1EA] flex items-center gap-1.5 cursor-pointer transition shadow-md shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[#D6B15E]" />
          <span>Tree</span>
        </button>

        <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#FFE59C] flex items-center gap-1.5 truncate">
          {mode === 'player' && wish ? (
            <>
              <Volume2 className="w-3.5 h-3.5 text-[#D6B15E] shrink-0" />
              <span>{wish.audioDataUrl ? 'VOICE WISH KEEPSAKE' : 'WISH TREE KEEPSAKE'}</span>
            </>
          ) : (
            <>
              <span className="truncate">
                {activeRecFriend ? `FOR ${activeRecFriend.name}` : 'CHOOSE A FRIEND'}
                {activeRecOccasionSuffix}
              </span>
            </>
          )}
        </span>

        <div className="flex items-center gap-1.5 shrink-0">
          {mode === 'recorder' && (
            <span className="px-2 py-1 rounded-full bg-[#182420] border border-[#52B07A]/40 text-[9px] font-medium text-[#9EE2BA] flex items-center gap-1 shrink-0">
              <Lock className="w-2.5 h-2.5" />
              <span>E2EE</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => flyBackAndFinish(onCloseComplete)}
            aria-label="Close wish medallion"
            className="w-10 h-10 rounded-full bg-[#1B2222]/95 hover:bg-[#273131] active:scale-95 border border-[#D6B15E]/35 flex items-center justify-center text-[#F4F1EA] cursor-pointer transition shadow-lg"
          >
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>
      </div>

      {/* 9:16 CELEBRATION REEL OVERLAY */}
      {reelOpen && wish ? (
        <div className="relative z-30 flex-1 flex flex-col items-center justify-center px-5 pb-6 gap-4 fg-enter">
          <div className="relative w-full max-w-[290px] aspect-[9/16] max-h-[520px] rounded-[28px] overflow-hidden border border-[#E5C472]/55 bg-gradient-to-b from-[#1E2925] via-[#141919] to-[#0D1010] shadow-[0_24px_60px_rgba(0,0,0,0.9)] flex flex-col items-center justify-between p-6 text-center">
            <div className="text-[9.5px] font-mono uppercase tracking-[0.2em] text-[#E5C472]/85">
              9:16 CELEBRATION REEL
            </div>
            <div className="flex flex-col items-center gap-3">
              <div className="w-24 h-24 rounded-full p-1 bg-gradient-to-b from-[#FFE6A3] via-[#C6983A] to-[#6A4C15]">
                <img
                  src={wish.senderPhoto}
                  alt={wish.senderName}
                  className="w-full h-full rounded-full object-cover"
                />
              </div>
              <h3 className="fg-serif text-2xl font-semibold text-[#F4F1EA]">
                From {wish.senderName}
              </h3>
              <p className="text-[11px] text-[#D6B15E] font-medium">{wish.prompt}</p>
              <p className="fg-serif italic text-sm leading-relaxed text-[#E7EEEA] px-2">
                &ldquo;{wish.transcript}&rdquo;
              </p>
            </div>
            {wish.audioDataUrl ? (
              <button
                type="button"
                onClick={togglePlayWish}
                className="w-full py-2.5 rounded-full bg-gradient-to-r from-[#E5C472] to-[#C69B3D] text-[#141007] font-bold text-xs flex items-center justify-center gap-2 shadow cursor-pointer"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5 fill-current" />
                    <span>Pause Voice ({formatSec(elapsedSec)})</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Play Voice With Reel</span>
                  </>
                )}
              </button>
            ) : (
              <span className="text-[9.5px] font-mono uppercase tracking-[0.18em] text-[#8FA099]">
                WISH TREE KEEPSAKE
              </span>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setReelOpen(false)}
              className="px-4 py-2 rounded-full bg-white/[0.08] border border-white/15 text-xs font-semibold text-[#F4F1EA] cursor-pointer"
            >
              Back to 3D Coin
            </button>
            <button
              type="button"
              onClick={handleDownloadReelCard}
              className="px-4 py-2 rounded-full bg-[#D6B15E]/20 border border-[#D6B15E]/60 text-xs font-semibold text-[#FFE59C] flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Save 9:16 Card</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="relative z-20 flex-1 flex flex-col min-h-0">
          {/* UPPER HERO 3D BRASS COIN SHOWCASE — fluid dvh sizing adapts automatically to Android resizes-content with ZERO focus yank! */}
          <div
            ref={showcaseZoneRef}
            onPointerDown={handleShowcasePointerDown}
            onPointerMove={handleShowcasePointerMove}
            onPointerUp={handleShowcasePointerUp}
            onPointerCancel={handleShowcasePointerUp}
            onPointerLeave={handleShowcasePointerLeave}
            className="relative flex-none h-[clamp(108px,24dvh,228px)] flex items-center justify-center cursor-grab active:cursor-grabbing touch-none"
          >
            {/* 60fps Radial Soundwave Equalizer Ring framing the real 3D WebGL Coin */}
            <div
              className={`pointer-events-none h-full flex items-center justify-center transition-all duration-400 ${
                panelVisible && !isClosing
                  ? 'opacity-100 scale-100'
                  : 'opacity-0 scale-75'
              }`}
            >
              <RadialSoundwaveRing
                active={soundwaveActive}
                progress={soundwaveProgress}
                liveLevelRef={isRecording ? liveMicLevelRef : undefined}
                sizePx={210}
              />
            </div>

            {/* Subtle floating Flip & Play/Pause action pills at bottom edge of showcase */}
            <div
              className={`absolute bottom-1.5 inset-x-0 flex items-center justify-center gap-2 transition-all duration-350 ${
                panelVisible && !isClosing
                  ? 'opacity-100 translate-y-0'
                  : 'opacity-0 translate-y-2 pointer-events-none'
              }`}
            >
              {mode === 'player' && wish && Boolean(wish.audioDataUrl) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePlayWish();
                  }}
                  className="px-3 py-1 rounded-full bg-[#19201F]/90 border border-[#FFE08A]/65 text-[10px] font-semibold text-[#FFE59C] flex items-center gap-1.5 shadow cursor-pointer"
                >
                  {isPlaying ? (
                    <Pause className="w-3 h-3 fill-current" />
                  ) : (
                    <Play className="w-3 h-3 fill-current" />
                  )}
                  <span>{isPlaying ? 'Pause' : 'Play Voice'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleFlipToggle();
                }}
                className="px-2.5 py-1 rounded-full bg-white/[0.08] border border-white/15 text-[10px] font-medium text-[#D9E0DC] flex items-center gap-1 cursor-pointer"
              >
                <RotateCw className="w-3 h-3 text-[#D6B15E]" />
                <span>{isShowingBack ? 'Front' : 'Flip Coin'}</span>
              </button>
            </div>
          </div>

          {/* BOTTOM SMOKED-GLASS INTERACTIVE SHEET (flex-1 scrollable card -> smooth native typing on Android & iOS with ZERO glitch!) */}
          <div
            ref={sheetScrollRef}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              paddingBottom:
                'calc(max(1.1rem, env(safe-area-inset-bottom, 0px) + 0.75rem) + var(--fg-kb-inset, 0px))',
            }}
            className={`relative z-30 flex-1 min-h-0 px-4 pt-1 select-text transition-all duration-250 overflow-y-auto no-scrollbar ${
              panelVisible && !isClosing
                ? 'opacity-100 translate-y-0'
                : 'opacity-0 translate-y-8 pointer-events-none'
            }`}
          >
            {mode === 'player' && wish ? (
              <div className="w-full rounded-[26px] bg-[#161C1C]/94 border border-[#D6B15E]/35 p-4 space-y-3 shadow-[0_18px_48px_rgba(0,0,0,0.88)] backdrop-blur-xl">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#D6B15E]">
                      FOR {wish.recipientName}
                    </div>
                    <h3 className="fg-serif text-xl font-semibold text-[#F4F1EA]">
                      From {wish.senderName}
                    </h3>
                  </div>
                  {wish.audioDataUrl ? (
                    <span className="px-2.5 py-1 rounded-full bg-[#242B2A] border border-[#D6B15E]/35 font-mono text-[11px] text-[#FFE59C]">
                      {formatSec(elapsedSec)} / {formatSec(wish.durationSec)}
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-full bg-[#242B2A] border border-[#D6B15E]/25 font-mono text-[10px] uppercase tracking-[0.08em] text-[#D6B15E]">
                      Written Wish
                    </span>
                  )}
                </div>

                <div className="text-[11px] font-medium text-[#D6B15E]/90 bg-[#D6B15E]/10 border border-[#D6B15E]/20 rounded-xl px-3 py-1.5">
                  {wish.prompt}
                </div>

                <p className="text-xs leading-relaxed text-[#E2EAE6] italic">
                  &ldquo;{wish.transcript}&rdquo;
                </p>

                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setReelOpen(true)}
                    className="min-h-[40px] px-3 rounded-2xl bg-white/[0.06] border border-white/15 text-[#F4F1EA] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Film className="w-3.5 h-3.5 text-[#D6B15E]" />
                    <span>9:16 Video Reel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopPlayback();
                      setRecRecipientId(wish.senderId);
                      setMode('recorder');
                    }}
                    className="min-h-[40px] px-3 rounded-2xl bg-gradient-to-r from-[#E5C472] to-[#C69B3D] text-[#141007] text-xs font-bold flex items-center justify-center gap-1.5 shadow cursor-pointer"
                  >
                    <Reply className="w-3.5 h-3.5" />
                    <span>Send Reply Wish</span>
                  </button>
                </div>

                <div className="flex items-center justify-between pt-1.5 border-t border-white/10">
                  {wish.audioDataUrl ? (
                    <button
                      type="button"
                      onClick={togglePlayWish}
                      className="text-[11px] font-semibold text-[#FFE59C] flex items-center gap-1.5 cursor-pointer"
                    >
                      {isPlaying ? (
                        <Pause className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      )}
                      <span>{isPlaying ? 'Pause audio' : 'Play voice recording'}</span>
                    </button>
                  ) : (
                    <span className="text-[10.5px] text-[#8E9B96]">Wish Tree note</span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const id = wish.id;
                      flyBackAndFinish(() => {
                        onDeleteWish(id);
                        onCloseComplete();
                      });
                    }}
                    className="text-[11px] text-[#9BA7A2] hover:text-rose-400 flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleHangWishOnTree}
                className="w-full rounded-[26px] bg-[#161C1C]/94 border border-[#D6B15E]/35 p-3.5 space-y-2.5 shadow-[0_18px_48px_rgba(0,0,0,0.88)] backdrop-blur-xl"
              >
                {/* Friend Selector Strip — strictly friends with birthdays/friendversaries within 15 days */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {eligibleFriends.length === 0 ? (
                    <span className="text-[11px] text-[#9BA7A2] px-1 py-1">
                      No birthdays or friendversaries in the next 15 days.
                    </span>
                  ) : (
                    eligibleFriends.map((f) => {
                      const bDays = daysUntilAnnualDate(f.birthday);
                      const aDays = daysUntilRealAnniversary(f.anniversary);
                      const badge =
                        bDays <= 15
                          ? bDays === 0
                            ? 'Today'
                            : `${bDays}d`
                          : aDays === 0
                          ? 'Anniv'
                          : `${aDays}d`;
                      const active = recRecipientId === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setRecRecipientId(f.id)}
                          className={`shrink-0 pl-1 pr-2.5 py-1 rounded-full text-[10.5px] font-medium flex items-center gap-1.5 transition cursor-pointer ${
                            active
                              ? 'bg-[#292316] border border-[#FFE08A] text-[#FFE59C]'
                              : 'bg-[#1D2424] border border-white/10 text-[#C9D3CE]'
                          }`}
                        >
                          <BrassMedallionAvatar
                            src={f.photo}
                            alt={f.name}
                            size="xs"
                          />
                          <span>{f.name}</span>
                          <span className="text-[9px] font-mono text-[#F8C86C]">{badge}</span>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* 3 Birthday Media Modes: Audio | Video (<= 200 MB) | Photo (<= 15 MB) */}
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'audio', label: 'Audio', icon: Mic, ready: Boolean(recAudioUrl) },
                      { id: 'video', label: 'Video', icon: Video, ready: Boolean(videoFile) },
                      { id: 'photo', label: 'Photo', icon: ImageIcon, ready: Boolean(photoFile) },
                    ] as const
                  ).map((tab) => {
                    const Icon = tab.icon;
                    const active = wishMediaTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setWishMediaTab(tab.id)}
                        className={`relative h-9 px-2 rounded-2xl text-[11px] font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                          active
                            ? 'bg-[#262115] border border-[#FFE08A]/85 text-[#FFF2C9] shadow-[0_0_12px_rgba(214,177,94,0.2)]'
                            : 'bg-[#1C2222]/90 border border-white/10 text-[#9DA9A4] hover:text-[#E2EAE6]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{tab.label}</span>
                        {tab.ready && (
                          <span
                            aria-hidden="true"
                            className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Hidden file pickers for Birthday Video (<= 200 MB) & Photo (<= 15 MB) */}
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/*"
                  onChange={handleSelectVideoFile}
                  className="hidden"
                />
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleSelectPhotoFile}
                  className="hidden"
                />

                {/* Active Media Composer Area */}
                {wishMediaTab === 'audio' && (
                  <div className="flex flex-col items-center gap-1.5 pt-0.5">
                    <div className="font-mono text-xs font-semibold text-[#FFE59C] tracking-wider">
                      {formatSec(recSeconds)} <span className="text-[#8B9893]">/ 0:30</span>
                    </div>
                    <div className="flex items-center gap-4">
                      <button
                        type="button"
                        disabled={!recAudioUrl || isRecording}
                        onClick={handleToggleRecPreview}
                        className="min-w-[76px] h-8 px-3 rounded-full bg-[#1E2625] disabled:opacity-40 border border-white/15 text-[11px] font-semibold text-[#F4F1EA] flex items-center justify-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                      >
                        {recPreviewPlaying ? (
                          <Pause className="w-3 h-3 fill-current text-[#E5C472]" />
                        ) : (
                          <Play className="w-3 h-3 fill-current text-[#E5C472]" />
                        )}
                        <span>{recPreviewPlaying ? 'Pause' : 'Replay'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleToggleRecord}
                        aria-label={
                          isRecording ? 'Stop recording' : 'Start 30-second voice recording'
                        }
                        className={`w-12 h-12 rounded-full flex items-center justify-center transition-transform active:scale-95 cursor-pointer shadow-[0_6px_20px_rgba(0,0,0,0.85)] ring-2 ${
                          isRecording
                            ? 'bg-rose-500 text-white ring-rose-300/70 animate-pulse'
                            : 'bg-gradient-to-b from-[#FFE59C] via-[#C99B3D] to-[#7A591B] text-[#141007] ring-[#FFE08A]/50'
                        }`}
                      >
                        {isRecording ? (
                          <Square className="w-4 h-4 fill-current" />
                        ) : (
                          <Mic className="w-5 h-5" />
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={(recSeconds === 0 && !recAudioUrl) || isRecording}
                        onClick={() => {
                          setRecAudioUrl(undefined);
                          recAudioBlobRef.current = null;
                          setRecSeconds(0);
                          setRecQuietWarning(false);
                        }}
                        className="min-w-[76px] h-8 px-3 rounded-full bg-[#1E2625] disabled:opacity-40 border border-white/15 text-[11px] font-semibold text-[#F4F1EA] flex items-center justify-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <RotateCcw className="w-3 h-3 text-[#E5C472]" />
                        <span>Retry</span>
                      </button>
                    </div>

                    {recQuietWarning && !isRecording && (
                      <p className="text-[10px] text-amber-300 text-center bg-amber-500/10 border border-amber-400/30 rounded-xl px-2.5 py-1">
                        That sounded very quiet — tap Retry or send as-is.
                      </p>
                    )}

                    {recMicError && (
                      <p className="text-[10px] text-amber-300 text-center bg-amber-500/10 border border-amber-400/30 rounded-xl px-2.5 py-1">
                        {recMicError}
                      </p>
                    )}
                  </div>
                )}

                {wishMediaTab === 'video' && (
                  <div className="space-y-1.5">
                    {videoFile && videoPreviewUrl ? (
                      <div className="rounded-2xl bg-[#111515] border border-[#D6B15E]/35 p-2 space-y-2">
                        <video
                          src={videoPreviewUrl}
                          controls
                          playsInline
                          onLoadedMetadata={(ev) => {
                            const dur = ev.currentTarget.duration;
                            if (Number.isFinite(dur) && dur > 0) {
                              setVideoDurationSec(Math.round(dur));
                            }
                          }}
                          className="w-full max-h-40 rounded-xl bg-black object-contain"
                        />
                        <div className="flex items-center justify-between gap-2 px-1">
                          <span className="text-[10.5px] text-[#D7E0DC] truncate">
                            {videoFile.name} ·{' '}
                            <span className="font-mono text-[#E5C472]">
                              {formatBytes(videoFile.size)}
                            </span>
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => videoInputRef.current?.click()}
                              className="px-2 py-0.5 rounded-full bg-white/[0.08] text-[10px] font-medium text-[#F4F1EA] cursor-pointer"
                            >
                              Change
                            </button>
                            <button
                              type="button"
                              onClick={handleClearVideo}
                              className="px-2 py-0.5 rounded-full bg-rose-500/15 text-[10px] font-medium text-rose-300 cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => videoInputRef.current?.click()}
                        className="w-full py-4 px-3 rounded-2xl border border-dashed border-[#D6B15E]/45 bg-[#1B2222]/75 hover:bg-[#222B2B] transition flex flex-col items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded-full bg-[#262115] border border-[#D6B15E]/50 flex items-center justify-center text-[#FFE59C]">
                          <Upload className="w-4 h-4" />
                        </div>
                        <span className="text-xs font-semibold text-[#F4F1EA]">
                          Select or Record Birthday Video
                        </span>
                        <span className="text-[10px] font-mono text-[#9BA7A2]">
                          Max {MAX_VIDEO_UPLOAD_MB} MB · End-to-end encrypted
                        </span>
                      </button>
                    )}

                    {videoError && (
                      <p className="text-[10.5px] text-rose-300 text-center bg-rose-500/12 border border-rose-400/35 rounded-xl px-2.5 py-1.5">
                        {videoError}
                      </p>
                    )}
                  </div>
                )}

                {wishMediaTab === 'photo' && (
                  <div className="space-y-1.5">
                    {photoFile && photoPreviewUrl ? (
                      <div className="rounded-2xl bg-[#111515] border border-[#D6B15E]/35 p-2 space-y-2">
                        <img
                          src={photoPreviewUrl}
                          alt="Birthday photo preview"
                          className="w-full max-h-40 rounded-xl object-cover"
                        />
                        <div className="flex items-center justify-between gap-2 px-1">
                          <span className="text-[10.5px] text-[#D7E0DC] truncate">
                            {photoFile.name} ·{' '}
                            <span className="font-mono text-[#E5C472]">
                              {formatBytes(photoFile.size)}
                            </span>
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => photoInputRef.current?.click()}
                              className="px-2 py-0.5 rounded-full bg-white/[0.08] text-[10px] font-medium text-[#F4F1EA] cursor-pointer"
                            >
                              Change
                            </button>
                            <button
                              type="button"
                              onClick={handleClearPhoto}
                              className="px-2 py-0.5 rounded-full bg-rose-500/15 text-[10px] font-medium text-rose-300 cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="w-full py-4 px-3 rounded-2xl border border-dashed border-[#D6B15E]/45 bg-[#1B2222]/75 hover:bg-[#222B2B] transition flex flex-col items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded-full bg-[#262115] border border-[#D6B15E]/50 flex items-center justify-center text-[#FFE59C]">
                          <ImageIcon className="w-4 h-4" />
                        </div>
                        <span className="text-xs font-semibold text-[#F4F1EA]">
                          Select or Snap Birthday Photo
                        </span>
                        <span className="text-[10px] font-mono text-[#9BA7A2]">
                          Max {MAX_IMAGE_UPLOAD_MB} MB · End-to-end encrypted
                        </span>
                      </button>
                    )}

                    {photoError && (
                      <p className="text-[10.5px] text-rose-300 text-center bg-rose-500/12 border border-rose-400/35 rounded-xl px-2.5 py-1.5">
                        {photoError}
                      </p>
                    )}
                  </div>
                )}

                <input
                  type="text"
                  enterKeyHint="done"
                  value={recNote}
                  onChange={(e) => setRecNote(e.target.value)}
                  onFocus={() => {
                    // Gently scroll ONLY the inner bottom sheet after keyboard settles (zero DOM collapse, zero focus fight!)
                    window.setTimeout(() => {
                      const scroller = sheetScrollRef.current;
                      if (scroller) {
                        scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
                      }
                    }, 260);
                  }}
                  onBlur={() => {
                    window.setTimeout(() => {
                      syncWebglSizeRef.current();
                    }, 180);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="Write your birthday wish message..."
                  maxLength={300}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-[#202727] border border-white/10 text-base sm:text-xs text-[#F4F1EA] placeholder:text-[#7A8782] focus:outline-none focus:border-[#D6B15E] select-text"
                />

                {/* Delivery Timing: Send Now vs Schedule for Birthday */}
                <div className="rounded-2xl bg-[#1A2121]/90 border border-white/10 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#DCE4E0] flex items-center gap-1.5">
                      <CalendarClock className="w-3.5 h-3.5 text-[#E5C472]" />
                      <span>Delivery</span>
                    </span>
                    <div className="flex items-center gap-1 bg-[#121717] p-0.5 rounded-full border border-white/10">
                      <button
                        type="button"
                        onClick={() => setScheduleEnabled(false)}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-semibold transition cursor-pointer ${
                          !scheduleEnabled
                            ? 'bg-[#2B2416] text-[#FFE59C] border border-[#D6B15E]/60'
                            : 'text-[#8E9B96]'
                        }`}
                      >
                        Send Now
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setScheduleEnabled(true);
                          if (birthdayMidnightPreset) {
                            setScheduledLocal(birthdayMidnightPreset);
                          }
                        }}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-semibold transition cursor-pointer ${
                          scheduleEnabled
                            ? 'bg-[#2B2416] text-[#FFE59C] border border-[#D6B15E]/60'
                            : 'text-[#8E9B96]'
                        }`}
                      >
                        Schedule
                      </button>
                    </div>
                  </div>

                  {scheduleEnabled && (
                    <div className="space-y-1.5 pt-0.5">
                      <input
                        type="datetime-local"
                        value={scheduledLocal}
                        min={toLocalDatetimeInput(new Date())}
                        onChange={(e) => setScheduledLocal(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#121717] border border-[#D6B15E]/35 text-xs text-[#F4F1EA] focus:outline-none focus:border-[#FFE08A]"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] text-[#9BA7A2] truncate">
                          Delivers {formatScheduledLabel(scheduledLocal)}
                        </span>
                        {birthdayMidnightPreset && (
                          <button
                            type="button"
                            onClick={() => setScheduledLocal(birthdayMidnightPreset)}
                            className="shrink-0 text-[10px] font-semibold text-[#FFE59C] hover:underline cursor-pointer"
                          >
                            Birthday 12:00 AM
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={!activeRecFriend}
                  className="w-full min-h-[42px] rounded-full bg-gradient-to-r from-[#E5C472] to-[#C69B3D] disabled:opacity-45 disabled:cursor-not-allowed text-[#141007] font-bold text-xs uppercase tracking-[0.1em] flex items-center justify-center gap-1.5 shadow hover:brightness-105 active:scale-[0.98] transition cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {activeRecFriend
                      ? `${scheduleEnabled ? 'Schedule' : 'Send'} ${
                          wishMediaTab === 'video' && videoFile
                            ? 'Video '
                            : wishMediaTab === 'photo' && photoFile
                            ? 'Photo '
                            : wishMediaTab === 'audio' && recAudioUrl
                            ? 'Audio '
                            : ''
                        }Wish for ${activeRecFriend.name}`
                      : eligibleFriends.length > 0
                      ? 'Select a Friend Above'
                      : 'No Upcoming Occasion (15d)'}
                  </span>
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default WishCoinFlipModal;
