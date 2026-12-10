import React from 'react';

export type MedallionAvatarSize = 'xs' | 'sm' | 'md' | 'lg';
export type MedallionPresence = 'online' | 'offline' | 'reconnecting';

interface BrassMedallionAvatarProps {
  src?: string;
  alt: string;
  size?: MedallionAvatarSize;
  status?: MedallionPresence;
  fallback?: React.ReactNode;
  className?: string;
}

const RING_ASSET_SRC = '/assets/profile-medallion-ring-3d.webp';

const SIZE_CLASSES: Record<MedallionAvatarSize, { box: string; orb: string; orbPos: string }> = {
  xs: {
    box: 'w-7 h-7',
    orb: 'w-2.5 h-2.5',
    orbPos: 'bottom-0 right-0',
  },
  sm: {
    box: 'w-12 h-12',
    orb: 'w-3 h-3',
    orbPos: 'bottom-0.5 right-0.5',
  },
  md: {
    box: 'w-[54px] h-[54px]',
    orb: 'w-3.5 h-3.5',
    orbPos: 'bottom-0.5 right-0.5',
  },
  lg: {
    box: 'w-[64px] h-[64px]',
    orb: 'w-3.5 h-3.5',
    orbPos: 'bottom-1 right-1',
  },
};

/**
 * Genuine 3D Raytraced Brushed-Brass Profile Medallion Ring:
 * Frames any friend or user profile inside the sculpted double-beveled 18K brass bezel
 * matching the outer circle medallions, with recessed glass dome highlight, directional
 * studio shadow, and a 3D jeweled presence gem on the bezel rim.
 */
export const BrassMedallionAvatar: React.FC<BrassMedallionAvatarProps> = ({
  src,
  alt,
  size = 'md',
  status,
  fallback,
  className = '',
}) => {
  const dim = SIZE_CLASSES[size];

  return (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${dim.box} ${className}`}
      style={{
        filter: 'drop-shadow(2px 5px 7px rgba(0, 0, 0, 0.82))',
      }}
    >
      {/* Recessed Circular Portrait Well Sitting Inside the 3D Brass Aperture */}
      <span className="absolute inset-[15.5%] rounded-full overflow-hidden bg-[#121D18] shadow-[inset_0_3px_8px_rgba(0,0,0,0.8)]">
        {src ? (
          <img
            src={src}
            alt={alt}
            draggable={false}
            className="w-full h-full object-cover"
          />
        ) : fallback ? (
          <span className="w-full h-full flex items-center justify-center">{fallback}</span>
        ) : (
          <span className="w-full h-full flex items-center justify-center bg-gradient-to-b from-[#1F4031] to-[#11241C] text-[#F2D588] text-xs font-bold">
            {(alt || 'F').slice(0, 2).toUpperCase()}
          </span>
        )}

        {/* Curved Domed Sapphire-Glass Top-Left Reflection Glaze */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full"
          style={{
            background:
              'radial-gradient(ellipse 68% 45% at 32% 18%, rgba(255, 250, 232, 0.24) 0%, rgba(255, 250, 232, 0.04) 48%, transparent 65%), radial-gradient(circle at 50% 50%, transparent 56%, rgba(0, 0, 0, 0.45) 100%)',
          }}
        />
      </span>

      {/* Raytraced 3D Double-Beveled Brushed 18K Brass Medallion Ring */}
      <img
        src={RING_ASSET_SRC}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="relative z-10 w-full h-full object-contain pointer-events-none select-none"
      />

      {/* 3D Jeweled Cabochon Presence Orb on Bezel Rim */}
      {status && (
        <span
          aria-hidden="true"
          className={`absolute ${dim.orbPos} ${dim.orb} z-20 rounded-full border border-[#F5DE98]/75 shadow-[0_2px_6px_rgba(0,0,0,0.85)] ${
            status === 'reconnecting' ? 'animate-pulse' : ''
          }`}
          style={{
            background:
              status === 'online'
                ? 'radial-gradient(circle at 32% 28%, #B4FFD4 0%, #3EC67A 38%, #16683C 82%, #0C3A21 100%)'
                : status === 'reconnecting'
                ? 'radial-gradient(circle at 32% 28%, #FFF0BA 0%, #E5B85C 42%, #8F6418 85%, #4A320A 100%)'
                : 'radial-gradient(circle at 32% 28%, #A2AFA9 0%, #5B6762 45%, #2D3532 88%, #181D1B 100%)',
            boxShadow:
              status === 'online'
                ? '0 2px 6px rgba(0,0,0,0.85), 0 0 9px rgba(68,199,123,0.75)'
                : '0 2px 6px rgba(0,0,0,0.85)',
          }}
        />
      )}
    </span>
  );
};
