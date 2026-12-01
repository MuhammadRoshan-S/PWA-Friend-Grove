import React, { Suspense, lazy } from 'react';
import { Cake, ChevronRight } from 'lucide-react';
import type { Friend } from '../../types';
import { daysUntilAnnualDate } from '../../lib/dates';
import { Badge, Button } from '../ui/primitives';

const OryzoGrove3D = lazy(() => import('../OryzoGrove3D'));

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

  return (
    <section className="w-full h-full shrink-0 flex flex-col relative overflow-hidden">
      {/* 3-Day Birthday Spotlight */}
      {alertItem && (
        <div
          className={`px-4 pt-1 pb-1.5 z-20 ${isBlooming ? 'fg-chrome-reveal' : ''}`}
          style={isBlooming ? { animationDelay: '1050ms' } : undefined}
        >
          <div className="fg-surface rounded-2xl p-2.5 pl-3 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative shrink-0">
                <div className="w-10 h-10 rounded-full p-[2px] ring-1 ring-[#C68B2C]/60 bg-gradient-to-b from-[#FFF3C4] to-[#C68B2C] shadow-[0_2px_10px_rgba(198,139,44,0.28)] overflow-hidden">
                  <img
                    src={alertItem.friend.photo}
                    alt={alertItem.friend.name}
                    className="w-full h-full rounded-full object-cover"
                  />
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[var(--gold)] text-white shadow flex items-center justify-center">
                  <Cake className="w-2.5 h-2.5" aria-hidden="true" />
                </span>
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--foreground)] truncate">
                  {alertItem.friend.name}&apos;s birthday{' '}
                  <span className="text-[var(--gold)]">
                    {alertItem.days === 0 ? 'is today' : `in ${alertItem.days}d`}
                  </span>
                </div>
                <div className="text-[11px] text-[var(--muted-foreground)] truncate">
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

      {/* Photorealistic Blender GLB + Oryzo-Style 3D Stage OR Accessible List */}
      {!isListMode ? (
        <div className="relative flex-1 overflow-hidden">
          <Suspense
            fallback={
              <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-xs text-[var(--muted-foreground)]">
                <div className="w-9 h-9 rounded-full border-2 border-[#C68B2C]/30 border-t-[#4F6D3A] animate-spin" />
                <span>Preparing your 3D Friend Grove…</span>
              </div>
            }
          >
            <OryzoGrove3D
              userDisplayName={userDisplayName}
              userAvatarUrl={userAvatarUrl}
              friends={friends}
              isBlooming={isBlooming}
              onSelectFriend={onSelectFriend}
              onAddFriend={onAddFriend}
              onOpenVault={onOpenVault}
            />
          </Suspense>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-4 py-2 space-y-2 pb-4 no-scrollbar">
          <div className="text-[11px] uppercase tracking-[0.16em] text-[var(--primary)] font-semibold px-0.5">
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
                  <div className="w-11 h-11 rounded-full p-[2px] bg-gradient-to-b from-[#C68B2C] to-[#4F6D3A] shrink-0">
                    <img
                      src={f.photo}
                      alt={f.name}
                      className="w-full h-full rounded-full object-cover transition-transform duration-200 group-hover:scale-[1.04]"
                    />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-[var(--foreground)] flex items-center gap-2">
                      <span>{f.name}</span>
                      {f.isPrimary && (
                        <Badge tone="olive" className="text-[9px] px-2 py-0">
                          Primary
                        </Badge>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--muted-foreground)]">
                      Birthday in {days} {days === 1 ? 'day' : 'days'}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--muted-foreground)]" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
