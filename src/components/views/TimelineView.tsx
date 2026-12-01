import React, { useMemo, useRef, useState } from 'react';
import { Clock, Film, Pause, Play, Sparkles, Trash2 } from 'lucide-react';
import type { ChatMessage, Friend, VoiceWish } from '../../types';

export interface TimelineViewProps {
  friends: Friend[];
  wishes: VoiceWish[];
  messages: ChatMessage[];
  onOpenWishTree: () => void;
  onDeleteWish: (id: string) => void;
  onToast: (msg: string) => void;
}

function relativeTimeLabel(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const hrs = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60)));
  if (hrs < 1) return 'Just now';
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * Private Timeline Mode (PRD §2):
 * Revisit received voice wishes, 9:16 celebration reels, and encrypted circle moments
 * in a clean dark-studio sanctuary timeline (padded cleanly above the bottom 3D Lantern Hub).
 */
export const TimelineView: React.FC<TimelineViewProps> = ({
  friends,
  wishes,
  messages,
  onOpenWishTree,
  onDeleteWish,
  onToast,
}) => {
  const [filter, setFilter] = useState<'all' | 'wishes' | 'reels'>('all');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const items = useMemo(() => {
    const list = wishes
      .filter((w) => (filter === 'reels' ? w.hasVideoReel : true))
      .map((w) => ({
        kind: 'wish' as const,
        id: w.id,
        createdAt: w.createdAt,
        wish: w,
      }));

    if (filter === 'all') {
      for (const m of messages.slice(-6)) {
        const friend = friends.find((f) => f.id === m.friendId);
        list.push({
          kind: 'wish' as const,
          id: `msg_${m.id}`,
          createdAt: m.createdAt,
          wish: {
            id: `msg_${m.id}`,
            senderId: m.sender === 'me' ? 'me' : m.friendId,
            senderName: m.sender === 'me' ? 'You' : friend?.name ?? 'Friend',
            senderPhoto: friend?.photo ?? '',
            recipientId: 'me',
            recipientName: 'Inner Circle',
            prompt: 'Private Circle Memory',
            transcript: m.text || 'Shared a private moment in your grove.',
            durationSec: m.durationSec || 12,
            hasVideoReel: m.mediaType === 'video' || m.mediaType === 'image',
            slotIndex: 0,
            createdAt: m.createdAt,
          },
        });
      }
    }

    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [wishes, messages, friends, filter]);

  const handleTogglePlay = (wish: VoiceWish) => {
    if (playingId === wish.id) {
      audioRef.current?.pause();
      audioRef.current = null;
      setPlayingId(null);
      return;
    }

    audioRef.current?.pause();
    audioRef.current = null;

    if (wish.audioDataUrl) {
      const a = new Audio(wish.audioDataUrl);
      audioRef.current = a;
      a.onended = () => setPlayingId(null);
      a.play().catch(() => {});
      setPlayingId(wish.id);
    } else {
      setPlayingId(wish.id);
      onToast(`Playing ${wish.senderName}'s keepsake (${wish.durationSec}s)`);
      window.setTimeout(() => {
        setPlayingId((cur) => (cur === wish.id ? null : cur));
      }, 2400);
    }
  };

  return (
    <section
      aria-label="Private Memories Timeline"
      className="w-full h-full bg-[#131717] flex flex-col overflow-hidden"
    >
      {/* Top Studio Header */}
      <header className="flex items-center justify-between gap-2 px-4 pt-[max(0.875rem,env(safe-area-inset-top))] pb-3 border-b border-white/10">
        <div>
          <p className="text-[9.5px] font-mono uppercase tracking-[0.18em] text-[#D6B15E]">
            PRIVATE SANCTUARY ARCHIVE
          </p>
          <h2 className="fg-serif text-xl font-semibold text-[#F4F1EA]">
            Timeline
          </h2>
        </div>

        <button
          type="button"
          onClick={onOpenWishTree}
          className="h-7 px-3 rounded-full bg-[#242B2A] hover:bg-[#2E3635] border border-[#D6B15E]/45 text-[10px] font-semibold text-[#FFE59C] flex items-center gap-1.5 transition cursor-pointer"
        >
          <Sparkles className="w-3 h-3 text-[#E5C472]" />
          <span>Wish Tree</span>
        </button>
      </header>

      {/* Filter Pills */}
      <div className="px-4 py-2.5 flex items-center gap-2">
        {(
          [
            { id: 'all', label: 'All Memories' },
            { id: 'wishes', label: `Voice Wishes (${wishes.length})` },
            { id: 'reels', label: '9:16 Reels' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`px-3 py-1 rounded-full text-[10.5px] font-semibold transition cursor-pointer ${
              filter === tab.id
                ? 'bg-[#282317] border border-[#E5C472]/75 text-[#FFE59C]'
                : 'bg-[#1A2020] border border-white/10 text-[#9BA7A2] hover:text-[#F4F1EA]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Scrollable Timeline List (generous pb-40 clearance for the bottom 3D Lantern Hub!) */}
      <div className="flex-1 overflow-y-auto px-4 pb-44 space-y-3 no-scrollbar">
        {items.length === 0 ? (
          <div className="mt-10 text-center space-y-2">
            <Clock className="w-7 h-7 text-[#D6B15E]/60 mx-auto" />
            <p className="text-sm text-[#D7E0DC] font-medium">No memories yet</p>
            <p className="text-xs text-[#8E9B96]">
              Voice wishes and celebration reels appear here automatically.
            </p>
          </div>
        ) : (
          items.map(({ id, wish }) => {
            const isRealWish = !id.startsWith('msg_');
            const isPlaying = playingId === wish.id;
            return (
              <article
                key={id}
                className="rounded-3xl bg-[#1A2020]/95 border border-white/10 hover:border-[#D6B15E]/40 p-4 space-y-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.55)] transition"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-full p-[1.5px] bg-gradient-to-b from-[#E5C472] to-[#7B5B1E] shrink-0 overflow-hidden">
                      {wish.senderPhoto ? (
                        <img
                          src={wish.senderPhoto}
                          alt={wish.senderName}
                          className="w-full h-full rounded-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full rounded-full bg-[#24322D] text-[#FFE59C] text-xs font-bold flex items-center justify-center">
                          {wish.senderName.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#F4F1EA] truncate">
                        {wish.senderName}
                      </div>
                      <div className="text-[10px] text-[#94A19C] flex items-center gap-1.5">
                        <span>{relativeTimeLabel(wish.createdAt)}</span>
                        <span>·</span>
                        <span className="text-[#D6B15E]">For {wish.recipientName}</span>
                      </div>
                    </div>
                  </div>

                  {wish.hasVideoReel && (
                    <span className="px-2 py-0.5 rounded-full bg-[#D6B15E]/15 border border-[#D6B15E]/40 text-[9px] font-mono text-[#FFE59C] flex items-center gap-1 shrink-0">
                      <Film className="w-2.5 h-2.5" />
                      <span>REEL</span>
                    </span>
                  )}
                </div>

                <p className="text-xs leading-relaxed text-[#DDE6E2]">
                  &ldquo;{wish.transcript}&rdquo;
                </p>

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => handleTogglePlay(wish)}
                    className="px-3 py-1.5 rounded-full bg-[#252C2B] hover:bg-[#2F3837] border border-[#D6B15E]/35 text-[11px] font-semibold text-[#FFE59C] flex items-center gap-1.5 transition cursor-pointer"
                  >
                    {isPlaying ? (
                      <Pause className="w-3 h-3 fill-current" />
                    ) : (
                      <Play className="w-3 h-3 fill-current" />
                    )}
                    <span>{isPlaying ? 'Playing...' : `Play 0:${String(wish.durationSec).padStart(2, '0')}`}</span>
                  </button>

                  {isRealWish && (
                    <button
                      type="button"
                      onClick={() => onDeleteWish(wish.id)}
                      aria-label={`Remove wish from ${wish.senderName}`}
                      className="text-[11px] text-[#8E9B96] hover:text-rose-400 flex items-center gap-1 transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
};

export default TimelineView;
