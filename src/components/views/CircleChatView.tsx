import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  Download,
  EyeOff,
  Gift,
  Image as ImageIcon,
  Lock,
  Mic,
  Pause,
  Play,
  Sparkles,
  Square,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type { ChatMessage, Friend, MessageDeliveryStatus } from '../../types';
import { blobToDataUrl, encryptAndUploadMedia, validateMediaFileSize } from '../../lib/s3Media';
import { daysUntilAnnualDate, formatTimeShort } from '../../lib/dates';
import { BrassMedallionAvatar } from '../BrassMedallionAvatar';

interface CircleChatViewProps {
  myMemberId?: string;
  friends: Friend[];
  activeFriendId: string;
  onSelectFriendId: (id: string) => void;
  messages: ChatMessage[];
  isOnline?: boolean;
  onlineMemberIds?: Set<string>;
  onSendMessage: (msg: ChatMessage) => void;
  onUpdateMessage?: (msg: ChatMessage) => void;
  onOpenGifting?: (friendId: string) => void;
  onToast: (msg: string) => void;
  onBack?: () => void;
  backLabel?: string;
}

interface PendingDraft {
  kind: 'image' | 'video' | 'audio';
  blob: Blob;
  previewUrl: string;
  durationSec?: number;
}

const WAVE_HEIGHTS = [
  24, 42, 68, 52, 86, 62, 95, 76, 48, 88, 100, 74, 58, 84, 66, 44, 72, 50, 36, 56, 34, 24,
];

const GROVE_EMBERS = ['💛', '🌿', '✨', '🕯️', '🫶'] as const;

function pickSupportedAudioMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = [
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m));
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/**
 * WhatsApp-familiar delivery tick validation adapted to Friend Grove's dark-studio theme:
 * - queued (your internet OFF): muted amber clock until reconnected
 * - sent (recipient internet OFF): 1 crisp single tick
 * - delivered (recipient internet ON): 2 crisp double ticks
 * - read (recipient viewed): 2 luminous blue double ticks with subtle sapphire glow
 */
const DeliveryTicks: React.FC<{ status?: MessageDeliveryStatus }> = ({ status = 'sent' }) => {
  if (status === 'queued') {
    return (
      <Clock
        className="w-3 h-3 text-[#E5B85C] shrink-0"
        aria-label="Queued offline, waiting for internet"
      />
    );
  }
  if (status === 'sent') {
    return (
      <Check
        className="w-3.5 h-3.5 text-[#9BB4A7] stroke-[2.3] shrink-0"
        aria-label="Sent, recipient offline"
      />
    );
  }
  if (status === 'delivered') {
    return (
      <CheckCheck
        className="w-3.5 h-3.5 text-[#DCE7E1] stroke-[2.3] shrink-0"
        aria-label="Delivered, recipient online"
      />
    );
  }
  return (
    <CheckCheck
      className="w-3.5 h-3.5 text-[#58C7FF] stroke-[2.4] shrink-0 drop-shadow-[0_0_5px_rgba(88,199,255,0.65)]"
      aria-label="Seen by recipient"
    />
  );
};

interface VoiceCapsulePlayerProps {
  src?: string;
  durationSec?: number;
  encrypted?: boolean;
  isMe?: boolean;
  deliveryStatus?: MessageDeliveryStatus;
  onInspectReceipt?: (e: React.MouseEvent) => void;
}

const VoiceCapsulePlayer: React.FC<VoiceCapsulePlayerProps> = ({
  src,
  durationSec = 0,
  encrypted = true,
  isMe = false,
  deliveryStatus,
  onInspectReceipt,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [total, setTotal] = useState(durationSec);

  useEffect(() => {
    setTotal(durationSec);
  }, [durationSec]);

  const togglePlay = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = audioRef.current;
    if (!el || !src) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      try {
        await el.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
    }
  };

  return (
    <div className="flex items-center gap-3 min-w-[232px] max-w-full">
      {src && (
        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setTotal(Math.round(d));
          }}
          onTimeUpdate={(e) => {
            const el = e.currentTarget;
            setElapsed(el.currentTime);
            const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : total || 1;
            setProgress(Math.min(1, el.currentTime / dur));
          }}
          onEnded={() => {
            setPlaying(false);
            setProgress(0);
            setElapsed(0);
          }}
        />
      )}

      <button
        type="button"
        onClick={togglePlay}
        disabled={!src}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className="w-10 h-10 rounded-full bg-gradient-to-b from-[#F4D88A] via-[#D6B15E] to-[#9B752A] text-[#141007] shadow-[0_4px_16px_rgba(214,177,94,0.38)] flex items-center justify-center shrink-0 transition active:scale-95 cursor-pointer disabled:opacity-45"
      >
        {playing ? (
          <Pause className="w-4 h-4 fill-current" />
        ) : (
          <Play className="w-4 h-4 fill-current ml-0.5" />
        )}
      </button>

      <div className="flex-1 flex items-center gap-[2.5px] h-8">
        {WAVE_HEIGHTS.map((h, i) => {
          const ratio = i / WAVE_HEIGHTS.length;
          const active = playing || elapsed > 0 ? ratio <= progress : ratio <= 0.56;
          return (
            <span
              key={i}
              className={`w-[2.5px] rounded-full transition-colors ${
                active
                  ? 'bg-gradient-to-b from-[#FFF0BE] via-[#E8C873] to-[#B78F3A] shadow-[0_0_6px_rgba(232,200,115,0.45)]'
                  : 'bg-[#D6B15E]/32'
              }`}
              style={{ height: `${h}%` }}
            />
          );
        })}
      </div>

      <button
        type="button"
        onClick={onInspectReceipt}
        className="flex flex-col items-end justify-center shrink-0 pl-0.5 cursor-pointer"
      >
        <span className="text-[11px] font-semibold text-[#E9D7A6] fg-num leading-none">
          {playing || elapsed > 0 ? formatSec(elapsed) : formatSec(total)}
        </span>
        <span className="flex items-center gap-1 mt-1">
          {encrypted && <Lock className="w-2.5 h-2.5 text-[#C9A657]/85" aria-hidden="true" />}
          {isMe && <DeliveryTicks status={deliveryStatus} />}
        </span>
      </button>
    </div>
  );
};

