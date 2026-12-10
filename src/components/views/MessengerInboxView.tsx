import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  CheckCheck,
  Clock,
  Lock,
  Mic,
  Search,
  Sparkles,
  Video,
  WifiOff,
  X,
} from 'lucide-react';
import type { ChatMessage, Friend, MessageDeliveryStatus } from '../../types';
import { formatTimeShort } from '../../lib/dates';
import { BrassMedallionAvatar } from '../BrassMedallionAvatar';

interface MessengerInboxViewProps {
  friends: Friend[];
  messages: ChatMessage[];
  unreadByFriend: Record<string, number>;
  isOnline?: boolean;
  onlineMemberIds?: Set<string>;
  onSelectFriend: (friendId: string) => void;
  onBack: () => void;
}

function formatInboxTimestamp(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startToday - startDate) / (1000 * 60 * 60 * 24));

  if (diffDays <= 0) return formatTimeShort(iso);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return date.toLocaleDateString('en-US', { weekday: 'short' });
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatDurationShort(sec = 0): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const InlineTicks: React.FC<{ status?: MessageDeliveryStatus }> = ({ status = 'sent' }) => {
  if (status === 'queued') {
    return <Clock className="w-3.5 h-3.5 text-[#E5B85C] shrink-0" aria-hidden="true" />;
  }
  if (status === 'sent') {
    return <Check className="w-3.5 h-3.5 text-[#8E9B95] stroke-[2.3] shrink-0" aria-hidden="true" />;
  }
  if (status === 'delivered') {
    return (
      <CheckCheck className="w-3.5 h-3.5 text-[#C8D4CE] stroke-[2.3] shrink-0" aria-hidden="true" />
    );
  }
  return (
    <CheckCheck
      className="w-3.5 h-3.5 text-[#58C7FF] stroke-[2.4] shrink-0 drop-shadow-[0_0_5px_rgba(88,199,255,0.55)]"
      aria-hidden="true"
    />
  );
};

