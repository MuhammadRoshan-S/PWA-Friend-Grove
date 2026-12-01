import React from 'react';
import { LOADING_MEDALLION_SRC } from './LoadingScreen';

export interface SanctuaryLoaderProps {
  /** Compact size for secondary drawer overlays, default for full sanctuary views */
  size?: 'sm' | 'md';
  /** Accessible label announced by screen readers */
  label?: string;
}

/**
 * Lightweight GPU-only golden orbital loading emblem replacing plain text
 * fallbacks ("Opening sanctuary...") during mode switches and Wish Tree hydration.
 * Uses only compositor-thread transform + opacity so it stays silky smooth on Android.
 */
export const SanctuaryLoader: React.FC<SanctuaryLoaderProps> = ({
  size = 'md',
  label = 'Loading sanctuary',
}) => {
  const boxCls = size === 'sm' ? 'w-11 h-11' : 'w-14 h-14';
  const coinCls = size === 'sm' ? 'w-5 h-5' : 'w-7 h-7';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className="w-full h-full flex items-center justify-center pointer-events-none select-none"
    >
      <div className={`relative ${boxCls} flex items-center justify-center`}>
        {/* Soft warm molten-gold ambient halo */}
        <span
          aria-hidden="true"
          className="fg-loader-pulse absolute -inset-3 rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(229,196,114,0.22) 0%, rgba(214,177,94,0.06) 48%, rgba(19,23,23,0) 74%)',
          }}
        />

        {/* Subtle outer static dark-brass track + rotating molten-gold orbital arc */}
        <svg
          aria-hidden="true"
          viewBox="0 0 64 64"
          className="fg-loader-spin absolute inset-0 w-full h-full"
        >
          <defs>
            <linearGradient id="fgOrbitalGold" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#D6B15E" stopOpacity="0" />
              <stop offset="55%" stopColor="#E5C472" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#FFF0C2" stopOpacity="1" />
            </linearGradient>
          </defs>
          <circle
            cx="32"
            cy="32"
            r="27"
            fill="none"
            stroke="rgba(214,177,94,0.16)"
            strokeWidth="1.75"
          />
          <path
            d="M 32 5 A 27 27 0 0 1 59 32"
            fill="none"
            stroke="url(#fgOrbitalGold)"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="59" cy="32" r="2.1" fill="#FFF3CC" />
        </svg>

        {/* Delicate counter-rotating inner hairline arc */}
        <svg
          aria-hidden="true"
          viewBox="0 0 64 64"
          className="fg-loader-spin-rev absolute inset-[5px] w-[calc(100%-10px)] h-[calc(100%-10px)] opacity-60"
        >
          <path
            d="M 10 32 A 22 22 0 0 1 32 10"
            fill="none"
            stroke="#D6B15E"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </svg>

        {/* Pre-cached Tree-of-Life medallion core pulsing gently at center */}
        <img
          src={LOADING_MEDALLION_SRC}
          alt=""
          aria-hidden="true"
          draggable={false}
          className={`fg-loader-pulse relative ${coinCls} object-contain opacity-90`}
        />
      </div>
    </div>
  );
};

export default SanctuaryLoader;