export const CircleChatView: React.FC<CircleChatViewProps> = ({
  myMemberId,
  friends,
  activeFriendId,
  onSelectFriendId,
  messages,
  isOnline = true,
  onlineMemberIds,
  onSendMessage,
  onUpdateMessage,
  onOpenGifting,
  onToast,
  onBack,
  backLabel = 'Circle',
}) => {
  const [text, setText] = useState('');
  const [pending, setPending] = useState<PendingDraft | null>(null);
  const [sending, setSending] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [whisperArmed, setWhisperArmed] = useState(false);
  const [reactingMessageId, setReactingMessageId] = useState<string | null>(null);
  const [inspectedReceiptId, setInspectedReceiptId] = useState<string | null>(null);
  const [viewerImage, setViewerImage] = useState<{
    src: string;
    caption?: string;
    senderLabel: string;
    timestamp: string;
  } | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const recSecRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const threadListRef = useRef<HTMLDivElement | null>(null);
  const lastTapRef = useRef<{ id: string; at: number } | null>(null);
  const isMountedRef = useRef(true);
  const pendingRef = useRef<PendingDraft | null>(null);
  pendingRef.current = pending;

  const friend = friends.find((f) => f.id === activeFriendId) || friends[0];
  const thread = messages.filter((m) => m.friendId === friend?.id);
  const bdayDays = friend ? daysUntilAnnualDate(friend.birthday) : 999;

  const recipientOnline = Boolean(
    isOnline && friend && (onlineMemberIds ? onlineMemberIds.has(friend.id) : false)
  );
  const birthdayPiece =
    bdayDays === 0
      ? 'B’day today!'
      : bdayDays < 366
      ? `B’day in ${bdayDays}d`
      : 'Close Circle';

  const headerSubtitle = !isOnline
    ? 'Offline · Messages queue locally'
    : recipientOnline
    ? `Online · ${birthdayPiece}`
    : `Offline · ${birthdayPiece}`;

  useEffect(() => {
    if (threadListRef.current) {
      threadListRef.current.scrollTop = threadListRef.current.scrollHeight;
    }
  }, [thread.length, activeFriendId]);

  useEffect(() => {
    if (!viewerImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setViewerImage(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewerImage]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (pendingRef.current?.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(pendingRef.current.previewUrl);
      }
    };
  }, []);

  const discardPending = () => {
    if (pending?.previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(pending.previewUrl);
    }
    setPending(null);
  };

  const handleMediaSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const kind: 'image' | 'video' = file.type.startsWith('video/') ? 'video' : 'image';
    const check = validateMediaFileSize(file, kind);
    if (!check.ok) {
      onToast(check.error);
      e.target.value = '';
      return;
    }
    discardPending();
    const previewUrl = URL.createObjectURL(file);
    setPending({ kind, blob: file, previewUrl });
    e.target.value = '';
  };

  const toggleVoiceRecording = async () => {
    if (isRecording) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      setIsRecording(false);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      return;
    }

    discardPending();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickSupportedAudioMime();
      const mr = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recSecRef.current = 0;
      setRecSec(0);
      setIsRecording(true);

      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (!isMountedRef.current) return;
        const finalType = mr.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalType });
        if (blob.size === 0) {
          onToast('No audio recorded — try speaking a little longer');
          return;
        }
        const dataUrl = await blobToDataUrl(blob);
        if (!isMountedRef.current) return;
        setPending({
          kind: 'audio',
          blob,
          previewUrl: dataUrl,
          durationSec: Math.max(1, recSecRef.current),
        });
      };

      recorderRef.current = mr;
      mr.start(250);

      timerRef.current = window.setInterval(() => {
        recSecRef.current += 1;
        setRecSec(recSecRef.current);
        if (recSecRef.current >= 30) {
          if (timerRef.current) window.clearInterval(timerRef.current);
          setIsRecording(false);
          if (mr.state !== 'inactive') mr.stop();
        }
      }, 1000);
    } catch {
      onToast('Allow microphone access to record a voice message');
    }
  };

  const handleSend = async () => {
    if (!friend || sending) return;
    const trimmed = text.trim();
    const sendAsWhisper = whisperArmed;

    if (pending) {
      setSending(true);
      try {
        const uploaded = await encryptAndUploadMedia(
          pending.blob,
          pending.kind,
          myMemberId ? { myId: myMemberId, peerId: friend.id } : undefined
        );
        onSendMessage({
          id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          friendId: friend.id,
          sender: 'me',
          text: trimmed || undefined,
          mediaType: pending.kind,
          mediaDataUrl: uploaded.previewDataUrl,
          mediaMimeType: uploaded.mediaMimeType,
          s3ObjectKey: uploaded.syncedToAws ? uploaded.s3ObjectKey : undefined,
          encryptedIv: uploaded.syncedToAws ? uploaded.encryptedIv : undefined,
          durationSec: pending.durationSec,
          createdAt: new Date().toISOString(),
          isWhisper: sendAsWhisper || undefined,
          whisperRevealed: sendAsWhisper ? false : undefined,
        });
        setText('');
        setWhisperArmed(false);
        discardPending();
        if (isOnline) {
          onToast(
            sendAsWhisper
              ? 'Brass-sealed whisper sent'
              : pending.kind === 'audio'
              ? 'Encrypted voice note sent'
              : pending.kind === 'video'
              ? 'Encrypted video sent'
              : 'Encrypted photo sent'
          );
        }
      } finally {
        setSending(false);
      }
      return;
    }

    if (!trimmed) return;
    onSendMessage({
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      friendId: friend.id,
      sender: 'me',
      text: trimmed,
      createdAt: new Date().toISOString(),
      isWhisper: sendAsWhisper || undefined,
      whisperRevealed: sendAsWhisper ? false : undefined,
    });
    setText('');
    setWhisperArmed(false);
  };

  const handleBubbleTap = (msg: ChatMessage) => {
    if (msg.isWhisper && !msg.whisperRevealed) {
      onUpdateMessage?.({ ...msg, whisperRevealed: true });
      return;
    }
    const now = Date.now();
    if (lastTapRef.current && lastTapRef.current.id === msg.id && now - lastTapRef.current.at < 320) {
      lastTapRef.current = null;
      setReactingMessageId((curr) => (curr === msg.id ? null : msg.id));
    } else {
      lastTapRef.current = { id: msg.id, at: now };
    }
  };

  const handleSelectEmber = (msg: ChatMessage, ember: string) => {
    const nextReaction = msg.reaction === ember ? undefined : ember;
    onUpdateMessage?.({ ...msg, reaction: nextReaction });
    setReactingMessageId(null);
  };

  const toggleWhisperSeal = (msg: ChatMessage, e: React.MouseEvent) => {
    e.stopPropagation();
    onUpdateMessage?.({ ...msg, whisperRevealed: !msg.whisperRevealed });
  };

  const describeReceipt = (msg: ChatMessage): string => {
    const status = msg.deliveryStatus ?? 'sent';
    if (status === 'queued') {
      return 'Offline · Queued on your device until internet returns';
    }
    if (status === 'sent') {
      return `Sent ${formatTimeShort(msg.createdAt)} · Waiting for ${friend?.name || 'friend'}'s internet`;
    }
    if (status === 'delivered') {
      return `Delivered ${formatTimeShort(msg.deliveredAt || msg.createdAt)} · Reached ${friend?.name || 'friend'}'s phone`;
    }
    return `Seen ${formatTimeShort(msg.readAt || msg.createdAt)} · Read by ${friend?.name || 'friend'}`;
  };

  return (
    <section
      aria-label={`Private chat with ${friend?.name || 'friend'}`}
      className="relative w-full h-full flex flex-col overflow-hidden bg-[#121616] text-[#F4F1EA]"
      style={{
        backgroundImage:
          'radial-gradient(circle at 10% 4%, rgba(214, 177, 94, 0.17) 0%, rgba(214, 177, 94, 0.04) 30%, transparent 56%), radial-gradient(circle at 86% 88%, rgba(82, 176, 122, 0.08) 0%, transparent 48%), linear-gradient(180deg, #131817 0%, #111515 55%, #0E1212 100%)',
      }}
    >
      {/* Subtle Architectural Corner Crosshairs (+) matching Friend Grove Studio */}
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

      {/* Floating Smoked-Glass Private Chat Header */}
      <header className="relative z-30 px-3.5 pt-[max(1.1rem,calc(env(safe-area-inset-top,0px)+0.85rem))] pb-2">
        <div className="rounded-[22px] bg-[#1A201F]/88 border border-[#D6B15E]/28 backdrop-blur-xl px-2 py-2 flex items-center justify-between gap-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.58)]">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="h-9 px-2.5 rounded-full bg-white/[0.04] hover:bg-white/[0.09] active:scale-95 border border-[#D6B15E]/35 text-[#E8D7A7] text-[11.5px] font-semibold flex items-center gap-1 transition cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#D6B15E]" aria-hidden="true" />
              <span>{backLabel}</span>
            </button>
          )}

          {/* Friend 3D Raytraced Brass Medallion + Live Online/Offline Presence */}
          <button
            type="button"
            onClick={() => friends.length > 1 && setSwitcherOpen((v) => !v)}
            className="flex-1 min-w-0 flex items-center gap-2 text-left rounded-full py-0.5 px-0.5 hover:bg-white/[0.04] transition cursor-pointer"
            aria-expanded={switcherOpen}
            aria-label="Switch private conversation"
          >
            <BrassMedallionAvatar
              src={friend?.photo}
              alt={friend?.name || 'Friend'}
              size="sm"
              status={!isOnline ? 'reconnecting' : recipientOnline ? 'online' : 'offline'}
            />

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <span className="text-[15px] font-bold tracking-[-0.02em] text-[#F4F1EA] truncate">
                  {friend?.name || 'Friend'}
                </span>
                {friends.length > 1 && (
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[#9BA8A3] shrink-0 transition-transform ${
                      switcherOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                )}
              </div>
              <p className="text-[11px] text-[#94A19C] leading-tight truncate">
                {headerSubtitle}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {friend && onOpenGifting && (
              <button
                type="button"
                onClick={() => onOpenGifting(friend.id)}
                title={`Send a gift to ${friend.name}`}
                aria-label={`Send a gift to ${friend.name}`}
                className="w-8 h-8 rounded-full bg-[#241E12] hover:bg-[#2F2717] active:scale-95 border border-[#DFBA64]/45 text-[#F0CE7D] flex items-center justify-center shadow-[0_0_14px_rgba(214,177,94,0.18)] transition cursor-pointer shrink-0"
              >
                <Gift className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}

            {isOnline ? (
              <span className="px-2.5 py-1.5 rounded-full bg-[#142B22] border border-[#52B07A]/45 text-[#9EE2BA] text-[10px] font-bold tracking-[0.07em] flex items-center gap-1 shadow-[0_0_16px_rgba(82,176,122,0.18)] shrink-0">
                <Lock className="w-3 h-3" aria-hidden="true" />
                <span>E2EE</span>
              </span>
            ) : (
              <span className="px-2.5 py-1.5 rounded-full bg-[#2B2214] border border-[#E5B85C]/45 text-[#F4D58A] text-[10px] font-bold tracking-[0.06em] flex items-center gap-1 shrink-0">
                <WifiOff className="w-3 h-3" aria-hidden="true" />
                <span>OFFLINE</span>
              </span>
            )}
          </div>
        </div>

        {/* Optional Compact Friend Switcher Dropdown */}
        {switcherOpen && friends.length > 1 && (
          <div className="mt-2 rounded-2xl bg-[#181E1E]/96 border border-[#D6B15E]/30 backdrop-blur-xl p-2 shadow-[0_18px_42px_rgba(0,0,0,0.8)] flex gap-2 overflow-x-auto no-scrollbar">
            {friends.map((f) => {
              const active = f.id === friend?.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    onSelectFriendId(f.id);
                    setSwitcherOpen(false);
                    setReactingMessageId(null);
                    setInspectedReceiptId(null);
                  }}
                  className={`shrink-0 flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-full text-xs border transition cursor-pointer ${
                    active
                      ? 'bg-[#1A372B] text-[#F4F1EA] border-[#D6B15E]/55 font-semibold'
                      : 'bg-white/[0.04] text-[#B8C2BD] border-white/10 hover:border-[#D6B15E]/35'
                  }`}
                >
                  <BrassMedallionAvatar
                    src={f.photo}
                    alt={f.name}
                    size="xs"
                    status={
                      !isOnline
                        ? 'reconnecting'
                        : onlineMemberIds?.has(f.id)
                        ? 'online'
                        : 'offline'
                    }
                  />
                  <span>{f.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Centered End-to-End Encrypted Date Micro-Pill */}
      <div className="flex justify-center pt-1 pb-2 relative z-10">
        <span className="px-3.5 py-1 rounded-full bg-[#1A201F]/80 border border-[#D6B15E]/22 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-[#C8B27A] shadow-[0_4px_14px_rgba(0,0,0,0.35)]">
          TODAY · END-TO-END ENCRYPTED
        </span>
      </div>

      {/* Private Conversation Thread */}
      <div
        ref={threadListRef}
        onClick={() => {
          if (switcherOpen) setSwitcherOpen(false);
          if (reactingMessageId) setReactingMessageId(null);
        }}
        className="flex-1 overflow-y-auto px-3.5 pt-1 pb-3 space-y-3.5 no-scrollbar select-text relative z-10"
      >
        {thread.length === 0 && (
          <div className="h-full flex items-center justify-center px-6 text-center">
            <div className="rounded-3xl bg-[#191F1F]/80 border border-[#D6B15E]/22 px-5 py-6 max-w-[285px] space-y-2 shadow-[0_12px_30px_rgba(0,0,0,0.45)]">
              <div className="w-10 h-10 mx-auto rounded-full bg-[#162C23] border border-[#52B07A]/40 text-[#9EE2BA] flex items-center justify-center">
                <Lock className="w-4 h-4" />
              </div>
              <p className="text-sm font-semibold text-[#F4F1EA]">
                {friend ? `Private thread with ${friend.name}` : 'No friends added yet'}
              </p>
              <p className="text-xs text-[#94A19C] leading-relaxed">
                {friend ? (
                  <>
                    Send encrypted messages, photos, voice notes, or tap{' '}
                    <span className="text-[#E5C472] font-semibold">✦</span> for a Brass-Sealed Whisper.
                  </>
                ) : (
                  'Tap any brass medallion on My Circle to add a close friend and start chatting privately.'
                )}
              </p>
            </div>
          </div>
        )}

        {thread.map((m) => {
          const isMe = m.sender === 'me';
          const isVeiledWhisper = Boolean(m.isWhisper && !m.whisperRevealed);
          const isAudioOnly = m.mediaType === 'audio' && !m.text;
          const isVisualMedia = m.mediaType === 'image' || m.mediaType === 'video';
          const showEmberPicker = reactingMessageId === m.id;
          const showReceipt = isMe && inspectedReceiptId === m.id;

          const toggleReceipt = (e: React.MouseEvent) => {
            e.stopPropagation();
            if (!isMe) return;
            setInspectedReceiptId((curr) => (curr === m.id ? null : m.id));
          };

          const renderEmberOverlay = () => (
            <>
              {/* Floating Grove Ember Picker on Double-Tap */}
              {showEmberPicker && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className={`absolute -top-11 ${
                    isMe ? 'right-1' : 'left-1'
                  } z-30 flex items-center gap-1 rounded-full bg-[#161C1B]/96 border border-[#D6B15E]/45 px-2 py-1 shadow-[0_12px_28px_rgba(0,0,0,0.78)] backdrop-blur-xl`}
                >
                  {GROVE_EMBERS.map((ember) => (
                    <button
                      key={ember}
                      type="button"
                      onClick={() => handleSelectEmber(m, ember)}
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-sm transition active:scale-90 cursor-pointer ${
                        m.reaction === ember
                          ? 'bg-[#D6B15E]/28 ring-1 ring-[#E5C472]'
                          : 'hover:bg-white/[0.08]'
                      }`}
                    >
                      {ember}
                    </button>
                  ))}
                </div>
              )}

              {/* Pinned Golden Ember Reaction Badge */}
              {m.reaction && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setReactingMessageId((curr) => (curr === m.id ? null : m.id));
                  }}
                  className={`absolute -bottom-2.5 ${
                    isMe ? 'left-2.5' : 'right-2.5'
                  } z-20 px-2 py-0.5 rounded-full bg-[#19201F] border border-[#D6B15E]/50 text-xs shadow-[0_4px_14px_rgba(0,0,0,0.65)] cursor-pointer`}
                  aria-label="Change ember reaction"
                >
                  {m.reaction}
                </button>
              )}
            </>
          );

          const renderReceiptStrip = () =>
            showReceipt ? (
              <div
                className={`mt-1.5 flex ${isMe ? 'justify-end' : 'justify-start'}`}
              >
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#171D1D]/92 border border-[#D6B15E]/24 text-[10px] text-[#B8C4BE] shadow">
                  <DeliveryTicks status={m.deliveryStatus} />
                  <span>{describeReceipt(m)}</span>
                </span>
              </div>
            ) : null;

          // 1) Brass-Sealed Whisper Veil (Tap to Unveil!)
          if (isVeiledWhisper) {
            return (
              <div key={m.id} className={m.reaction ? 'pb-2' : undefined}>
                <div className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                  <div
                    onClick={() => handleBubbleTap(m)}
                    className={`relative max-w-[84%] rounded-[20px] px-4 py-3 border border-[#E5C472]/55 bg-[#1B1912]/95 shadow-[0_12px_28px_rgba(0,0,0,0.55)] overflow-hidden cursor-pointer active:scale-[0.99] transition ${
                      isMe ? 'rounded-br-[6px]' : 'rounded-bl-[6px]'
                    }`}
                  >
                    <div
                      aria-hidden="true"
                      className="fg-whisper-veil pointer-events-none absolute inset-0"
                    />
                    <div className="relative z-10 flex items-center gap-2.5">
                      <span className="w-8 h-8 rounded-full bg-gradient-to-b from-[#F4D88A] via-[#D6B15E] to-[#987227] text-[#141007] flex items-center justify-center shrink-0 shadow-[0_4px_14px_rgba(214,177,94,0.4)]">
                        <Sparkles className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-bold text-[#F5DE9B] tracking-[-0.01em]">
                          Brass-Sealed Whisper
                        </div>
                        <div className="text-[11px] text-[#C8BA92]">
                          Tap to gently unveil private{' '}
                          {m.mediaType === 'audio'
                            ? 'voice note'
                            : m.mediaType === 'image'
                            ? 'photo'
                            : m.mediaType === 'video'
                            ? 'video'
                            : 'message'}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={toggleReceipt}
                      className="relative z-10 mt-2 ml-auto text-[10px] flex items-center justify-end gap-1 fg-num text-[#D6C493] cursor-pointer"
                    >
                      <span>{formatTimeShort(m.createdAt)}</span>
                      {isMe && <DeliveryTicks status={m.deliveryStatus} />}
                    </button>

                    {renderEmberOverlay()}
                  </div>
                </div>
                {renderReceiptStrip()}
              </div>
            );
          }

          // 2) Sculpted Gold Voice Note Capsule
          if (isAudioOnly) {
            return (
              <div key={m.id} className={m.reaction ? 'pb-2' : undefined}>
                <div className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                  <div
                    onClick={() => handleBubbleTap(m)}
                    className="relative max-w-[88%] rounded-full bg-gradient-to-r from-[#2A2317] via-[#32291A] to-[#1D1B16] border border-[#D6B15E]/48 px-3 py-2.5 shadow-[0_12px_28px_rgba(0,0,0,0.52)] cursor-pointer"
                  >
                    <VoiceCapsulePlayer
                      src={m.mediaDataUrl}
                      durationSec={m.durationSec}
                      encrypted
                      isMe={isMe}
                      deliveryStatus={m.deliveryStatus}
                      onInspectReceipt={toggleReceipt}
                    />
                    {renderEmberOverlay()}
                  </div>
                </div>
                {renderReceiptStrip()}
              </div>
            );
          }

          // 3) Photo / Video Card with Signature Brushed-Brass Corners
          if (isVisualMedia) {
            return (
              <div key={m.id} className={m.reaction ? 'pb-2' : undefined}>
                <div className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                  <div
                    onClick={() => handleBubbleTap(m)}
                    className={`relative max-w-[82%] rounded-[20px] p-2 shadow-[0_14px_32px_rgba(0,0,0,0.52)] cursor-pointer ${
                      isMe
                        ? 'bg-gradient-to-br from-[#1B382B] to-[#13261E] border border-[#D6B15E]/42'
                        : 'bg-[#191F1F]/92 border border-[#D6B15E]/30'
                    }`}
                  >
                    <div className="relative rounded-[14px] overflow-hidden">
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-0 right-0 w-4 h-4 bg-gradient-to-bl from-[#F2D586] via-[#C9A048] to-transparent opacity-85 z-10"
                        style={{ clipPath: 'polygon(0 0, 100% 0, 100% 100%)' }}
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute bottom-0 left-0 w-4 h-4 bg-gradient-to-tr from-[#F2D586] via-[#C9A048] to-transparent opacity-80 z-10"
                        style={{ clipPath: 'polygon(0 0, 0 100%, 100% 100%)' }}
                      />

                      {m.mediaType === 'image' && m.mediaDataUrl ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setViewerImage({
                              src: m.mediaDataUrl!,
                              caption: m.text,
                              senderLabel: isMe ? 'You' : friend?.name ?? 'Friend',
                              timestamp: formatTimeShort(m.createdAt),
                            });
                          }}
                          aria-label="Open full image"
                          className="block w-full cursor-zoom-in focus-visible:outline-none"
                        >
                          <img
                            src={m.mediaDataUrl}
                            alt="Encrypted shared photo"
                            className="max-h-60 w-full object-cover block"
                          />
                        </button>
                      ) : m.mediaType === 'image' ? (
                        <div className="h-36 w-52 bg-[#111616] flex flex-col items-center justify-center gap-1.5 text-[#8E9B96]">
                          <ImageIcon className="w-5 h-5 text-[#D6B15E]/80" />
                          <span className="text-[11px]">Decrypting photo...</span>
                        </div>
                      ) : null}
                      {m.mediaType === 'video' && m.mediaDataUrl && (
                        <video
                          src={m.mediaDataUrl}
                          controls
                          playsInline
                          onClick={(e) => e.stopPropagation()}
                          className="max-h-60 w-full bg-black block"
                        />
                      )}
                    </div>

                    <div className="px-1.5 pt-2 pb-0.5 flex items-end justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {m.isWhisper && (
                          <button
                            type="button"
                            onClick={(e) => toggleWhisperSeal(m, e)}
                            title="Re-seal whisper"
                            className="px-1.5 py-0.5 rounded-full bg-[#D6B15E]/18 border border-[#D6B15E]/40 text-[#F2D588] text-[9.5px] font-semibold flex items-center gap-0.5 shrink-0 cursor-pointer"
                          >
                            <EyeOff className="w-2.5 h-2.5" />
                            <span>Seal</span>
                          </button>
                        )}
                        {m.text && (
                          <span className="text-[14px] leading-snug text-[#F4F1EA] break-words">
                            {m.text}
                          </span>
                        )}
                        <Lock
                          className="w-3 h-3 text-[#D6B15E]/80 shrink-0"
                          aria-hidden="true"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={toggleReceipt}
                        className={`text-[10px] shrink-0 flex items-center gap-1 fg-num cursor-pointer ${
                          isMe ? 'text-[#9EB9AA]' : 'text-[#8E9B96]'
                        }`}
                      >
                        <span>{formatTimeShort(m.createdAt)}</span>
                        {isMe && <DeliveryTicks status={m.deliveryStatus} />}
                      </button>
                    </div>

                    {renderEmberOverlay()}
                  </div>
                </div>
                {renderReceiptStrip()}
              </div>
            );
          }

          // 4) Standard Dark-Studio Text Bubble
          return (
            <div key={m.id} className={m.reaction ? 'pb-2' : undefined}>
              <div className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                <div
                  onClick={() => handleBubbleTap(m)}
                  className={`relative max-w-[84%] rounded-[20px] px-4 py-2.5 space-y-1.5 shadow-[0_10px_26px_rgba(0,0,0,0.46)] cursor-pointer ${
                    isMe
                      ? 'bg-gradient-to-br from-[#1C3B2E] via-[#173025] to-[#12241C] border border-[#D6B15E]/42 text-[#F4F1EA] rounded-br-[6px]'
                      : 'bg-[#1A2020]/90 border border-[#D6B15E]/22 text-[#F4F1EA] rounded-bl-[6px]'
                  }`}
                >
                  {m.isWhisper && (
                    <div className="flex items-center justify-between gap-2 pb-0.5">
                      <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[#E5C472] flex items-center gap-1">
                        <Sparkles className="w-2.5 h-2.5" />
                        <span>Unveiled Whisper</span>
                      </span>
                      <button
                        type="button"
                        onClick={(e) => toggleWhisperSeal(m, e)}
                        className="text-[9.5px] text-[#C8BA92] hover:text-[#F4D88A] flex items-center gap-0.5 cursor-pointer"
                      >
                        <EyeOff className="w-2.5 h-2.5" />
                        <span>Re-seal</span>
                      </button>
                    </div>
                  )}

                  {m.mediaType === 'audio' && (
                    <VoiceCapsulePlayer
                      src={m.mediaDataUrl}
                      durationSec={m.durationSec}
                      encrypted
                    />
                  )}
                  {m.text && (
                    <p className="text-[14.5px] leading-[1.48] tracking-[-0.005em] text-[#F4F1EA] break-words">
                      {m.text}
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={toggleReceipt}
                    className={`ml-auto text-[10px] flex items-center justify-end gap-1 fg-num cursor-pointer ${
                      isMe ? 'text-[#9AB7A8]' : 'text-[#8D9A95]'
                    }`}
                  >
                    {m.s3ObjectKey && (
                      <Lock className="w-2.5 h-2.5 text-[#D6B15E]/80" aria-hidden="true" />
                    )}
                    <span>{formatTimeShort(m.createdAt)}</span>
                    {isMe && <DeliveryTicks status={m.deliveryStatus} />}
                  </button>

                  {renderEmberOverlay()}
                </div>
              </div>
              {renderReceiptStrip()}
            </div>
          );
        })}
      </div>

      {/* Live Voice Recording Tray */}
      {isRecording && (
        <div className="mx-3.5 mb-2 rounded-2xl bg-[#1D1C15]/95 border border-[#D6B15E]/50 px-4 py-2.5 flex items-center justify-between gap-3 shadow-[0_10px_28px_rgba(0,0,0,0.6)] relative z-20">
          <div className="flex items-center gap-1 h-5">
            {[40, 85, 55, 100, 70, 92, 48, 80, 62, 95].map((h, i) => (
              <span
                key={i}
                className="fg-recording-bar w-1 rounded-full bg-gradient-to-t from-[#B48A34] to-[#F5DC93]"
                style={{ height: `${h}%`, animationDelay: `${i * 0.07}s` }}
              />
            ))}
          </div>
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-semibold fg-num text-[#F2D588]">
              {formatSec(recSec)} / 00:30
            </span>
            <button
              type="button"
              onClick={toggleVoiceRecording}
              className="px-3 py-1 rounded-full bg-gradient-to-b from-[#F2D588] to-[#B88D38] text-[#141007] text-[11px] font-bold cursor-pointer"
            >
              Stop &amp; review
            </button>
          </div>
        </div>
      )}

      {/* Pre-Send Review Tray (Dark-Studio Smoked Glass) */}
      {pending && !isRecording && (
        <div className="mx-3.5 mb-2 rounded-2xl bg-[#1A2020]/95 border border-[#D6B15E]/38 p-3 space-y-2.5 shadow-[0_12px_32px_rgba(0,0,0,0.65)] relative z-20">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[#E8D296]">
              {pending.kind === 'audio'
                ? 'Review encrypted voice note before sending'
                : pending.kind === 'video'
                ? 'Preview encrypted video before sending'
                : 'Preview encrypted photo before sending'}
            </span>
            <button
              type="button"
              onClick={discardPending}
              className="w-7 h-7 rounded-full bg-white/[0.06] hover:bg-[#E06D5E]/20 text-[#9BA8A3] hover:text-[#F5A89E] flex items-center justify-center transition cursor-pointer"
              aria-label="Discard attachment"
            >
              {pending.kind === 'audio' ? (
                <Trash2 className="w-3.5 h-3.5" />
              ) : (
                <X className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {pending.kind === 'image' && (
            <img
              src={pending.previewUrl}
              alt="Preview"
              className="rounded-xl max-h-40 w-full object-cover"
            />
          )}

          {pending.kind === 'video' && (
            <video
              src={pending.previewUrl}
              controls
              playsInline
              className="rounded-xl max-h-40 w-full bg-black"
            />
          )}

          {pending.kind === 'audio' && (
            <div className="rounded-full bg-[#241F15] border border-[#D6B15E]/35 px-3 py-2">
              <VoiceCapsulePlayer
                src={pending.previewUrl}
                durationSec={pending.durationSec}
                encrypted
              />
            </div>
          )}
        </div>
      )}

      {/* Subtle Whisper Mode Indicator Pill */}
      {whisperArmed && (
        <div className="px-4 pb-1 flex justify-center relative z-20">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#241E12]/95 border border-[#E5C472]/50 text-[10.5px] font-semibold text-[#F4D88A] shadow-[0_4px_16px_rgba(214,177,94,0.22)]">
            <Sparkles className="w-3 h-3" />
            <span>Brass-Sealed Whisper armed · Tap to unveil</span>
          </span>
        </div>
      )}

      {/* Floating Smoked-Glass Composer Pill (100% Mobile Android/iOS Keyboard-Safe) */}
      <div className="px-3.5 pt-1.5 pb-[max(1rem,calc(env(safe-area-inset-bottom,0px)+0.65rem))] relative z-20">
        <div
          className={`rounded-full bg-[#191F1F]/95 border p-1.5 flex items-center gap-1.5 shadow-[0_14px_38px_rgba(0,0,0,0.72)] backdrop-blur-xl transition-colors ${
            whisperArmed ? 'border-[#E5C472]/70' : 'border-[#D6B15E]/35'
          }`}
        >
          <label
            title="Attach photo or video"
            className="cursor-pointer w-10 h-10 rounded-full bg-[#212828] hover:bg-[#2A3333] border border-[#D6B15E]/30 flex items-center justify-center text-[#E5C472] transition active:scale-95 shrink-0"
          >
            <ImageIcon className="w-[18px] h-[18px]" />
            <input
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={handleMediaSelect}
            />
          </label>

          <button
            type="button"
            onClick={toggleVoiceRecording}
            className={`w-10 h-10 rounded-full border flex items-center justify-center shrink-0 transition active:scale-95 cursor-pointer ${
              isRecording
                ? 'bg-gradient-to-b from-[#F2D588] to-[#B88D38] border-[#F2D588] text-[#141007] shadow-[0_0_16px_rgba(214,177,94,0.45)]'
                : 'bg-[#212828] hover:bg-[#2A3333] border-[#D6B15E]/30 text-[#E5C472]'
            }`}
            aria-label={isRecording ? 'Stop recording voice message' : 'Record voice message'}
          >
            {isRecording ? (
              <Square className="w-4 h-4 fill-current" />
            ) : (
              <Mic className="w-[18px] h-[18px]" />
            )}
          </button>

          <input
            type="text"
            enterKeyHint="send"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder={
              whisperArmed
                ? `Whisper privately to ${friend?.name || 'friend'}...`
                : pending
                ? 'Add an optional caption...'
                : `Message ${friend?.name || 'friend'} privately...`
            }
            className="flex-1 min-w-0 bg-transparent px-1.5 py-2 text-[16px] sm:text-[14px] text-[#F4F1EA] placeholder:text-[#7E8B86] focus:outline-none select-text"
          />

          {/* Signature Friend Grove Brass-Sealed Whisper Toggle */}
          <button
            type="button"
            onClick={() => setWhisperArmed((v) => !v)}
            title={
              whisperArmed
                ? 'Disable Brass-Sealed Whisper'
                : 'Send as Brass-Sealed Whisper (tap to unveil)'
            }
            aria-pressed={whisperArmed}
            aria-label="Toggle Brass-Sealed Whisper mode"
            className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 transition active:scale-95 cursor-pointer ${
              whisperArmed
                ? 'bg-[#D6B15E]/24 border-[#E5C472]/70 text-[#F5DE9B] shadow-[0_0_12px_rgba(214,177,94,0.3)]'
                : 'bg-transparent border-transparent text-[#8F998E] hover:text-[#E5C472]'
            }`}
          >
            <Sparkles className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleSend}
            disabled={sending || (!text.trim() && !pending)}
            className="w-10 h-10 rounded-full bg-gradient-to-b from-[#F4D88A] via-[#D6B15E] to-[#AA8230] hover:brightness-105 disabled:opacity-45 text-[#141007] shadow-[0_0_20px_rgba(214,177,94,0.38)] flex items-center justify-center shrink-0 transition active:scale-95 cursor-pointer"
            aria-label="Send encrypted message"
          >
            <ArrowUpRight className="w-5 h-5 stroke-[2.3]" />
          </button>
        </div>
      </div>

      {/* Full-Screen Encrypted Photo Viewer Lightbox */}
      {viewerImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Photo from ${viewerImage.senderLabel}`}
          onClick={() => setViewerImage(null)}
          className="fixed inset-0 z-[80] bg-black/95 backdrop-blur-md flex flex-col"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center justify-between gap-3 px-4 pt-[max(1rem,calc(env(safe-area-inset-top,0px)+0.75rem))] pb-3 bg-gradient-to-b from-black/80 to-transparent"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#F4F1EA] truncate">
                {viewerImage.senderLabel}
              </p>
              <p className="text-[11px] text-[#9AA7A2]">{viewerImage.timestamp}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={viewerImage.src}
                download={`friend-grove-photo-${Date.now()}.jpg`}
                aria-label="Save photo"
                className="w-10 h-10 rounded-full bg-[#1C2323]/95 hover:bg-[#273131] border border-[#D6B15E]/35 flex items-center justify-center text-[#FFE59C] transition active:scale-95"
              >
                <Download className="w-4 h-4" />
              </a>
              <button
                type="button"
                onClick={() => setViewerImage(null)}
                aria-label="Close full image"
                className="w-10 h-10 rounded-full bg-[#1C2323]/95 hover:bg-[#273131] border border-[#D6B15E]/35 flex items-center justify-center text-[#F4F1EA] cursor-pointer transition active:scale-95"
              >
                <X className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 flex items-center justify-center p-3">
            <img
              src={viewerImage.src}
              alt={viewerImage.caption || 'Encrypted shared photo'}
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-full rounded-xl object-contain shadow-2xl select-none"
            />
          </div>

          {viewerImage.caption && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="px-5 pt-2 pb-[max(1.25rem,calc(env(safe-area-inset-bottom,0px)+1rem))] text-center bg-gradient-to-t from-black/85 to-transparent"
            >
              <p className="text-sm text-[#F4F1EA] leading-relaxed break-words">
                {viewerImage.caption}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
