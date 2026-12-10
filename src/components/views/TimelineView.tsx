import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  CalendarClock,
  Clock,
  Download,
  Image as ImageIcon,
  Pause,
  Play,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type { VoiceWish } from '../../types';
import { formatBytes } from '../../lib/s3Media';

export const TIMELINE_VINE_SRC = '/assets/timeline-vine-segment.webp?v=1';
export const TIMELINE_VINE_LIT_SRC = '/assets/timeline-vine-lit.webp?v=1';
export const TIMELINE_COIN_FRAME_SRC = '/assets/timeline-coin-frame.webp?v=1';

const VINE_CSS_W = 108;
const VINE_TILE_H = Math.round((888 / 240) * VINE_CSS_W);

export interface TimelineViewProps {
  wishes: VoiceWish[];
  onOpenWishTree: () => void;
  onDeleteWish: (id: string) => void;
  onToast: (msg: string) => void;
}

const WAVE_BARS = [
  0.24, 0.42, 0.3, 0.68, 0.52, 0.94, 0.62, 0.36, 0.8, 0.98, 0.56, 0.4,
  0.86, 0.72, 0.46, 0.9, 0.6, 0.34, 0.52, 0.28, 0.38, 0.2,
] as const;

function relativeTimeLabel(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const hrs = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60)));
  if (hrs < 1) return 'Just now';
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function formatScheduledBadge(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getWishMediaKind(w: VoiceWish): 'audio' | 'video' | 'image' | 'text' {
  if (w.mediaType === 'video' || w.s3ObjectKey?.includes('/video/')) return 'video';
  if (w.mediaType === 'image' || w.s3ObjectKey?.includes('/image/')) return 'image';
  if (w.mediaType === 'audio' || Boolean(w.audioDataUrl)) return 'audio';
  return 'text';
}

/**
 * Private Timeline Mode (PRD §2):
 * Clean sculpted antique brushed-brass botanical vine stretching seamlessly down the archive
 * (alpha-masked smoothly at top/bottom with ZERO rectangular box cutout), beveled 18K brass
 * friend medallions, smoked-glass wish cards (strictly Wish Tree wishes — never private chats),
 * expanding golden Play ripple (only for wishes with real recorded audio), and bottom-border orb.
 */
export const TimelineView: React.FC<TimelineViewProps> = ({
  wishes,
  onOpenWishTree,
  onDeleteWish,
  onToast,
}) => {
  const [filter, setFilter] = useState<'all' | 'audio' | 'video' | 'image'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playRipple, setPlayRipple] = useState<{ id: string; key: number } | null>(null);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [reelPreviewWish, setReelPreviewWish] = useState<VoiceWish | null>(null);
  const [photoLightboxUrl, setPhotoLightboxUrl] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Pure-GPU silhouette-masked vine illumination refs (ZERO flashing, ZERO blobs, ZERO scroll re-renders!)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const readLitRef = useRef<HTMLDivElement | null>(null);
  const spotLitRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const vineLightRef = useRef<{
    readCur: number;
    readTarget: number;
    spotCur: number;
    spotTarget: number;
    rafId: number;
  }>({
    readCur: 190,
    readTarget: 190,
    spotCur: 90,
    spotTarget: 90,
    rafId: 0,
  });

  // Strictly include ONLY wishes created through the Wish Tree (never private chat messages)
  const items = useMemo(() => {
    return wishes
      .filter((w) => {
        if (!w || w.id.startsWith('msg_') || w.prompt === 'Private Circle Memory') return false;
        const kind = getWishMediaKind(w);
        if (filter === 'audio') return kind === 'audio';
        if (filter === 'video') return kind === 'video';
        if (filter === 'image') return kind === 'image';
        return true;
      })
      .map((w) => ({
        id: w.id,
        createdAt: w.createdAt,
        wish: w,
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [wishes, filter]);

  const activeCardId =
    selectedId && items.some((it) => it.id === selectedId)
      ? selectedId
      : items[0]?.id ?? null;

  // Apply crisp silhouette-masked golden light strictly onto the sculpted brass vine leaves (0% idle CPU!)
  const paintVineLightMasks = (readY: number, spotY: number) => {
    const readEl = readLitRef.current;
    if (readEl) {
      const r0 = Math.max(0, Math.round(readY));
      const r1 = r0 + 160;
      const g = `linear-gradient(180deg, rgba(0,0,0,1) 0px, rgba(0,0,0,1) ${r0}px, rgba(0,0,0,0) ${r1}px)`;
      readEl.style.setProperty('-webkit-mask-image', g);
      readEl.style.maskImage = g;
    }
    const spotEl = spotLitRef.current;
    if (spotEl) {
      const s = Math.round(spotY);
      const a0 = s - 150;
      const a1 = s - 32;
      const a2 = s + 32;
      const a3 = s + 150;
      const g = `linear-gradient(180deg, rgba(0,0,0,0) ${a0}px, rgba(0,0,0,1) ${a1}px, rgba(0,0,0,1) ${a2}px, rgba(0,0,0,0) ${a3}px)`;
      spotEl.style.setProperty('-webkit-mask-image', g);
      spotEl.style.maskImage = g;
    }
  };

  const wakeVineLightLerp = () => {
    const st = vineLightRef.current;
    if (st.rafId !== 0) return;
    const step = () => {
      st.rafId = 0;
      const dr = st.readTarget - st.readCur;
      const ds = st.spotTarget - st.spotCur;
      let more = false;
      if (Math.abs(dr) > 0.6) {
        st.readCur += dr * 0.16;
        more = true;
      } else {
        st.readCur = st.readTarget;
      }
      if (Math.abs(ds) > 0.6) {
        st.spotCur += ds * 0.16;
        more = true;
      } else {
        st.spotCur = st.spotTarget;
      }
      paintVineLightMasks(st.readCur, st.spotCur);
      if (more) {
        st.rafId = window.requestAnimationFrame(step);
      }
    };
    st.rafId = window.requestAnimationFrame(step);
  };

  // Sync vine illumination smoothly on initial mount & when user taps/plays a card
  useEffect(() => {
    const st = vineLightRef.current;
    if (activeCardId) {
      const rowEl = rowRefs.current.get(activeCardId);
      if (rowEl) {
        const medallionCenterY = rowEl.offsetTop + 42;
        st.spotTarget = medallionCenterY;
        st.readTarget = Math.max(st.readTarget, medallionCenterY + 75);
        wakeVineLightLerp();
        return;
      }
    }
    paintVineLightMasks(st.readCur, st.spotCur);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCardId, items.length]);

  useEffect(() => {
    const st = vineLightRef.current;
    return () => {
      if (st.rafId !== 0) {
        window.cancelAnimationFrame(st.rafId);
        st.rafId = 0;
      }
    };
  }, []);

  const handleTimelineScroll = () => {
    const scroller = scrollContainerRef.current;
    if (!scroller) return;
    const st = vineLightRef.current;
    const scrollTop = scroller.scrollTop;
    const viewH = scroller.clientHeight || 560;
    // As the user swipes down through wishes, the sunlit reading highlight glides smoothly down the leaves
    // and permanently illuminates every read wish above it (unread wishes below remain calm unlit brass!)
    const readingFocusY = scrollTop + Math.min(260, viewH * 0.36);
    const readReachedY = scrollTop + Math.min(340, viewH * 0.52);
    st.spotTarget = Math.max(70, readingFocusY);
    st.readTarget = Math.max(st.readTarget, readReachedY);
    wakeVineLightLerp();
  };

  const stopPlayback = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlayingId(null);
  };

  useEffect(() => {
    return () => {
      if (audioRef.current) audioRef.current.pause();
    };
  }, []);

  useEffect(() => {
    if (!playingId) return;
    const timer = window.setInterval(() => {
      const a = audioRef.current;
      if (!a) return;
      if (a.ended) {
        setElapsedSec(0);
        stopPlayback();
        return;
      }
      setElapsedSec(a.currentTime || 0);
    }, 80);
    return () => window.clearInterval(timer);
  }, [playingId]);

  const handleTogglePlay = (wish: VoiceWish, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSelectedId(wish.id);

    // Strictly play ONLY real recorded audio — never play synthetic/fallback audio!
    if (!wish.audioDataUrl) {
      return;
    }

    setPlayRipple({ id: wish.id, key: Date.now() });

    if (playingId === wish.id) {
      stopPlayback();
      return;
    }

    stopPlayback();
    setElapsedSec(0);

    try {
      const a = new Audio(wish.audioDataUrl);
      audioRef.current = a;
      a.onended = () => {
        setElapsedSec(0);
        stopPlayback();
      };
      a.onerror = () => {
        setElapsedSec(0);
        stopPlayback();
      };
      setPlayingId(wish.id);
      a.play().catch(() => {
        setElapsedSec(0);
        stopPlayback();
      });
    } catch {
      stopPlayback();
    }
  };

  const handleSaveKeepsake = (wish: VoiceWish, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSavedIds((prev) => ({ ...prev, [wish.id]: true }));
    onToast(`Saved ${wish.senderName}'s keepsake to your vault`);
  };

  const handleDownloadReelPng = (wish: VoiceWish) => {
    const c = document.createElement('canvas');
    c.width = 720;
    c.height = 1280;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const bg = ctx.createRadialGradient(360, 360, 40, 360, 640, 780);
    bg.addColorStop(0, '#23312C');
    bg.addColorStop(0.55, '#161A1A');
    bg.addColorStop(1, '#0F1212');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 720, 1280);

    ctx.strokeStyle = 'rgba(214,177,94,0.48)';
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 36, 648, 1208);

    ctx.fillStyle = '#E5C472';
    ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('FRIEND GROVE · TIMELINE KEEPSAKE', 360, 130);

    ctx.fillStyle = '#F4F1EA';
    ctx.font = '700 46px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`From ${wish.senderName}`, 360, 560);

    ctx.fillStyle = '#D6B15E';
    ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`For ${wish.recipientName}`, 360, 616);

    ctx.fillStyle = '#E6ECE9';
    ctx.font = 'italic 500 30px "Plus Jakarta Sans", sans-serif';
    const words = `"${wish.transcript || wish.prompt}"`.split(' ');
    let line = '';
    let y = 710;
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > 540) {
        ctx.fillText(line, 360, y);
        line = w;
        y += 44;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, 360, y);

    ctx.fillStyle = '#8E9C96';
    ctx.font = '600 20px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      wish.audioDataUrl && wish.durationSec > 0
        ? `VOICE WISH · ${formatClock(wish.durationSec)}`
        : 'WISH TREE KEEPSAKE',
      360,
      1140
    );

    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = `friend-grove-timeline-${wish.senderName.toLowerCase().replace(/\s+/g, '-')}.png`;
    a.click();
    onToast('Saved 9:16 keepsake card');
  };

  return (
    <section
      aria-label="Private Memories Timeline"
      className="relative w-full h-full bg-[#161A1A] text-[#F4F1EA] flex flex-col overflow-hidden select-none"
    >
      {/* Subtle Top-Left Studio Softbox Atmosphere matching Inner Circle & Wish Tree */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          background:
            'radial-gradient(ellipse 88% 54% at 18% 12%, rgba(255,244,218,0.048) 0%, rgba(22,26,26,0) 64%), radial-gradient(ellipse 68% 36% at 50% 94%, rgba(214,177,94,0.08) 0%, rgba(22,26,26,0) 70%)',
        }}
      />

      {/* Delicate Studio Corner Registration Crosshairs (+) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-4 top-[max(0.9rem,env(safe-area-inset-top))] bottom-[max(0.9rem,env(safe-area-inset-bottom))] z-30"
      >
        <span className="absolute top-0 left-0 text-[13px] font-light text-[#D6B15E]/38 leading-none">+</span>
        <span className="absolute top-0 right-0 text-[13px] font-light text-[#D6B15E]/38 leading-none">+</span>
        <span className="absolute bottom-0 left-0 text-[13px] font-light text-[#D6B15E]/38 leading-none">+</span>
        <span className="absolute bottom-0 right-0 text-[13px] font-light text-[#D6B15E]/38 leading-none">+</span>
      </div>

      {/* Top Studio Header */}
      <header className="relative z-20 flex items-end justify-between gap-2 px-5 pt-[max(1.6rem,calc(env(safe-area-inset-top,0px)+1.25rem))] pb-3">
        <div>
          <p className="text-[10px] font-mono uppercase tracking-[0.22em] text-[#D6B15E]/90 mb-0.5">
            PRIVATE ARCHIVE
          </p>
          <h2 className="fg-serif text-[33px] leading-[0.98] font-bold text-[#F4F1EA] tracking-[-0.038em]">
            Timeline
          </h2>
        </div>

        <button
          type="button"
          onClick={onOpenWishTree}
          className="h-9 px-4 mb-0.5 rounded-full bg-[#1C2222]/95 hover:bg-[#252D2D] active:scale-95 border border-[#D6B15E]/60 text-[12px] font-medium text-[#F4F1EA] shadow-[0_0_16px_rgba(214,177,94,0.16)] transition cursor-pointer shrink-0"
        >
          Wish Tree
        </button>
      </header>

      {/* Filter Pills Row */}
      <div className="relative z-20 px-5 pb-3 flex items-center gap-2 overflow-x-auto no-scrollbar">
        {(
          [
            { id: 'all', label: 'All Wishes' },
            { id: 'audio', label: 'Audio' },
            { id: 'video', label: 'Video' },
            { id: 'image', label: 'Photos' },
          ] as const
        ).map((tab) => {
          const isActive = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`shrink-0 h-8 px-3.5 rounded-full text-[11.5px] font-medium transition cursor-pointer ${
                isActive
                  ? 'bg-[#21362E] border border-[#E2BF6C] text-[#F4F1EA] shadow-[0_0_14px_rgba(214,177,94,0.22)]'
                  : 'bg-[#1B2020]/85 border border-white/15 text-[#8D9994] hover:text-[#D5DDD9]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Infinite Scrollable Sculpted Brass Vine & Medallion Archive (alpha-faded seamlessly, ZERO dark box cutout!) */}
      <div
        ref={scrollContainerRef}
        onScroll={handleTimelineScroll}
        className="relative z-10 flex-1 overflow-y-auto no-scrollbar"
      >
        {items.length === 0 ? (
          <div className="mt-14 px-8 text-center space-y-2.5">
            <Clock className="w-7 h-7 text-[#D6B15E]/65 mx-auto" />
            <p className="fg-serif text-lg text-[#F4F1EA]">No wishes on your timeline yet</p>
            <p className="text-xs text-[#8E9B96] leading-relaxed">
              Birthday and friendversary wishes sent or received through the Wish Tree will appear here.
            </p>
          </div>
        ) : (
          <div className="relative min-h-full px-3 pt-2 pb-44">
            {/* SEAMLESS FORGED BRASS BOTANICAL VINE — pure alpha mask fade (ZERO box cutout!) + silhouette-locked leaf glow */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-[2px] top-0 bottom-0 w-[108px] z-0"
              style={{
                WebkitMaskImage:
                  'linear-gradient(180deg, transparent 0px, black 28px, black calc(100% - 120px), transparent 100%)',
                maskImage:
                  'linear-gradient(180deg, transparent 0px, black 28px, black calc(100% - 120px), transparent 100%)',
              }}
            >
              {/* Layer 1: Calm dormant antique brass vine (unread lower wishes stay unlit brushed bronze) */}
              <div
                className="absolute inset-0"
                style={{
                  backgroundImage: `url(${TIMELINE_VINE_SRC})`,
                  backgroundRepeat: 'repeat-y',
                  backgroundSize: `${VINE_CSS_W}px ${VINE_TILE_H}px`,
                  backgroundPosition: 'left top',
                  filter: 'brightness(0.76) saturate(0.88)',
                }}
              />

              {/* Layer 2A: Warm steady champagne-gold illumination across read/scrolled sections of the real leaves */}
              <div
                ref={readLitRef}
                className="absolute inset-0 opacity-[0.62]"
                style={{
                  backgroundImage: `url(${TIMELINE_VINE_LIT_SRC})`,
                  backgroundRepeat: 'repeat-y',
                  backgroundSize: `${VINE_CSS_W}px ${VINE_TILE_H}px`,
                  backgroundPosition: 'left top',
                  WebkitMaskImage:
                    'linear-gradient(180deg, rgba(0,0,0,1) 0px, rgba(0,0,0,1) 190px, rgba(0,0,0,0) 350px)',
                  maskImage:
                    'linear-gradient(180deg, rgba(0,0,0,1) 0px, rgba(0,0,0,1) 190px, rgba(0,0,0,0) 350px)',
                }}
              />

              {/* Layer 2B: Sunlit molten-gold highlight gliding cleanly along sculpted leaves beside the active/scrolled wish */}
              <div
                ref={spotLitRef}
                className="absolute inset-0 opacity-[0.95]"
                style={{
                  backgroundImage: `url(${TIMELINE_VINE_LIT_SRC})`,
                  backgroundRepeat: 'repeat-y',
                  backgroundSize: `${VINE_CSS_W}px ${VINE_TILE_H}px`,
                  backgroundPosition: 'left top',
                  WebkitMaskImage:
                    'linear-gradient(180deg, rgba(0,0,0,0) -60px, rgba(0,0,0,1) 58px, rgba(0,0,0,1) 122px, rgba(0,0,0,0) 240px)',
                  maskImage:
                    'linear-gradient(180deg, rgba(0,0,0,0) -60px, rgba(0,0,0,1) 58px, rgba(0,0,0,1) 122px, rgba(0,0,0,0) 240px)',
                }}
              />
            </div>

            {/* Chronological Friend Medallion + Smoked-Glass Wish Rows */}
            <div className="relative z-10 space-y-4">
              {items.map(({ id, wish }) => {
                const isExpanded = activeCardId === id;
                const mediaKind = getWishMediaKind(wish);
                const hasAudio = mediaKind === 'audio' && Boolean(wish.audioDataUrl);
                const isVideo = mediaKind === 'video';
                const isPhoto = mediaKind === 'image';
                const isFutureScheduled = Boolean(
                  wish.scheduledFor && Date.parse(wish.scheduledFor) > Date.now()
                );
                const isPlaying = hasAudio && playingId === wish.id;
                const isSaved = Boolean(savedIds[wish.id]);
                const showRipple = hasAudio && playRipple?.id === wish.id;
                const progressRatio = isPlaying
                  ? Math.min(1, elapsedSec / Math.max(1, wish.durationSec))
                  : 0;

                return (
                  <div
                    key={id}
                    ref={(el) => {
                      if (el) rowRefs.current.set(id, el);
                      else rowRefs.current.delete(id);
                    }}
                    className="relative flex items-start"
                    onClick={() => setSelectedId(id)}
                  >
                    {/* Left Forged 18K Brushed-Brass Friend Medallion seated directly onto the brass vine */}
                    <div
                      className={`shrink-0 flex justify-end transition-all duration-200 ${
                        isExpanded ? 'w-[104px] pt-2' : 'w-[104px] pt-1.5'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          if (hasAudio) {
                            handleTogglePlay(wish, e);
                          } else {
                            e.stopPropagation();
                            setSelectedId(id);
                          }
                        }}
                        aria-label={
                          hasAudio
                            ? `Play voice wish from ${wish.senderName}`
                            : `Select wish from ${wish.senderName}`
                        }
                        className={`relative rounded-full cursor-pointer transition-transform active:scale-95 ${
                          isExpanded ? 'w-[66px] h-[66px]' : 'w-[58px] h-[58px]'
                        }`}
                        style={{
                          boxShadow: isExpanded
                            ? '0 6px 20px rgba(0,0,0,0.8), 0 0 18px rgba(214,177,94,0.28)'
                            : '0 6px 16px rgba(0,0,0,0.75)',
                        }}
                      >
                        <div className="absolute inset-[10.5%] rounded-full overflow-hidden bg-[#1D2623]">
                          {wish.senderPhoto ? (
                            <img
                              src={wish.senderPhoto}
                              alt={wish.senderName}
                              draggable={false}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[#F3D891] font-semibold text-sm">
                              {wish.senderName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div
                            aria-hidden="true"
                            className="absolute inset-0 rounded-full pointer-events-none"
                            style={{
                              boxShadow:
                                'inset 0 3px 8px rgba(0,0,0,0.62), inset 0 -1px 4px rgba(255,228,158,0.35)',
                            }}
                          />
                        </div>

                        <img
                          src={TIMELINE_COIN_FRAME_SRC}
                          alt=""
                          aria-hidden="true"
                          draggable={false}
                          className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                        />
                      </button>
                    </div>

                    {/* Smoked-Glass Memory Card connected via subtle left pointer notch */}
                    <article
                      className={`relative flex-1 min-w-0 ml-3 rounded-[20px] transition-all duration-200 cursor-pointer ${
                        isExpanded
                          ? 'bg-[#191E1E]/92 border border-[#E5C472]/85 p-3.5 shadow-[0_0_24px_rgba(214,177,94,0.22),0_14px_32px_rgba(0,0,0,0.68)]'
                          : 'bg-[#181D1D]/88 border border-[#D6B15E]/34 hover:border-[#D6B15E]/58 px-3.5 py-3 shadow-[0_8px_22px_rgba(0,0,0,0.55)]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute -left-[6px] top-[26px] w-[11px] h-[11px] rotate-45 ${
                          isExpanded
                            ? 'bg-[#191E1E] border-l border-b border-[#E5C472]/85'
                            : 'bg-[#181D1D] border-l border-b border-[#D6B15E]/34'
                        }`}
                      />

                      {isExpanded ? (
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="text-[16px] font-medium text-[#F4F1EA] leading-tight truncate">
                                {wish.senderName}
                              </h3>
                              <p className="text-[11px] text-[#9AA6A1] mt-0.5 truncate">
                                {relativeTimeLabel(wish.createdAt)} · For {wish.recipientName}
                              </p>
                            </div>

                            {isFutureScheduled && wish.scheduledFor ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#2B2214] border border-[#E5C472]/55 text-[9.5px] font-medium text-[#FFE59C] shrink-0">
                                <CalendarClock className="w-3 h-3" />
                                <span>{formatScheduledBadge(wish.scheduledFor)}</span>
                              </span>
                            ) : wish.hasVideoReel ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setReelPreviewWish(wish);
                                }}
                                className="px-2.5 py-0.5 rounded-full bg-[#1F3A30] border border-[#6FB28E]/65 text-[9.5px] font-mono tracking-[0.06em] text-[#D7F4E4] shrink-0 cursor-pointer hover:brightness-110 transition"
                              >
                                9:16 REEL
                              </button>
                            ) : null}
                          </div>

                          <div className="flex items-center gap-2.5">
                            <div className="flex-1 min-w-0 space-y-2">
                              {hasAudio ? (
                                <div className="flex items-center gap-2">
                                  <div className="relative shrink-0">
                                    {showRipple && (
                                      <span
                                        key={playRipple.key}
                                        aria-hidden="true"
                                        className="fg-play-ripple pointer-events-none absolute -inset-1 rounded-full border-2 border-[#FFE699] shadow-[0_0_16px_rgba(245,192,76,0.85)]"
                                      />
                                    )}
                                    <button
                                      type="button"
                                      onClick={(e) => handleTogglePlay(wish, e)}
                                      aria-label={isPlaying ? 'Pause voice wish' : 'Play voice wish'}
                                      className="relative z-10 w-9 h-9 rounded-full bg-gradient-to-b from-[#EDD28C] to-[#B78A34] text-[#171208] flex items-center justify-center shadow-[0_3px_12px_rgba(214,177,94,0.35)] active:scale-95 transition cursor-pointer"
                                    >
                                      {isPlaying ? (
                                        <Pause className="w-4 h-4 fill-current" />
                                      ) : (
                                        <Play className="w-4 h-4 fill-current ml-0.5" />
                                      )}
                                    </button>
                                  </div>

                                  <div className="flex-1 flex flex-col gap-1 min-w-0">
                                    <div className="h-6 flex items-center gap-[2.5px]">
                                      {WAVE_BARS.map((amp, bi) => {
                                        const barNorm = bi / WAVE_BARS.length;
                                        const lit = isPlaying ? barNorm <= progressRatio : barNorm <= 0.64;
                                        const hPct = Math.round(amp * 100);
                                        return (
                                          <span
                                            key={bi}
                                            className={`flex-1 rounded-full transition-colors duration-150 ${
                                              isPlaying ? 'fg-recording-bar' : ''
                                            } ${
                                              lit
                                                ? 'bg-gradient-to-t from-[#D6A84C] via-[#FFE291] to-[#FFF6D6]'
                                                : 'bg-[#7A847F]/45'
                                            }`}
                                            style={{
                                              height: `${Math.max(18, hPct)}%`,
                                              animationDelay: isPlaying ? `${(bi % 6) * 85}ms` : undefined,
                                            }}
                                          />
                                        );
                                      })}
                                    </div>
                                    <div className="text-[10px] font-mono fg-num text-[#B6C0BB] text-right leading-none">
                                      {formatClock(isPlaying ? elapsedSec : 0)} / {formatClock(wish.durationSec)}
                                    </div>
                                  </div>
                                </div>
                              ) : isVideo ? (
                                <div
                                  className="space-y-1.5"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {wish.mediaDataUrl ? (
                                    <video
                                      src={wish.mediaDataUrl}
                                      controls
                                      playsInline
                                      className="w-full max-h-56 rounded-2xl bg-black border border-[#D6B15E]/35 object-contain"
                                    />
                                  ) : (
                                    <div className="h-28 rounded-2xl bg-[#111515] border border-[#D6B15E]/25 flex flex-col items-center justify-center gap-1.5 text-[#9BA7A2]">
                                      <Video className="w-5 h-5 text-[#E5C472]" />
                                      <span className="text-[11px]">Decrypting birthday video...</span>
                                    </div>
                                  )}
                                  {wish.mediaSizeBytes ? (
                                    <div className="text-[10px] font-mono text-[#9BA7A2] flex items-center gap-1.5">
                                      <Video className="w-3 h-3 text-[#E5C472]" />
                                      <span>
                                        Birthday Video · {formatBytes(wish.mediaSizeBytes)}
                                        {wish.durationSec > 0 ? ` · ${formatClock(wish.durationSec)}` : ''}
                                      </span>
                                    </div>
                                  ) : null}
                                </div>
                              ) : isPhoto ? (
                                <div className="space-y-1.5">
                                  {wish.mediaDataUrl ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setPhotoLightboxUrl(wish.mediaDataUrl ?? null);
                                      }}
                                      className="block w-full overflow-hidden rounded-2xl border border-[#D6B15E]/40 bg-[#111515] cursor-pointer"
                                    >
                                      <img
                                        src={wish.mediaDataUrl}
                                        alt={`Birthday photo from ${wish.senderName}`}
                                        className="w-full max-h-60 object-cover"
                                      />
                                    </button>
                                  ) : (
                                    <div className="h-28 rounded-2xl bg-[#111515] border border-[#D6B15E]/25 flex flex-col items-center justify-center gap-1.5 text-[#9BA7A2]">
                                      <ImageIcon className="w-5 h-5 text-[#E5C472]" />
                                      <span className="text-[11px]">Decrypting birthday photo...</span>
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#242B2A]/90 border border-[#D6B15E]/25 text-[10px] font-medium text-[#E5C472]">
                                  <Sparkles className="w-3 h-3" />
                                  <span>{wish.prompt || 'Birthday Wish'}</span>
                                </div>
                              )}

                              {wish.transcript && (
                                <p className="text-[12px] italic leading-[1.42] text-[#E6ECE9] line-clamp-3">
                                  {wish.transcript}
                                </p>
                              )}
                            </div>

                            {wish.hasVideoReel && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setReelPreviewWish(wish);
                                }}
                                aria-label={`Open 9:16 celebration reel from ${wish.senderName}`}
                                className="relative w-[56px] h-[86px] rounded-[11px] p-[2px] bg-gradient-to-b from-[#EBD088] via-[#8F6C29] to-[#C8A14C] shadow-[0_6px_18px_rgba(0,0,0,0.75)] shrink-0 overflow-hidden cursor-pointer active:scale-95 transition"
                              >
                                <div className="relative w-full h-full rounded-[9px] overflow-hidden bg-[#1D2824]">
                                  {wish.senderPhoto ? (
                                    <img
                                      src={wish.senderPhoto}
                                      alt=""
                                      draggable={false}
                                      className="w-full h-full object-cover brightness-90"
                                    />
                                  ) : null}
                                  <div
                                    aria-hidden="true"
                                    className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-[#E5C472]/15"
                                  />
                                  <span className="absolute bottom-1.5 inset-x-0 flex justify-center">
                                    <span className="w-5 h-5 rounded-full bg-black/55 border border-[#E5C472]/70 flex items-center justify-center text-[#FFE8A6]">
                                      <Play className="w-2.5 h-2.5 fill-current ml-0.5" />
                                    </span>
                                  </span>
                                </div>
                              </button>
                            )}
                          </div>

                          <div className="flex items-center justify-between pt-0.5">
                            <button
                              type="button"
                              onClick={(e) => handleSaveKeepsake(wish, e)}
                              className={`flex items-center gap-1.5 text-[11.5px] font-medium transition cursor-pointer ${
                                isSaved ? 'text-[#FFE291]' : 'text-[#D3DCD7] hover:text-[#FFE291]'
                              }`}
                            >
                              <Bookmark
                                className={`w-3.5 h-3.5 ${
                                  isSaved ? 'fill-[#E5C472] text-[#E5C472]' : 'text-[#D6B15E]'
                                }`}
                              />
                              <span>{isSaved ? 'Saved' : 'Save'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (playingId === wish.id) stopPlayback();
                                onDeleteWish(wish.id);
                              }}
                              aria-label={`Remove wish from ${wish.senderName}`}
                              className="flex items-center gap-1 text-[10.5px] text-[#83918B] hover:text-rose-400 transition cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Remove</span>
                            </button>
                          </div>

                          {isPlaying && (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute -bottom-[5px] -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-gradient-to-b from-[#FFF6D6] to-[#E5B44A] shadow-[0_0_12px_rgba(255,216,112,0.95)] transition-[left] duration-100 ease-linear"
                              style={{ left: `${(10 + progressRatio * 80).toFixed(1)}%` }}
                            />
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 truncate">
                              <span className="text-[14px] font-medium text-[#F4F1EA]">
                                {wish.senderName}
                              </span>
                              <span className="text-[11px] text-[#8D9994]">
                                {' '}
                                · {relativeTimeLabel(wish.createdAt)} · For {wish.recipientName}
                              </span>
                            </div>
                            {isFutureScheduled && wish.scheduledFor ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#2B2214] border border-[#E5C472]/50 text-[8.5px] font-medium text-[#FFE59C] shrink-0">
                                <CalendarClock className="w-2.5 h-2.5" />
                                <span>Scheduled</span>
                              </span>
                            ) : isVideo ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#1F2C27] border border-[#D6B15E]/45 text-[8.5px] font-mono text-[#FFE59C] shrink-0">
                                <Video className="w-2.5 h-2.5" />
                                <span>VIDEO</span>
                              </span>
                            ) : isPhoto ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#1F2C27] border border-[#D6B15E]/45 text-[8.5px] font-mono text-[#FFE59C] shrink-0">
                                <ImageIcon className="w-2.5 h-2.5" />
                                <span>PHOTO</span>
                              </span>
                            ) : null}
                          </div>

                          {hasAudio && (
                            <div className="flex items-center gap-2">
                              <div className="relative shrink-0">
                                {showRipple && (
                                  <span
                                    key={playRipple.key}
                                    aria-hidden="true"
                                    className="fg-play-ripple pointer-events-none absolute -inset-1 rounded-full border-2 border-[#FFE699]"
                                  />
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => handleTogglePlay(wish, e)}
                                  aria-label={`Play ${wish.senderName}'s wish`}
                                  className="relative z-10 w-7 h-7 rounded-full bg-gradient-to-b from-[#EBD088] to-[#B58831] text-[#171208] flex items-center justify-center shadow cursor-pointer active:scale-95 transition"
                                >
                                  {isPlaying ? (
                                    <Pause className="w-3 h-3 fill-current" />
                                  ) : (
                                    <Play className="w-3 h-3 fill-current ml-0.5" />
                                  )}
                                </button>
                              </div>

                              <span className="text-[11.5px] font-medium text-[#DCE4E0] fg-num shrink-0">
                                Play {formatClock(wish.durationSec)}
                              </span>

                              <div className="flex-1 h-4 flex items-center gap-[2px] min-w-0 opacity-75">
                                {WAVE_BARS.slice(0, 14).map((amp, bi) => (
                                  <span
                                    key={bi}
                                    className="flex-1 rounded-full bg-[#B9B093]/70"
                                    style={{ height: `${Math.max(18, Math.round(amp * 100))}%` }}
                                  />
                                ))}
                              </div>
                            </div>
                          )}

                          {isPhoto && wish.mediaDataUrl && (
                            <img
                              src={wish.mediaDataUrl}
                              alt={`Birthday photo from ${wish.senderName}`}
                              className="w-full h-24 rounded-xl object-cover border border-[#D6B15E]/30"
                            />
                          )}

                          {wish.transcript ? (
                            <p className="text-[11.5px] italic leading-snug text-[#D4DDD8] line-clamp-2">
                              {wish.transcript}
                            </p>
                          ) : !hasAudio && !isPhoto ? (
                            <p className="text-[11px] text-[#9AA6A1]">
                              {isVideo ? 'Tap to watch birthday video' : wish.prompt || 'Birthday Wish'}
                            </p>
                          ) : null}
                        </div>
                      )}
                    </article>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Smooth Bottom Charcoal Fade behind the floating 3D Heritage Lantern Hub */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-32 z-20"
        style={{
          background:
            'linear-gradient(0deg, #131717 18%, rgba(19,23,23,0.82) 56%, rgba(19,23,23,0) 100%)',
        }}
      />

      {/* Fullscreen Photo Wish Lightbox */}
      {photoLightboxUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Birthday photo wish preview"
          className="absolute inset-0 z-50 bg-black/92 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setPhotoLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setPhotoLightboxUrl(null)}
            aria-label="Close photo preview"
            className="absolute right-4 top-[max(1.25rem,calc(env(safe-area-inset-top,0px)+1rem))] w-10 h-10 rounded-full bg-[#1C2323]/95 border border-[#D6B15E]/35 flex items-center justify-center text-[#F4F1EA] cursor-pointer shadow-lg"
          >
            <X className="w-4 h-4" />
          </button>
          <img
            src={photoLightboxUrl}
            alt="Birthday wish photo"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[82vh] rounded-2xl border border-[#D6B15E]/40 object-contain shadow-2xl"
          />
        </div>
      )}

      {/* 9:16 Celebration Reel Preview & Export Modal */}
      {reelPreviewWish && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`9:16 celebration reel from ${reelPreviewWish.senderName}`}
          className="absolute inset-0 z-50 bg-[#0D1010]/92 backdrop-blur-md flex flex-col items-center justify-center px-5 pt-[max(1.25rem,calc(env(safe-area-inset-top,0px)+1rem))] pb-[max(1.25rem,calc(env(safe-area-inset-bottom,0px)+1rem))] gap-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReelPreviewWish(null);
          }}
        >
          <button
            type="button"
            onClick={() => setReelPreviewWish(null)}
            aria-label="Close reel preview"
            className="absolute right-4 top-[max(1.25rem,calc(env(safe-area-inset-top,0px)+1rem))] w-10 h-10 rounded-full bg-[#1C2323]/95 border border-[#D6B15E]/35 flex items-center justify-center text-[#F4F1EA] cursor-pointer shadow-lg"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="relative w-full max-w-[270px] aspect-[9/16] rounded-[26px] overflow-hidden border border-[#E5C472]/55 bg-gradient-to-b from-[#1F2C27] via-[#151A1A] to-[#0E1111] shadow-[0_24px_60px_rgba(0,0,0,0.9)] flex flex-col items-center justify-between p-5 text-center">
            <span className="text-[9.5px] font-mono uppercase tracking-[0.2em] text-[#E5C472]/85">
              9:16 CELEBRATION REEL
            </span>
            <div className="flex flex-col items-center gap-3">
              <div className="relative w-24 h-24">
                <div className="absolute inset-[10.5%] rounded-full overflow-hidden bg-[#1D2623]">
                  {reelPreviewWish.senderPhoto ? (
                    <img
                      src={reelPreviewWish.senderPhoto}
                      alt={reelPreviewWish.senderName}
                      className="w-full h-full object-cover"
                    />
                  ) : null}
                </div>
                <img
                  src={TIMELINE_COIN_FRAME_SRC}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                />
              </div>
              <div>
                <h3 className="fg-serif text-xl font-semibold text-[#F4F1EA]">
                  From {reelPreviewWish.senderName}
                </h3>
                <p className="text-[11px] text-[#D6B15E] mt-0.5">
                  For {reelPreviewWish.recipientName}
                  {reelPreviewWish.audioDataUrl && reelPreviewWish.durationSec > 0
                    ? ` · ${formatClock(reelPreviewWish.durationSec)}`
                    : ''}
                </p>
              </div>
              <p className="text-xs italic leading-relaxed text-[#E4ECE8]">
                &ldquo;{reelPreviewWish.transcript || reelPreviewWish.prompt}&rdquo;
              </p>
            </div>
            <span className="text-[9px] font-mono uppercase tracking-[0.18em] text-[#8FA099]">
              FRIEND GROVE · PRIVATE VAULT
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleDownloadReelPng(reelPreviewWish)}
            className="h-10 px-5 rounded-full bg-gradient-to-r from-[#EBD088] to-[#C69A3D] text-[#141007] text-xs font-bold flex items-center gap-2 shadow-[0_6px_20px_rgba(214,177,94,0.35)] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Save 9:16 Keepsake Card</span>
          </button>
        </div>
      )}
    </section>
  );
};

export default TimelineView;
