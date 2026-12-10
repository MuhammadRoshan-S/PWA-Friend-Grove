import React from 'react';

interface FriendGroveMessengerIconProps {
  unreadCount?: number;
  size?: 'sm' | 'md';
  onClick?: () => void;
  className?: string;
}

const MESSENGER_3D_SRC = '/assets/messenger-icon-3d.webp';

/**
 * Photorealistic 3D Raytraced Friend Grove Messenger Medallion:
 * Double-beveled anisotropic brushed 18K champagne-brass bezel, domed dark emerald
 * obsidian glass, sculpted gold chat bubble + glowing emerald leaf sprig, subtle
 * periodic specular light sweep, and a 3D jeweled emerald unread badge.
 */
export const FriendGroveMessengerIcon: React.FC<FriendGroveMessengerIconProps> = ({
  unreadCount = 0,
  size = 'md',
  onClick,
  className = '',
}) => {
  const outerSize = size === 'sm' ? 'w-10 h-10' : 'w-11 h-11';

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={
        unreadCount > 0
          ? `Open Friend Grove Messenger (${unreadCount} unread)`
          : 'Open Friend Grove Messenger'
      }
      title="Friend Grove Messenger"
      className={`group relative ${outerSize} rounded-full flex items-center justify-center transition-transform duration-200 hover:scale-[1.07] active:scale-[0.94] cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5C472] ${className}`}
      style={{
        filter:
          'drop-shadow(3px 7px 9px rgba(0, 0, 0, 0.85)) drop-shadow(0 0 12px rgba(214, 177, 94, 0.24))',
      }}
    >
      {/* 3D Raytraced Brushed-Brass Messenger Medallion Sprite */}
      <span className="relative w-full h-full rounded-full overflow-hidden block">
        <img
          src={MESSENGER_3D_SRC}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="w-full h-full object-contain select-none pointer-events-none transition-[filter] duration-200 group-hover:brightness-110"
        />

        {/* Living Raytraced Specular Light Glint Sweep */}
        <span
          aria-hidden="true"
          className="fg-medallion-sheen pointer-events-none absolute inset-y-0 -left-2 w-5"
        />
      </span>

      {/* Subtle Warm Ambient Hover Rim */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-[#FFE294]/0 group-hover:ring-[#FFE294]/65 transition-all duration-200"
      />

      {/* Sculptural 3D Forest-Emerald Gem Unread Badge */}
      {unreadCount > 0 && (
        <span
          className="absolute -top-0.5 -right-0.5 min-w-[19px] h-[19px] px-1 rounded-full border border-[#F5DE98] text-[#F7FBF8] text-[10px] font-bold leading-none flex items-center justify-center fg-num z-10"
          style={{
            background:
              'radial-gradient(circle at 30% 24%, #6FE6A3 0%, #2E9A61 48%, #155936 100%)',
            boxShadow:
              '0 3px 8px rgba(0, 0, 0, 0.8), 0 0 10px rgba(82, 176, 122, 0.55)',
          }}
        >
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}
    </button>
  );
};
