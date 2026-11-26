import React from 'react';
import { Cake, ChevronRight, Plus } from 'lucide-react';
import type { Friend } from '../../types';
import { daysUntilAnnualDate } from '../../lib/dates';
import { BrandLogo } from '../BrandLogo';
import { Badge, Button } from '../ui/primitives';

interface CircleRootsViewProps {
  userDisplayName: string;
  userAvatarUrl?: string;
  friends: Friend[];
  isListMode: boolean;
  isBlooming?: boolean;
  onSelectFriend: (friend: Friend) => void;
  onAddFriend: () => void;
  onBookGift: (friendId: string) => void;
  onOpenVault: () => void;
}

const CLUSTERS = [
  { name: 'College', x: 50, y: 52 },
  { name: 'Family', x: 310, y: 52 },
  { name: 'Studio', x: 50, y: 396 },
  { name: 'Roadtrip', x: 310, y: 396 },
];

function makeOrganicCurve(x1: number, y1: number, x2: number, y2: number, bend = 16): string {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${(mx + (-dy / len) * bend).toFixed(1)} ${(
    my +
    (dx / len) * bend
  ).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

export const CircleRootsView: React.FC<CircleRootsViewProps> = ({
  userDisplayName,
  userAvatarUrl,
  friends,
  isListMode,
  isBlooming = false,
  onSelectFriend,
  onAddFriend,
  onBookGift,
  onOpenVault,
}) => {
  const upcomingBirthdays = friends
    .map((f) => ({ friend: f, days: daysUntilAnnualDate(f.birthday) }))
    .filter((item) => item.days <= 3)
    .sort((a, b) => a.days - b.days);

  const alertItem = upcomingBirthdays[0];
  const CX = 180;
  const CY = 224;
  const R = 108;

  return (
    <section className="w-full h-full shrink-0 flex flex-col relative overflow-hidden">
      {/* 3-Day Birthday Spotlight */}
      {alertItem && (
        <div
          className={`px-4 pt-1 z-20 ${isBlooming ? 'fg-chrome-reveal' : ''}`}
          style={isBlooming ? { animationDelay: '1050ms' } : undefined}
        >
          <div className="fg-surface rounded-2xl p-2.5 pl-3 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative shrink-0">
                <div className="w-10 h-10 rounded-full p-0.5 bg-white fg-3d-icon overflow-hidden">
                  <img
                    src={alertItem.friend.photo}
                    alt={alertItem.friend.name}
                    className="w-full h-full rounded-full object-cover"
                  />
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#C68B2C] text-white shadow flex items-center justify-center">
                  <Cake className="w-2.5 h-2.5" aria-hidden="true" />
                </span>
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#1C2418] truncate">
                  {alertItem.friend.name}&apos;s birthday{' '}
                  <span className="text-[#B87D20]">
                    {alertItem.days === 0 ? 'is today' : `in ${alertItem.days}d`}
                  </span>
                </div>
                <div className="text-[11px] text-[#5C6856] truncate">
                  3-day reminder · Surprise delivery ready
                </div>
              </div>
            </div>
            <Button
              variant="accent"
              size="sm"
              onClick={() => onBookGift(alertItem.friend.id)}
              className="shrink-0"
            >
              Send gift
            </Button>
          </div>
        </div>
      )}

      {/* Circle Roots Canvas OR Accessible List */}
      {!isListMode ? (
        <div className="relative flex-1">
          <svg viewBox="0 0 360 448" className="w-full h-full pointer-events-none select-none">
            <defs>
              <radialGradient id="fgTrunkAura" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#4F6D3A" stopOpacity="0.14" />
                <stop offset="65%" stopColor="#4F6D3A" stopOpacity="0.03" />
                <stop offset="100%" stopColor="#4F6D3A" stopOpacity="0" />
              </radialGradient>
            </defs>

            <circle cx={CX} cy={CY} r="68" fill="url(#fgTrunkAura)" />

            {/* 8 Clean Olive & Honey Veins */}
            {Array.from({ length: 8 }).map((_, idx) => {
              const f = friends[idx];
              const a = -Math.PI / 2 + idx * ((2 * Math.PI) / 8);
              const x = CX + Math.cos(a) * R;
              const y = CY + Math.sin(a) * R;
              const d = makeOrganicCurve(CX, CY, x, y, idx % 2 === 0 ? 15 : -15);
              const days = f ? daysUntilAnnualDate(f.birthday) : 999;
              const isAlert = days <= 3;
              const stroke = !f ? '#A5B399' : isAlert ? '#C68B2C' : '#4F6D3A';

              return (
                <g key={idx}>
                  <path
                    d={d}
                    fill="none"
                    strokeLinecap="round"
                    pathLength={1}
                    className={isBlooming ? 'fg-vein-draw' : 'fg-root-path'}
                    stroke={stroke}
                    strokeOpacity={!f ? 0.5 : 0.72}
                    strokeWidth={!f ? 1.4 : 2}
                    strokeDasharray={!isBlooming && !f ? '3 5' : undefined}
                    style={isBlooming ? { animationDelay: `${420 + idx * 35}ms` } : undefined}
                  />
                  {!isBlooming && f && (
                    <path
                      d={d}
                      fill="none"
                      strokeLinecap="round"
                      className="fg-root-pulse"
                      stroke="#FFFFFF"
                      strokeOpacity="0.7"
                      strokeWidth="1.2"
                    />
                  )}
                </g>
              );
            })}
          </svg>

          {/* Interactive Layer */}
          <div className="absolute inset-0">
            {CLUSTERS.map((c, idx) => (
              <div
                key={c.name}
                style={{
                  left: `${(c.x / 360) * 100}%`,
                  top: `${(c.y / 448) * 100}%`,
                  transform: 'translate(-50%, -50%)',
                  ...(isBlooming ? { animationDelay: `${1020 + idx * 55}ms` } : {}),
                }}
                className={`absolute pointer-events-none ${isBlooming ? 'fg-chrome-reveal' : ''}`}
              >
                <Badge tone="neutral" className="text-[10px] px-2.5 py-0.5 fg-3d-icon">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#4F6D3A]" />
                  <span>{c.name}</span>
                </Badge>
              </div>
            ))}

            {/* 8 Tactile 3D Friend & Invite Medallions */}
            {Array.from({ length: 8 }).map((_, idx) => {
              const f = friends[idx];
              const a = -Math.PI / 2 + idx * ((2 * Math.PI) / 8);
              const x = CX + Math.cos(a) * R;
              const y = CY + Math.sin(a) * R;
              const style: React.CSSProperties = {
                left: `${(x / 360) * 100}%`,
                top: `${(y / 448) * 100}%`,
                transform: 'translate(-50%, -50%)',
                ...(isBlooming ? { animationDelay: `${780 + idx * 40}ms` } : {}),
              };

              if (!f) {
                return (
                  <button
                    key={`slot-${idx}`}
                    type="button"
                    onClick={onAddFriend}
                    style={style}
                    className={`absolute flex flex-col items-center group cursor-pointer focus-visible:outline-none ${
                      isBlooming ? 'fg-tip-bloom' : ''
                    }`}
                  >
                    <div className="w-12 h-12 rounded-full bg-white fg-3d-orb border border-dashed border-[#4F6D3A]/45 group-hover:border-[#4F6D3A] group-hover:-translate-y-0.5 flex items-center justify-center text-[#4F6D3A] transition">
                      <Plus className="w-4 h-4" />
                    </div>
                    <span className="mt-1 px-2 py-0.5 rounded-full bg-white/90 text-[10px] font-medium text-[#5C6856] shadow-xs border border-[rgba(34,48,26,0.08)]">
                      Invite
                    </span>
                  </button>
                );
              }

              const days = daysUntilAnnualDate(f.birthday);
              const isAlert = days <= 3;

              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onSelectFriend(f)}
                  style={style}
                  className={`absolute flex flex-col items-center group cursor-pointer focus-visible:outline-none ${
                    isBlooming ? 'fg-tip-bloom' : ''
                  }`}
                >
                  <div
                    className={`relative p-[3px] rounded-full fg-3d-orb transition-transform duration-200 group-hover:-translate-y-0.5 ${
                      isAlert
                        ? 'bg-gradient-to-b from-[#DFAA4C] to-[#C68B2C]'
                        : f.isPrimary
                        ? 'bg-gradient-to-b from-[#668B4C] to-[#4F6D3A]'
                        : 'bg-white'
                    }`}
                  >
                    <div className="w-12 h-12 rounded-full overflow-hidden bg-[#EEF3E8]">
                      <img
                        src={f.photo}
                        alt={f.name}
                        className="w-full h-full rounded-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    </div>
                    {isAlert && (
                      <span className="absolute -top-1 -right-1 px-1.5 py-0.5 rounded-full bg-[#C68B2C] text-white text-[9px] font-bold shadow">
                        {days === 0 ? 'Today' : `${days}d`}
                      </span>
                    )}
                  </div>
                  <span className="mt-1 px-2 py-0.5 rounded-full bg-white/95 text-[10px] font-semibold text-[#1C2418] shadow-xs border border-[rgba(34,48,26,0.08)]">
                    {f.name}
                  </span>
                </button>
              );
            })}

            {/* Center Tactile 3D User Portrait */}
            <button
              type="button"
              onClick={onOpenVault}
              style={{
                left: `${(CX / 360) * 100}%`,
                top: `${(CY / 448) * 100}%`,
                transform: 'translate(-50%, -50%)',
              }}
              className={`absolute flex flex-col items-center z-10 group cursor-pointer focus-visible:outline-none ${
                isBlooming ? 'fg-center-settle' : ''
              }`}
              aria-label="Open privacy and recovery"
            >
              <div className="w-[70px] h-[70px] rounded-full p-[3px] bg-white fg-3d-orb border border-[#4F6D3A]/30 transition-transform duration-200 group-hover:scale-[1.03]">
                <div className="w-full h-full rounded-full overflow-hidden bg-[#EEF3E8]">
                  {userAvatarUrl ? (
                    <img
                      src={userAvatarUrl}
                      alt={userDisplayName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <BrandLogo className="w-full h-full" animate={false} />
                  )}
                </div>
              </div>
              <span
                className={`mt-1 px-2.5 py-0.5 rounded-full bg-[#4F6D3A] text-[10px] font-semibold text-white shadow-sm ${
                  isBlooming ? 'fg-chrome-reveal' : ''
                }`}
                style={isBlooming ? { animationDelay: '650ms' } : undefined}
              >
                {userDisplayName || 'You'}
              </span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-4 py-2 space-y-2 pb-4 no-scrollbar">
          <div className="text-[11px] uppercase tracking-[0.14em] text-[#5C6856] font-semibold px-0.5">
            Close circle · {friends.length} friends
          </div>
          {friends.map((f) => {
            const days = daysUntilAnnualDate(f.birthday);
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onSelectFriend(f)}
                className="w-full min-h-[62px] fg-surface fg-surface-interactive rounded-2xl p-3 flex items-center justify-between text-left cursor-pointer group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-full p-0.5 bg-white fg-3d-icon overflow-hidden shrink-0">
                    <img
                      src={f.photo}
                      alt={f.name}
                      className="w-full h-full rounded-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-[#1C2418] flex items-center gap-2">
                      <span>{f.name}</span>
                      {f.isPrimary && (
                        <Badge tone="olive" className="text-[9px] px-2 py-0">
                          Primary
                        </Badge>
                      )}
                    </div>
                    <div className="text-[11px] text-[#5C6856]">
                      Birthday in {days} {days === 1 ? 'day' : 'days'}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#7D8877]" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