export const MessengerInboxView: React.FC<MessengerInboxViewProps> = ({
  friends,
  messages,
  unreadByFriend,
  isOnline = true,
  onlineMemberIds,
  onSelectFriend,
  onBack,
}) => {
  const [query, setQuery] = useState('');

  const onlineFriends = useMemo(
    () => (isOnline && onlineMemberIds ? friends.filter((f) => onlineMemberIds.has(f.id)) : []),
    [friends, isOnline, onlineMemberIds]
  );

  const conversations = useMemo(() => {
    const latestByFriend = new Map<string, ChatMessage>();
    for (const msg of messages) {
      const prev = latestByFriend.get(msg.friendId);
      if (!prev || msg.createdAt.localeCompare(prev.createdAt) >= 0) {
        latestByFriend.set(msg.friendId, msg);
      }
    }

    const q = query.trim().toLowerCase();

    return friends
      .map((friend) => {
        const lastMessage = latestByFriend.get(friend.id);
        const unread = unreadByFriend[friend.id] ?? 0;
        return { friend, lastMessage, unread };
      })
      .filter(({ friend, lastMessage }) => {
        if (!q) return true;
        if (friend.name.toLowerCase().includes(q)) return true;
        if (lastMessage?.text && !lastMessage.isWhisper && lastMessage.text.toLowerCase().includes(q)) {
          return true;
        }
        return false;
      })
      .sort((a, b) => {
        if (b.unread !== a.unread) return b.unread - a.unread;
        const aTime = a.lastMessage?.createdAt ?? '';
        const bTime = b.lastMessage?.createdAt ?? '';
        if (aTime !== bTime) return bTime.localeCompare(aTime);
        if (a.friend.joined !== b.friend.joined) return a.friend.joined ? -1 : 1;
        return a.friend.name.localeCompare(b.friend.name);
      });
  }, [friends, messages, unreadByFriend, query]);

  return (
    <section
      aria-label="Friend Grove Messenger — All Private Chats"
      className="relative w-full h-full flex flex-col overflow-hidden bg-[#121616] text-[#F4F1EA]"
      style={{
        backgroundImage:
          'radial-gradient(circle at 8% 3%, rgba(214, 177, 94, 0.19) 0%, rgba(214, 177, 94, 0.04) 28%, transparent 55%), radial-gradient(circle at 88% 88%, rgba(82, 176, 122, 0.08) 0%, transparent 48%), linear-gradient(180deg, #131817 0%, #111515 58%, #0E1212 100%)',
      }}
    >
      {/* Architectural Corner Hairline Crosshairs (+) */}
      <span
        aria-hidden="true"
        className="pointer-events-none select-none absolute top-2.5 left-3 text-[15px] font-light text-[#D6B15E]/35 leading-none z-10"
      >
        +
      </span>
      <span
        aria-hidden="true"
        className="pointer-events-none select-none absolute top-2.5 right-3 text-[15px] font-light text-[#D6B15E]/35 leading-none z-10"
      >
        +
      </span>
      <span
        aria-hidden="true"
        className="pointer-events-none select-none absolute bottom-2 left-3 text-[15px] font-light text-[#D6B15E]/30 leading-none z-10"
      >
        +
      </span>
      <span
        aria-hidden="true"
        className="pointer-events-none select-none absolute bottom-2 right-3 text-[15px] font-light text-[#D6B15E]/30 leading-none z-10"
      >
        +
      </span>

      {/* Top Messenger Header */}
      <header className="relative z-20 px-4 pt-[max(1.2rem,calc(env(safe-area-inset-top,0px)+0.95rem))] pb-2.5">
        <p className="text-center text-[10px] font-semibold uppercase tracking-[0.2em] text-[#C8B27A] mb-1">
          FRIEND GROVE MESSENGER
        </p>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="h-9 px-3.5 rounded-full bg-[#1B2120]/85 hover:bg-[#242C2B] active:scale-95 border border-[#D6B15E]/35 text-[#E8D7A7] text-xs font-semibold flex items-center gap-1.5 shadow-[0_6px_18px_rgba(0,0,0,0.45)] transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#D6B15E]" aria-hidden="true" />
            <span>Circle</span>
          </button>

          <h2 className="fg-heading text-[26px] font-bold tracking-[-0.032em] text-[#F4F1EA] leading-none text-center truncate">
            Messages
          </h2>

          {isOnline ? (
            <span className="h-8 px-3 rounded-full bg-[#142B22] border border-[#52B07A]/45 text-[#9EE2BA] text-[10px] font-bold tracking-[0.07em] flex items-center gap-1 shadow-[0_0_16px_rgba(82,176,122,0.18)] shrink-0">
              <Lock className="w-3 h-3" aria-hidden="true" />
              <span>E2EE</span>
            </span>
          ) : (
            <span className="h-8 px-2.5 rounded-full bg-[#2B2214] border border-[#E5B85C]/45 text-[#F4D58A] text-[10px] font-bold tracking-[0.06em] flex items-center gap-1 shrink-0">
              <WifiOff className="w-3 h-3" aria-hidden="true" />
              <span>OFFLINE</span>
            </span>
          )}
        </div>

        {/* Sleek Smoked-Glass Search Pill */}
        <div className="mt-3.5 relative flex items-center rounded-full bg-[#181E1E]/90 border border-[#D6B15E]/28 px-3.5 h-11 shadow-[0_8px_24px_rgba(0,0,0,0.42)] focus-within:border-[#D6B15E]/55 transition">
          <Search className="w-4 h-4 text-[#C8B27A] shrink-0 mr-2.5" aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search private chats..."
            className="flex-1 min-w-0 bg-transparent text-[16px] sm:text-[13.5px] text-[#F4F1EA] placeholder:text-[#7E8B86] focus:outline-none select-text"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="w-6 h-6 rounded-full bg-white/[0.08] text-[#A0ABA6] hover:text-[#F4F1EA] flex items-center justify-center ml-1 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Scrollable Body: Online Strip + Private Conversations */}
      <div className="relative z-10 flex-1 overflow-y-auto px-4 pt-1 pb-[max(1.5rem,calc(env(safe-area-inset-bottom,0px)+1rem))] space-y-4 no-scrollbar">
        {/* Horizontal Online-in-Circle Brass Medallion Strip */}
        {onlineFriends.length > 0 && !query.trim() && (
          <div className="space-y-2.5">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[#C8B27A]">
              ONLINE IN CIRCLE
            </p>
            <div className="flex items-start gap-3 overflow-x-auto pb-1 no-scrollbar">
              {onlineFriends.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onSelectFriend(f.id)}
                  className="group flex flex-col items-center gap-1.5 shrink-0 w-[68px] cursor-pointer active:scale-95 transition"
                >
                  <BrassMedallionAvatar
                    src={f.photo}
                    alt={f.name}
                    size="lg"
                    status="online"
                    className="group-hover:scale-[1.05] transition-transform duration-200"
                  />
                  <span className="text-[11.5px] font-medium text-[#E5E3DC] truncate w-full text-center">
                    {f.name}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Private Conversations Cards */}
        <div className="space-y-2.5">
          {conversations.length === 0 ? (
            <div className="rounded-[22px] bg-[#191F1F]/85 border border-[#D6B15E]/22 p-6 text-center space-y-1.5">
              <p className="text-sm font-semibold text-[#F4F1EA]">No matching conversations</p>
              <p className="text-xs text-[#8E9B96]">
                {query
                  ? `No friend or chat matched "${query}".`
                  : 'Add friends to your 3D Circle to start encrypted 1-on-1 conversations.'}
              </p>
            </div>
          ) : (
            conversations.map(({ friend, lastMessage, unread }) => {
              const friendOnline = Boolean(isOnline && onlineMemberIds?.has(friend.id));
              const hasHighlight = unread > 0;
              const isMeLast = lastMessage?.sender === 'me';
              const isVeiledWhisper = Boolean(
                lastMessage?.isWhisper && !lastMessage?.whisperRevealed
              );

              return (
                <button
                  key={friend.id}
                  type="button"
                  onClick={() => onSelectFriend(friend.id)}
                  className={`w-full text-left rounded-[20px] px-3.5 py-3 flex items-center gap-3 transition active:scale-[0.99] cursor-pointer backdrop-blur-md ${
                    hasHighlight
                      ? 'bg-[#1D2220]/95 border border-[#E5C472]/60 shadow-[0_10px_28px_rgba(0,0,0,0.55),0_0_20px_rgba(214,177,94,0.14)]'
                      : 'bg-[#181E1E]/88 hover:bg-[#1E2524]/92 border border-[#D6B15E]/22 shadow-[0_8px_22px_rgba(0,0,0,0.42)]'
                  }`}
                >
                  {/* 3D Raytraced Brass Medallion Avatar + Jeweled Presence Orb */}
                  <BrassMedallionAvatar
                    src={friend.photo}
                    alt={friend.name}
                    size="md"
                    status={!isOnline ? 'reconnecting' : friendOnline ? 'online' : 'offline'}
                  />

                  {/* Name & Last Encrypted Message Preview */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[15.5px] font-bold tracking-[-0.015em] text-[#F4F1EA] truncate">
                        {friend.name}
                      </span>
                      {lastMessage && (
                        <span
                          className={`text-[11px] shrink-0 fg-num ${
                            hasHighlight ? 'text-[#E5C472] font-semibold' : 'text-[#8C9893]'
                          }`}
                        >
                          {formatInboxTimestamp(lastMessage.createdAt)}
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 text-[12.5px] text-[#A4B0AB]">
                        {lastMessage ? (
                          <>
                            {isMeLast && <InlineTicks status={lastMessage.deliveryStatus} />}

                            {isVeiledWhisper ? (
                              <span className="inline-flex items-center gap-1 text-[#ECCE82] font-medium truncate">
                                <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span className="truncate">Brass-Sealed Whisper</span>
                              </span>
                            ) : lastMessage.mediaType === 'audio' ? (
                              <span className="inline-flex items-center gap-1 text-[#D8DFDB] truncate">
                                <Mic className="w-3.5 h-3.5 text-[#D6B15E] shrink-0" aria-hidden="true" />
                                <span className="truncate fg-num">
                                  Voice note · {formatDurationShort(lastMessage.durationSec)}
                                </span>
                              </span>
                            ) : lastMessage.mediaType === 'image' ? (
                              <span className="inline-flex items-center gap-1 text-[#C4CEC9] truncate">
                                <Camera className="w-3.5 h-3.5 text-[#D6B15E] shrink-0" aria-hidden="true" />
                                <span className="truncate">
                                  {lastMessage.text || 'Encrypted photo'}
                                </span>
                              </span>
                            ) : lastMessage.mediaType === 'video' ? (
                              <span className="inline-flex items-center gap-1 text-[#C4CEC9] truncate">
                                <Video className="w-3.5 h-3.5 text-[#D6B15E] shrink-0" aria-hidden="true" />
                                <span className="truncate">
                                  {lastMessage.text || 'Encrypted video'}
                                </span>
                              </span>
                            ) : (
                              <span
                                className={`truncate ${
                                  hasHighlight ? 'text-[#EAE7DF] font-medium' : 'text-[#9BA8A3]'
                                }`}
                              >
                                {lastMessage.text}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-[#788580] truncate">
                            Tap to start an encrypted chat...
                          </span>
                        )}
                      </div>

                      {unread > 0 && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-gradient-to-b from-[#39A970] to-[#1F7048] border border-[#52B07A]/60 text-[#F7FBF8] text-[10.5px] font-bold flex items-center justify-center shrink-0 shadow-[0_0_12px_rgba(82,176,122,0.45)] fg-num">
                          {unread > 9 ? '9+' : unread}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
};
