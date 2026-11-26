import React from 'react';

interface ErdtreeLogoProps {
  className?: string;
  animate?: boolean;
}

export const ErdtreeLogo: React.FC<ErdtreeLogoProps> = ({ className = 'w-40 h-40', animate = true }) => (
  <svg viewBox="0 0 200 200" className={`${className} ${animate ? 'fg-tree-glow' : ''}`} aria-label="Friend Grove Tree Logo">
    <defs>
      <linearGradient id="fgErdtreeGreen" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#BBF7D0" />
        <stop offset="48%" stopColor="#4ADE80" />
        <stop offset="100%" stopColor="#15803D" />
      </linearGradient>
      <linearGradient id="fgRingGold" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#86EFAC" />
        <stop offset="50%" stopColor="#E89B2D" />
        <stop offset="100%" stopColor="#22C55E" />
      </linearGradient>
    </defs>

    {/* Sacred outer rings */}
    <circle cx="100" cy="100" r="88" fill="none" stroke="url(#fgRingGold)" strokeWidth="1.5" strokeOpacity="0.7" />
    <circle cx="100" cy="100" r="78" fill="none" stroke="#4ADE80" strokeWidth="0.9" strokeOpacity="0.35" strokeDasharray="3 5" />
    <circle cx="100" cy="86" r="46" fill="none" stroke="#4ADE80" strokeWidth="1" strokeOpacity="0.35" />
    <ellipse cx="100" cy="70" rx="54" ry="38" fill="#22C55E" fillOpacity="0.16" />

    {/* Sacred trunk */}
    <path d="M94 148 C95 124, 96 106, 98 84 L102 84 C104 106, 105 124, 106 148 Z" fill="url(#fgErdtreeGreen)" />

    {/* Canopy branches */}
    <path d="M100 94 C86 80, 68 74, 48 72" fill="none" stroke="url(#fgErdtreeGreen)" strokeWidth="3.2" strokeLinecap="round" />
    <path d="M100 94 C114 80, 132 74, 152 72" fill="none" stroke="url(#fgErdtreeGreen)" strokeWidth="3.2" strokeLinecap="round" />
    <path d="M100 84 C84 64, 68 50, 56 42" fill="none" stroke="url(#fgErdtreeGreen)" strokeWidth="2.8" strokeLinecap="round" />
    <path d="M100 84 C116 64, 132 50, 144 42" fill="none" stroke="url(#fgErdtreeGreen)" strokeWidth="2.8" strokeLinecap="round" />
    <path d="M100 80 C95 58, 92 42, 100 24" fill="none" stroke="#BBF7D0" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M78 76 C70 64, 66 56, 62 52" fill="none" stroke="#86EFAC" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M122 76 C130 64, 134 56, 138 52" fill="none" stroke="#86EFAC" strokeWidth="1.8" strokeLinecap="round" />

    {/* Intertwining roots symbolizing friendship bonds */}
    <path d="M98 140 C86 154, 66 160, 44 156" fill="none" stroke="url(#fgErdtreeGreen)" strokeWidth="3" strokeLinecap="round" />
    <path d="M102 140 C114 154, 134 160, 156 156" fill="none" stroke="url(#fgErdtreeGreen)" strokeWidth="3" strokeLinecap="round" />
    <path d="M97 146 C86 164, 76 174, 66 180" fill="none" stroke="#4ADE80" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M103 146 C114 164, 124 174, 134 180" fill="none" stroke="#4ADE80" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M100 148 C100 164, 100 174, 100 184" fill="none" stroke="#86EFAC" strokeWidth="2" strokeLinecap="round" />

    {/* Glowing bond nodes */}
    <circle cx="48" cy="72" r="3.5" fill="#E89B2D" />
    <circle cx="152" cy="72" r="3.5" fill="#E89B2D" />
    <circle cx="56" cy="42" r="3" fill="#BBF7D0" />
    <circle cx="144" cy="42" r="3" fill="#BBF7D0" />
    <circle cx="100" cy="24" r="4" fill="#E89B2D" />
    <circle cx="44" cy="156" r="3" fill="#4ADE80" />
    <circle cx="156" cy="156" r="3" fill="#4ADE80" />
  </svg>
);
