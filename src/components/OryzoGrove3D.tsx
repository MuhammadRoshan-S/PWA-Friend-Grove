import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { Cake, Plus, RotateCcw, ShieldCheck } from 'lucide-react';
import type { Friend } from '../types';
import { daysUntilAnnualDate } from '../lib/dates';
import {
  BUDDED_COIN_SLOTS,
  CENTER_MEDALLION,
  SETTLED_PLATE_1080P_SRC,
  assignFriendsToSlots,
  buildSmoothBranchSvgPath,
  isBranchLit,
} from '../data/groveGeometry';

export interface OryzoGrove3DProps {
  userDisplayName: string;
  userAvatarUrl?: string;
  friends: Friend[];
  isBlooming?: boolean;
  onSelectFriend: (friend: Friend) => void;
  onAddFriend: () => void;
  onOpenVault: () => void;
}

const BRANCH_SVG_PATHS = BUDDED_COIN_SLOTS.map((slot) =>
  buildSmoothBranchSvgPath(slot.stemPoints)
);

export const OryzoGrove3D: React.FC<OryzoGrove3DProps> = ({
  userDisplayName,
  userAvatarUrl,
  friends,
  isBlooming = false,
  onSelectFriend,
  onAddFriend,
  onOpenVault,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const rigRef = useRef<HTMLDivElement | null>(null);
  const glareRef = useRef<HTMLDivElement | null>(null);
  const flyTimerRef = useRef<number | null>(null);
  const [focusedSlot, setFocusedSlot] = useState<number | null>(null);

  useEffect(() => {
    return () => {
      if (flyTimerRef.current) window.clearTimeout(flyTimerRef.current);
    };
  }, []);

  const orderedSlots = React.useMemo(() => assignFriendsToSlots(friends), [friends]);

  // Oryzo-style GSAP weighted 3D tilt & studio specular light sweep on pointer move
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (focusedSlot !== null) return;
    const el = stageRef.current;
    const rig = rigRef.current;
    if (!el || !rig) return;

    const rect = el.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2; // -1..1
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2; // -1..1

    gsap.to(rig, {
      rotateY: nx * 11,
      rotateX: -ny * 9,
      x: nx * 6,
      y: ny * 6,
      duration: 0.65,
      ease: 'power3.out',
      overwrite: 'auto',
    });

    if (glareRef.current) {
      gsap.to(glareRef.current, {
        xPercent: nx * 18,
        yPercent: ny * 18,
        opacity: 0.28 + Math.hypot(nx, ny) * 0.14,
        duration: 0.65,
        ease: 'power2.out',
        overwrite: 'auto',
      });
    }
  };

  const resetCamera = () => {
    setFocusedSlot(null);
    if (!rigRef.current) return;
    gsap.to(rigRef.current, {
      rotateX: 0,
      rotateY: 0,
      scale: 1,
      x: 0,
      y: 0,
      duration: 0.75,
      ease: 'power3.out',
      overwrite: true,
    });
  };

  const handleSlotTap = (slotIdx: number, friend?: Friend) => {
    const slot = BUDDED_COIN_SLOTS[slotIdx];
    const rig = rigRef.current;

    if (rig && slot) {
      setFocusedSlot(slotIdx);
      const offsetX = (50 - slot.xPct) * 1.45;
      const offsetY = (50 - slot.yPct) * 1.45;

      gsap.to(rig, {
        scale: 1.18,
        x: offsetX,
        y: offsetY,
        rotateY: (slot.xPct - 50) * 0.16,
        rotateX: -(slot.yPct - 50) * 0.16,
        duration: 0.48,
        ease: 'power3.out',
        overwrite: true,
      });

      if (flyTimerRef.current) window.clearTimeout(flyTimerRef.current);
      flyTimerRef.current = window.setTimeout(() => {
        if (friend) {
          onSelectFriend(friend);
        } else {
          onAddFriend();
        }
        resetCamera();
      }, 280);
    } else if (friend) {
      onSelectFriend(friend);
    } else {
      onAddFriend();
    }
  };

  return (
    <div
      ref={stageRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetCamera}
      className="relative w-full h-full flex items-center justify-center overflow-hidden bg-[#181C1C] select-none"
      style={{ perspective: '1100px' }}
    >
      {/* Subtle Oryzo Technical Corner Grid Frame */}
      <div className="absolute inset-3 border border-white/[0.06] rounded-3xl pointer-events-none z-10">
        <span className="absolute top-2.5 left-3.5 text-[9px] font-mono uppercase tracking-[0.18em] text-[#D6B15E]/75">
          GROVE · {friends.length}/8 ACTIVE
        </span>
        <span className="absolute top-2.5 right-3.5 text-[9px] font-mono uppercase tracking-[0.18em] text-white/35">
          3D STUDIO
        </span>
      </div>

      {/* 9:16 Aspect-Locked 3D Studio Rig — guarantees 1:1 sub-pixel alignment with wreath-studio-final.jpg */}
      <div
        ref={rigRef}
        className={`relative h-full aspect-[9/16] max-w-full flex items-center justify-center will-change-transform ${
          isBlooming ? 'fg-enter' : ''
        }`}
        style={{ transformStyle: 'preserve-3d' }}
      >
        {/* Photorealistic 1080p Dark-Studio 3D Wreath Plate */}
        <img
          src={SETTLED_PLATE_1080P_SRC}
          alt="Friend Grove 3D Sculpted Brass Medallion and 8 Budded Branches"
          className="w-full h-full object-fill pointer-events-none select-none"
          draggable={false}
        />

        {/* Dynamic Studio Softbox Glare Overlay */}
        <div
          ref={glareRef}
          className="absolute inset-0 pointer-events-none opacity-25 mix-blend-screen"
          style={{
            background:
              'radial-gradient(circle at 38% 32%, rgba(255, 232, 175, 0.34) 0%, rgba(214, 177, 94, 0.08) 38%, rgba(0, 0, 0, 0) 68%)',
          }}
        />

        {/* 1080p Reference-Matched Normal-Blend Center Tree & Per-Branch Glow Overlays */}
        {orderedSlots.some((f) => isBranchLit(f)) && (
          <img
            src={CENTER_MEDALLION.glowSrc}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
          />
        )}
        {BUDDED_COIN_SLOTS.map((slot, idx) => {
          const friend = orderedSlots[idx];
          if (!isBranchLit(friend)) return null;
          return (
            <img
              key={`og-glow-${idx}`}
              src={slot.glowSrc}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none transition-opacity duration-500"
            />
          );
        })}

        {/* Animated Liquid-Gold Pulse Rings along active branches */}
        <svg
          viewBox="0 0 720 1280"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          {BUDDED_COIN_SLOTS.map((_, idx) => {
            const friend = orderedSlots[idx];
            if (!isBranchLit(friend)) return null;
            return (
              <path
                key={friend?.id ?? idx}
                d={BRANCH_SVG_PATHS[idx]}
                className="fg-root-pulse"
                stroke="rgba(255, 240, 178, 0.85)"
                strokeWidth="2.5"
                style={{ animationDelay: `${idx * 0.32}s` }}
              />
            );
          })}
        </svg>

        {/* CENTER HERO TREE-OF-LIFE MEDALLION INTERACTIVE TARGET */}
        <button
          type="button"
          onClick={onOpenVault}
          aria-label={`${userDisplayName} · Open Vault & Settings`}
          className="absolute -translate-x-1/2 -translate-y-1/2 aspect-square rounded-full cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B15E]"
          style={{
            left: `${CENTER_MEDALLION.xPct}%`,
            top: `${CENTER_MEDALLION.yPct}%`,
            width: `${CENTER_MEDALLION.outerDiamPct}%`,
          }}
        >
          {/* Subtle Hover Rim Highlight around the 3D Hero Coin */}
          <span className="block w-full h-full rounded-full ring-1 ring-[#D6B15E]/0 group-hover:ring-[#D6B15E]/70 group-hover:shadow-[0_0_28px_rgba(214,177,94,0.45)] transition-all duration-300" />

          {/* User Identity Badge tucked neatly below the center coin rim so the 3D Golden Tree is 100% visible */}
          <span className="absolute -bottom-3.5 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-[#121615]/92 border border-[#D6B15E]/45 shadow-[0_4px_12px_rgba(0,0,0,0.65)] flex items-center gap-1.5 whitespace-nowrap">
            {userAvatarUrl ? (
              <img
                src={userAvatarUrl}
                alt={userDisplayName}
                className="w-3.5 h-3.5 rounded-full object-cover ring-1 ring-[#D6B15E]/70"
              />
            ) : (
              <ShieldCheck className="w-3 h-3 text-[#D6B15E]" />
            )}
            <span className="text-[10px] font-semibold tracking-tight text-[#F4F1EA]">
              {userDisplayName || 'You'}
            </span>
          </span>
        </button>

        {/* 8 OUTER BUDDED RADIAL-BRUSHED MINI BRASS COINS */}
        {BUDDED_COIN_SLOTS.map((slot, idx) => {
          const friend = orderedSlots[idx];
          const days = friend ? daysUntilAnnualDate(friend.birthday) : 999;
          const isBirthdaySoon = days <= 3;

          return (
            <button
              key={idx}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleSlotTap(idx, friend);
              }}
              aria-label={friend ? `${friend.name}'s profile` : `Invite friend to slot ${idx + 1}`}
              className="absolute -translate-x-1/2 -translate-y-1/2 w-[14.6%] aspect-square rounded-full flex items-center justify-center cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B15E]"
              style={{ left: `${slot.xPct}%`, top: `${slot.yPct}%` }}
            >
              {friend ? (
                <>
                  {/* Recessed Portrait Dish inside the real 3D Brushed Brass Coin Rim (72% inner recess so outer 3D brass bevel shines around it!) */}
                  <div
                    className={`relative w-[74%] h-[74%] rounded-full overflow-hidden transition-transform duration-200 group-hover:scale-[1.06] ${
                      isBirthdaySoon
                        ? 'ring-2 ring-[#F5B041] shadow-[0_0_18px_rgba(245,176,65,0.65)]'
                        : 'ring-1 ring-[#D6B15E]/60'
                    }`}
                  >
                    <img
                      src={friend.photo}
                      alt={friend.name}
                      className="w-full h-full object-cover"
                      draggable={false}
                    />
                    {/* Physical Recessed Inner Bevel Shadow & Anisotropic Glass Specular Sheen */}
                    <div
                      className="absolute inset-0 rounded-full pointer-events-none"
                      style={{
                        boxShadow:
                          'inset 0 3px 6px rgba(0,0,0,0.65), inset 0 -1px 3px rgba(255,225,150,0.35)',
                        background:
                          'linear-gradient(135deg, rgba(255,244,214,0.22) 0%, rgba(255,255,255,0) 48%, rgba(0,0,0,0.25) 100%)',
                      }}
                    />
                  </div>

                  {/* Birthday Countdown Pill */}
                  {isBirthdaySoon && (
                    <span className="absolute -top-2 -right-1 px-1.5 py-0.2 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#D97706] text-[#140F05] font-bold text-[9px] shadow-md flex items-center gap-0.5">
                      <Cake className="w-2.5 h-2.5" />
                      <span>{days === 0 ? 'Today' : `${days}d`}</span>
                    </span>
                  )}

                  {/* Friend Name Pill */}
                  <span
                    className={`absolute -bottom-4 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap shadow-[0_3px_10px_rgba(0,0,0,0.7)] transition-colors ${
                      isBirthdaySoon
                        ? 'bg-[#2A1C0D]/95 text-[#FAD07A] border border-[#F59E0B]/50'
                        : 'bg-[#121615]/90 text-[#F4F1EA]/95 border border-white/15 group-hover:border-[#D6B15E]/60'
                    }`}
                  >
                    {friend.name}
                  </span>
                </>
              ) : (
                /* Empty Budded Brass Coin — keeps the real 3D radial-brushed brass coin visible with a subtle engraved + */
                <div className="w-[74%] h-[74%] rounded-full flex items-center justify-center border border-dashed border-[#1F1A0E]/35 group-hover:border-[#FFF3C4]/80 group-hover:bg-[#D6B15E]/15 transition-all">
                  <Plus className="w-3.5 h-3.5 text-[#261E0E]/75 group-hover:text-[#FFF5D6] group-hover:scale-110 transition-all drop-shadow-[0_1px_0_rgba(255,235,180,0.55)]" />
                  <span className="opacity-0 group-hover:opacity-100 absolute -bottom-4 left-1/2 -translate-x-1/2 px-1.5 py-0.2 rounded-full bg-[#121615]/90 border border-[#D6B15E]/40 text-[9px] text-[#D6B15E] whitespace-nowrap transition-opacity">
                    Invite
                  </span>
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Reset 3D Tilt Button (when zoomed/tilted) */}
      {focusedSlot !== null && (
        <button
          type="button"
          onClick={resetCamera}
          className="absolute bottom-3 right-3 z-20 px-2.5 py-1.5 rounded-full bg-black/55 border border-white/15 text-[10px] font-mono text-[#F4F1EA] flex items-center gap-1 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3 text-[#D6B15E]" />
          <span>Reset</span>
        </button>
      )}
    </div>
  );
};

export default OryzoGrove3D;
