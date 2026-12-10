import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import gsap from 'gsap';
import {
  Calendar,
  Camera,
  Check,
  Gift,
  Heart,
  MessageCircle,
  RotateCw,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { DeviceIdentity, Friend } from '../types';
import { BUDDED_COIN_SLOTS } from '../data/groveGeometry';
import { createIllustratedAvatar } from '../data/catalog';
import { createServerInviteCode, joinBackendSession } from '../lib/apiClient';
import { getDevicePerfProfile } from '../lib/perfTier';
import {
  acquireCoinWebGLStage,
  acquireCoinWebGLStageSync,
  allocateCoinSessionId,
  createDarkStudioEnvironment,
  createFallbackCoin,
  getDefaultBrassPortraitMap,
  loadPortraitCanvasTexture,
  preloadBrassCoinModel,
  releaseCoinWebGLStage,
  warmCoinWebGLStage,
  type CoinWebGLSession,
} from '../lib/coinWebGLPool';
import { Button } from './ui/primitives';
import { PhotoCropModal } from './PhotoCropModal';

export {
  createDarkStudioEnvironment,
  createFallbackCoin,
  getDefaultBrassPortraitMap,
  loadPortraitCanvasTexture,
  preloadBrassCoinModel,
  warmCoinWebGLStage,
};

export interface CoinOriginMetrics {
  cx: number;
  cy: number;
  diam: number;
}

export interface CoinFlipStage3DProps {
  slotIndex: number;
  friend: Friend | null;
  origin: CoinOriginMetrics;
  clusterId?: string;
  clusterName?: string;
  hostDisplayName?: string;
  identity?: DeviceIdentity;
  onCloseComplete: () => void;
  onSave: (friend: Friend, igniteBranch: boolean) => void;
  onDelete?: (id: string) => void;
  onOpenChat: (friendId: string) => void;
  onOpenGifting?: (friendId: string) => void;
}

export const CoinFlipStage3D: React.FC<CoinFlipStage3DProps> = ({
  slotIndex,
  friend,
  origin,
  clusterId,
  clusterName,
  hostDisplayName,
  identity,
  onCloseComplete,
  onSave,
  onDelete,
  onOpenChat,
  onOpenGifting,
}) => {
  const slotSpec = clusterId
    ? {
        branchName: `${clusterName || 'Cluster'} #${slotIndex + 1}`,
        clockLabel: clusterName || 'Cluster',
      }
    : (BUDDED_COIN_SLOTS[slotIndex] ?? BUDDED_COIN_SLOTS[0]);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const webglHostRef = useRef<HTMLDivElement | null>(null);
  const showcaseZoneRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState(friend?.name ?? '');
  const [birthday, setBirthday] = useState<string>(friend?.birthday ?? '');
  const [anniversary, setAnniversary] = useState(
    friend?.anniversary ?? new Date().toISOString().slice(0, 10)
  );
  // Empty slot starts with no custom photo so the authentic radial-brushed brass dish is visible until user uploads or saves
  const [photo, setPhoto] = useState<string>(friend?.photo ?? '');
  const [customPhotoOverride, setCustomPhotoOverride] = useState<boolean>(
    Boolean(friend?.customPhoto)
  );
  const [pendingCropSrc, setPendingCropSrc] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [inviteSent, setInviteSent] = useState(Boolean(friend?.invitedAt));
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const mintedCodeRef = useRef<string | null>(null);
  const mintPromiseRef = useRef<Promise<string | null> | null>(null);
  const [isShowingBack, setIsShowingBack] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [panelVisible, setPanelVisible] = useState(false);

  // Refs shared with Three.js render loop & GSAP timelines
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
    heroZ: 1.45,
    heroScale: 0.92,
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

  const willGlow = Boolean(friend || name.trim() || inviteSent);

  // Apply live portrait photo (or revert to Blender radial-brushed brass) onto the 3D coin front face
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
        // Satin printed enamel portrait inside metallic brass bezel (rich colors, zero glare washout!)
        portraitMatRef.current.metalness = 0.04;
        portraitMatRef.current.roughness = 0.56;
        portraitMatRef.current.envMapIntensity = 0.35;
        portraitMatRef.current.color.setHex(0xffffff);
        portraitMatRef.current.needsUpdate = true;

        // Celebratory 360° shimmer spin when user uploads a new portrait!
        if (spinCelebrate && animStateRef.current.phase === 'idle') {
          setIsShowingBack(false);
          gsap.to(animStateRef.current, {
            baseRotY: Math.round(animStateRef.current.baseRotY / (Math.PI * 2)) * Math.PI * 2 + Math.PI * 2,
            dragRotY: 0,
            duration: 0.82,
            ease: 'power3.out',
            overwrite: 'auto',
          });
        }
      })
      .catch(() => {
        // Keep current texture on error
      });
  }, []);

  // Re-apply texture whenever photo state changes after mount
  useEffect(() => {
    if (portraitMatRef.current) {
      applyCoinTexture(photo, false);
    }
  }, [photo, applyCoinTexture]);

  // Acquire the persistent pre-compiled Three.js WebGL stage & launch the 3D coin flip (< 1ms init, StrictMode-safe!)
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
        ? zoneRect.top - rootRect.top + zoneRect.height * 0.45
        : h * 0.21;
      const targetDiamPx = Math.min(w * 0.43, (zoneRect?.height ?? h * 0.28) * 0.72, 186);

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

      if (photo) {
        applyCoinTexture(photo, false);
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

      tl.to(
        wrapper.rotation,
        {
          x: -0.42,
          z: slotIndex < 4 ? -0.22 : 0.22,
          duration: 0.3,
          ease: 'power2.out',
        },
        0
      )
        .to(
          wrapper.rotation,
          {
            x: 0.14,
            z: slotIndex < 4 ? 0.06 : -0.06,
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

      ro = new ResizeObserver(() => {
        if (disposed || !rootEl) return;
        const w = Math.max(1, rootEl.clientWidth);
        const h = Math.max(1, rootEl.clientHeight);
        // Always update camera aspect & renderer size so 3D coin never squashes when mobile keyboard resizes viewport!
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        computeMetrics(w, h);
        if (animStateRef.current.phase === 'idle' && coinGroupRef.current) {
          coinGroupRef.current.position.y = animStateRef.current.heroY;
          coinGroupRef.current.scale.setScalar(animStateRef.current.heroScale);
        }
        renderer.render(scene, camera);
      });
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

          curWrapper.position.y = curSt.heroY + Math.sin(t * 2.1) * 0.032;
          curWrapper.rotation.y =
            curSt.baseRotY + curSt.dragRotY + curSt.curTiltY + Math.sin(t * 1.15) * 0.07;
          curWrapper.rotation.x = 0.05 + curSt.curTiltX + Math.cos(t * 1.4) * 0.035;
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

  // Smooth reverse 3D flip & fly-back onto the exact branch tip!
  const flyBackAndFinish = useCallback(
    (afterReturn: () => void) => {
      if (isClosing) return;
      (document.activeElement as HTMLElement | null)?.blur?.();
      window.scrollTo(0, 0);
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

      // Snap target rotation cleanly to full 360° multiple so front face lands flush on the wreath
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
    [isClosing]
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

  // Interactive 3D coin drag-to-spin & tap-to-edit-photo on showcase zone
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

  const handleShowcasePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const wasMoved = dragRef.current.moved;
    const wasActive = dragRef.current.active;
    dragRef.current.active = false;
    if (wasActive && !wasMoved && animStateRef.current.phase === 'idle') {
      // Tap directly on the zoomed-in 3D coin -> open image editor; tap empty dark margin around coin -> close cleanly!
      const rect = e.currentTarget.getBoundingClientRect();
      const coinCx = rect.left + rect.width * 0.5;
      const coinCy = rect.top + rect.height * 0.45;
      const coinR = Math.min(rect.width * 0.43, rect.height * 0.72, 186) * 0.5 + 18;
      const dist = Math.hypot(e.clientX - coinCx, e.clientY - coinCy);
      if (dist <= coinR) {
        fileInputRef.current?.click();
      } else {
        flyBackAndFinish(onCloseComplete);
      }
    } else if (wasActive && wasMoved) {
      // Gently settle near front or back face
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

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        (document.activeElement as HTMLElement | null)?.blur?.();
        setPendingCropSrc(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const ensureServerInviteCode = useCallback(async (): Promise<string | null> => {
    if (mintedCodeRef.current) return mintedCodeRef.current;
    if (mintPromiseRef.current) return mintPromiseRef.current;

    const promise = (async () => {
      try {
        if (identity) {
          await joinBackendSession(identity);
        }
        const created = await createServerInviteCode({
          slotIndex,
          clusterId,
          clusterName,
          friendHint: name.trim() || friend?.name || undefined,
        });
        mintedCodeRef.current = created.code;
        return created.code;
      } catch {
        return null;
      } finally {
        mintPromiseRef.current = null;
      }
    })();

    mintPromiseRef.current = promise;
    return promise;
  }, [identity, slotIndex, clusterId, clusterName, name, friend?.name]);

  // Pre-mint a real server FGR-XXXXXX invite code while the 3D coin flips in,
  // so tapping WhatsApp or Copy Invite works synchronously with zero popup blocking on mobile!
  useEffect(() => {
    if (friend?.joined) return;
    void ensureServerInviteCode();
  }, [ensureServerInviteCode, friend?.joined]);

  const formatInvitePayload = useCallback(
    (inviteCode: string) => {
      const sender = (
        hostDisplayName && hostDisplayName !== 'You'
          ? hostDisplayName
          : identity?.displayName && identity.displayName !== 'You'
          ? identity.displayName
          : 'Friend'
      ).trim();
      const circleLabel = clusterId ? `${clusterName || 'Group'} circle` : 'Inner Circle';
      const params = new URLSearchParams({
        join: inviteCode,
        from: sender,
        circle: circleLabel,
      });
      const inviteUrl = `${window.location.origin}/?${params.toString()}`;
      const inviteText = `${sender} invites you to their ${circleLabel} on Friend Grove — tap this link to join: ${inviteUrl}`;
      return { inviteUrl, inviteText };
    },
    [hostDisplayName, identity?.displayName, clusterId, clusterName]
  );

  const handleCopyInvite = async () => {
    setInviteError(null);
    setInviteBusy(true);
    try {
      const code = await ensureServerInviteCode();
      if (!code) {
        setInviteError('Server unreachable — make sure the Friend Grove server is running.');
        return;
      }
      const { inviteText } = formatInvitePayload(code);
      try {
        await navigator.clipboard.writeText(inviteText);
      } catch {
        // Fallback clipboard copy for mobile WebViews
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
      setCopiedInvite(true);
      setInviteSent(true);
      window.setTimeout(() => setCopiedInvite(false), 2400);
    } finally {
      setInviteBusy(false);
    }
  };

  const handleWhatsAppInvite = async () => {
    setInviteError(null);
    // Synchronous open when pre-minted code is already ready (immune to iOS Safari popup blocker!)
    if (mintedCodeRef.current) {
      const { inviteText } = formatInvitePayload(mintedCodeRef.current);
      setInviteSent(true);
      window.open(
        `https://wa.me/?text=${encodeURIComponent(inviteText)}`,
        '_blank',
        'noopener,noreferrer'
      );
      return;
    }

    setInviteBusy(true);
    try {
      const code = await ensureServerInviteCode();
      if (!code) {
        setInviteError('Server unreachable — make sure the Friend Grove server is running.');
        return;
      }
      const { inviteText } = formatInvitePayload(code);
      setInviteSent(true);
      const waUrl = `https://wa.me/?text=${encodeURIComponent(inviteText)}`;
      const popup = window.open(waUrl, '_blank', 'noopener,noreferrer');
      if (!popup) {
        window.location.href = waUrl;
      }
    } finally {
      setInviteBusy(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim() || (inviteSent ? `Invited #${slotIndex + 1}` : 'Close Friend');
    const finalPhoto =
      photo || createIllustratedAvatar('#D6B15E', '#8C6723', '#E8B886', '#1F2937', '#294834');
    const nextFriend: Friend = friend
      ? {
          ...friend,
          name: trimmed,
          birthday,
          anniversary,
          photo: finalPhoto,
          customPhoto: customPhotoOverride || friend.customPhoto,
          slotIndex,
          clusterId,
          invitedAt: inviteSent ? friend.invitedAt ?? new Date().toISOString() : friend.invitedAt,
        }
      : {
          id: `friend_${Date.now()}`,
          name: trimmed,
          birthday,
          anniversary,
          photo: finalPhoto,
          customPhoto: customPhotoOverride,
          joined: false,
          slotIndex,
          clusterId,
          invitedAt: new Date().toISOString(),
        };

    flyBackAndFinish(() => {
      onSave(nextFriend, true);
    });
  };

  const handleRemoveFriend = () => {
    if (!friend || !onDelete) return;
    flyBackAndFinish(() => {
      onDelete(friend.id);
    });
  };

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={friend ? `Edit ${friend.name}'s brass coin` : `Invite to ${slotSpec.branchName} brass coin`}
      className="absolute inset-0 z-50 flex flex-col overflow-hidden"
    >
      {/* Smooth Studio Depth-of-Field Scrim behind the flying 3D coin (defers blur until coin settles on low/mid Android!) */}
      <div
        className={`absolute inset-0 transition-opacity duration-350 ${
          getDevicePerfProfile().tier === 'high'
            ? 'bg-[#0D1010]/82 backdrop-blur-[8px]'
            : panelVisible && !isClosing
            ? 'bg-[#0D1010]/86 backdrop-blur-[5px]'
            : 'bg-[#0D1010]/88'
        } ${isClosing ? 'opacity-0' : 'opacity-100'}`}
        onClick={() => flyBackAndFinish(onCloseComplete)}
      />

      {/* Full-Stage Live Three.js WebGL Canvas rendering the Blender 3D Brass Coin */}
      <div ref={webglHostRef} className="absolute inset-0 z-10 pointer-events-none" />

      {/* Foreground Aligned Layout: Safe-Area Top Header + Interactive 3D Coin Showcase + Glass Edit Sheet */}
      <div className="relative z-20 flex-1 flex flex-col min-h-0 pointer-events-none">
        {/* Top Bar (clears iOS Dynamic Island / Notch & Android PWA status bar with generous touch clearance) */}
        <div
          className={`flex items-center justify-between px-4 pt-[max(1.25rem,calc(env(safe-area-inset-top,0px)+1rem))] pb-1.5 transition-all duration-300 pointer-events-auto ${
            panelVisible && !isClosing
              ? 'opacity-100 translate-y-0'
              : 'opacity-0 -translate-y-2'
          }`}
        >
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#151A1A]/90 border border-[#D6B15E]/35 shadow-md">
            <span
              className={`w-2 h-2 rounded-full ${
                willGlow
                  ? 'bg-[#FFD36B] shadow-[0_0_10px_#FFBF3C]'
                  : 'bg-white/30'
              }`}
            />
            <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#F4F1EA]">
              Branch {String(slotIndex + 1).padStart(2, '0')} · {slotSpec.clockLabel}
            </span>
          </div>

          <button
            type="button"
            onClick={() => flyBackAndFinish(onCloseComplete)}
            aria-label="Close and return coin"
            className="w-11 h-11 rounded-full bg-[#1B2222]/95 hover:bg-[#273131] active:scale-95 border border-[#D6B15E]/35 flex items-center justify-center text-[#F4F1EA] transition cursor-pointer shadow-lg"
          >
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Upper Interactive 3D Coin Showcase Window (Tap Coin = Edit Photo · Tap Margin = Close · Drag = Spin 3D) */}
        <div
          ref={showcaseZoneRef}
          onPointerDown={handleShowcasePointerDown}
          onPointerMove={handleShowcasePointerMove}
          onPointerUp={handleShowcasePointerUp}
          onPointerCancel={handleShowcasePointerUp}
          onPointerLeave={handleShowcasePointerLeave}
          className="relative flex-none h-[clamp(164px,25vh,224px)] w-full flex flex-col items-center justify-end pb-2.5 pointer-events-auto cursor-grab active:cursor-grabbing touch-none"
        >
          {/* Ambient Golden Glow Halo locked behind the zoomed-in 3D Brass Coin */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute left-1/2 top-[45%] -translate-x-1/2 -translate-y-1/2 w-[240px] h-[240px] rounded-full transition-all duration-500 -z-10 ${
              panelVisible && !isClosing ? 'opacity-100 scale-100' : 'opacity-0 scale-75'
            }`}
            style={{
              background: willGlow
                ? 'radial-gradient(circle, rgba(246,196,76,0.34) 0%, rgba(214,177,94,0.12) 45%, rgba(0,0,0,0) 72%)'
                : 'radial-gradient(circle, rgba(214,177,94,0.16) 0%, rgba(214,177,94,0.04) 48%, rgba(0,0,0,0) 72%)',
            }}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handlePhotoUpload}
          />

          {/* Cleanly aligned 3D Coin Quick Controls directly beneath the floating brass coin */}
          <div
            className={`flex items-center gap-2 transition-all duration-300 ${
              panelVisible && !isClosing
                ? 'opacity-100 translate-y-0'
                : 'opacity-0 translate-y-2 pointer-events-none'
            }`}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-8 px-3.5 rounded-full bg-gradient-to-r from-[#E6C574] to-[#C89B3B] text-[#141007] text-[11px] font-bold flex items-center gap-1.5 shadow-[0_4px_16px_rgba(214,177,94,0.4)] hover:brightness-105 active:scale-95 transition cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{photo ? 'Change Photo' : 'Add Photo'}</span>
            </button>

            <button
              type="button"
              onClick={handleFlipToggle}
              className="h-8 px-3 rounded-full bg-[#181E1E]/92 hover:bg-[#242C2C] border border-[#D6B15E]/35 text-[#F4F1EA] text-[11px] font-semibold flex items-center gap-1.5 shadow-md active:scale-95 transition cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5 text-[#D6B15E]" />
              <span>{isShowingBack ? 'Front Face' : 'Flip 3D'}</span>
            </button>
          </div>
        </div>

        {/* Lower Dark-Studio Glass Edit Sheet (Zero overlap with 3D Coin + safe-area & mobile keyboard clearance!) */}
        <form
          onSubmit={handleSubmit}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            paddingBottom:
              'calc(max(1.25rem, env(safe-area-inset-bottom, 0px) + 0.85rem) + var(--fg-kb-inset, 0px))',
          }}
          className={`flex-1 min-h-0 w-full select-text bg-[#161B1B]/95 backdrop-blur-xl border-t border-[#D6B15E]/32 rounded-t-[28px] px-5 pt-3 flex flex-col gap-3 overflow-y-auto no-scrollbar shadow-[0_-18px_50px_rgba(0,0,0,0.85)] pointer-events-auto transition-all duration-350 ${
            panelVisible && !isClosing
              ? 'opacity-100 translate-y-0'
              : 'opacity-0 translate-y-8 pointer-events-none'
          }`}
        >
          {/* Sheet Header (includes easy thumb-reachable Close button alongside Branch Lit pill) */}
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="fg-serif text-[19px] leading-tight font-semibold text-[#F4F1EA] truncate">
                {name.trim() || (friend ? friend.name : `Assign ${slotSpec.branchName} Coin`)}
              </h3>
              <p className="text-[11px] text-[#A0ABA6] mt-0.5 truncate">
                {willGlow
                  ? 'Branch glowing · Tap coin above to edit portrait'
                  : 'Assign a name or invite someone to light this branch'}
              </p>
            </div>

            <div className="shrink-0 flex items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold border ${
                  willGlow
                    ? 'bg-[#D6B15E]/18 border-[#F5C556]/50 text-[#FFE291]'
                    : 'bg-white/[0.05] border-white/12 text-[#8E9B96]'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                <span>{willGlow ? 'Branch Lit' : 'Unlit'}</span>
              </span>

              <button
                type="button"
                onClick={() => flyBackAndFinish(onCloseComplete)}
                aria-label="Close medallion"
                className="w-8 h-8 rounded-full bg-white/[0.07] hover:bg-white/[0.14] active:scale-95 border border-white/15 flex items-center justify-center text-[#F4F1EA] transition cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Existing Friend Private Chat + Send Gift Actions */}
          {friend ? (
            <div className={onOpenGifting ? 'grid grid-cols-2 gap-2' : undefined}>
              <Button
                variant="secondary"
                size="sm"
                className="w-full h-10 border-[#D6B15E]/35"
                onClick={() => flyBackAndFinish(() => onOpenChat(friend.id))}
              >
                <MessageCircle className="w-3.5 h-3.5 text-[#D6B15E]" aria-hidden="true" />
                <span>{onOpenGifting ? 'Open Chat' : 'Open Private Chat'}</span>
              </Button>
              {onOpenGifting ? (
                <button
                  type="button"
                  onClick={() => flyBackAndFinish(() => onOpenGifting(friend.id))}
                  className="w-full h-10 px-3 rounded-2xl border border-[#E5C26C]/55 bg-gradient-to-b from-[#2E2513] to-[#1D170C] hover:brightness-110 active:scale-[0.98] text-[#FFE291] text-xs font-bold flex items-center justify-center gap-1.5 shadow-[0_0_16px_rgba(214,177,94,0.18)] transition cursor-pointer"
                >
                  <Gift className="w-3.5 h-3.5 text-[#F0CC74] shrink-0" aria-hidden="true" />
                  <span>Send Gift</span>
                </button>
              ) : null}
            </div>
          ) : null}

          {/* Cleanly Aligned WhatsApp + Copy Invite Bar */}
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={inviteBusy}
                onClick={handleWhatsAppInvite}
                className="min-h-[40px] px-3 py-2 rounded-2xl border border-[#4ADE80]/35 bg-[#16A34A]/18 hover:bg-[#16A34A]/28 disabled:opacity-50 text-[#BBF7D0] text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{inviteBusy ? 'Preparing...' : 'WhatsApp'}</span>
              </button>
              <button
                type="button"
                disabled={inviteBusy}
                onClick={handleCopyInvite}
                className={`min-h-[40px] px-3 py-2 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50 ${
                  copiedInvite || inviteSent
                    ? 'bg-[#D6B15E]/22 border-[#F5C556]/60 text-[#FFE596]'
                    : 'bg-[#D6B15E]/10 hover:bg-[#D6B15E]/18 border-[#D6B15E]/35 text-[#E8C97A]'
                }`}
              >
                {copiedInvite ? (
                  <Check className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Share2 className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">
                  {copiedInvite ? 'Link Copied!' : inviteBusy ? 'Preparing...' : 'Copy Invite'}
                </span>
              </button>
            </div>
            {inviteError && (
              <p className="text-[11px] text-[#F5D99B] px-1">{inviteError}</p>
            )}
          </div>

          {/* Form Inputs */}
          <div className="space-y-2.5">
            <div>
              <label htmlFor="coin-friend-name" className="text-[11px] font-semibold text-[#D6B15E]">
                Friend&apos;s Name
              </label>
              <input
                id="coin-friend-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter friend's name"
                required={!inviteSent}
                className="w-full h-[42px] mt-1 px-3.5 rounded-2xl bg-[#212727] border border-white/15 text-sm text-[#F4F1EA] placeholder:text-[#707C77] focus:outline-none focus:border-[#D6B15E]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="min-w-0">
                <label
                  htmlFor="coin-friend-bday"
                  className="text-[11px] font-semibold text-[#D6B15E] flex items-center gap-1"
                >
                  <Calendar className="w-3 h-3 shrink-0 text-[#D6B15E]" aria-hidden="true" />
                  <span className="truncate">Birthday</span>
                </label>
                <input
                  id="coin-friend-bday"
                  type="date"
                  value={birthday}
                  onChange={(e) => setBirthday(e.target.value)}
                  className="w-full min-w-0 h-[42px] mt-1 px-2.5 rounded-2xl bg-[#212727] border border-white/15 text-xs text-[#F4F1EA] focus:outline-none focus:border-[#D6B15E]"
                />
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="coin-friend-anniv"
                  className="text-[11px] font-semibold text-[#A0ABA6] flex items-center gap-1"
                >
                  <Heart className="w-3 h-3 shrink-0 text-[#52B07A]" aria-hidden="true" />
                  <span className="truncate">Friendversary</span>
                </label>
                <input
                  id="coin-friend-anniv"
                  type="date"
                  value={anniversary}
                  onChange={(e) => setAnniversary(e.target.value)}
                  className="w-full min-w-0 h-[42px] mt-1 px-2.5 rounded-2xl bg-[#212727] border border-white/15 text-xs text-[#F4F1EA] focus:outline-none focus:border-[#D6B15E]"
                />
              </div>
            </div>
          </div>

          {/* Footer Submit & Delete Row */}
          <div className="flex items-center gap-2.5 pt-1 mt-auto">
            {friend && onDelete && (
              <Button
                variant="destructive"
                size="icon"
                onClick={handleRemoveFriend}
                aria-label="Remove friend from branch"
                className="w-11 h-11 shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            )}
            <Button type="submit" variant="primary" size="lg" className="flex-1 h-11">
              {friend ? 'Save & Return Coin' : 'Assign & Glow Branch'}
            </Button>
          </div>
        </form>
      </div>

      {pendingCropSrc && (
        <PhotoCropModal
          imageSrc={pendingCropSrc}
          title={name.trim() ? `Crop ${name.trim()}'s Coin` : 'Crop Friend Portrait'}
          subtitle="Frame the portrait inside the 3D brass medallion"
          onCancel={() => setPendingCropSrc(null)}
          onApply={(cropped) => {
            setPhoto(cropped);
            setCustomPhotoOverride(true);
            applyCoinTexture(cropped, true);
            setPendingCropSrc(null);
          }}
        />
      )}
    </div>
  );
};

export default CoinFlipStage3D;
