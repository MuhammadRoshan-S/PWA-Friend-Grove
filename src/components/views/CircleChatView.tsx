import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Lock, Mic, Pause, Play, Send, Square, Trash2, X } from 'lucide-react';
import type { ChatMessage, Friend } from '../../types';
import { blobToDataUrl, encryptAndUploadMedia } from '../../lib/s3Media';
import { formatTimeShort } from '../../lib/dates';
import { Badge } from '../ui/primitives';

interface CircleChatViewProps {
  friends: Friend[];
  activeFriendId: string;
  onSelectFriendId: (id: string) => void;
  messages: ChatMessage[];
  onSendMessage: (msg: ChatMessage) => void;
  onToast: (msg: string) => void;
}

interface PendingDraft {
  kind: 'image' | 'video' | 'audio';
  blob: Blob;
  previewUrl: string;
  durationSec?: number;
}

const WAVE_HEIGHTS = [35, 65, 48, 88, 60, 95, 72, 42, 82, 58, 92, 50, 76, 44, 68, 38];

function pickSupportedAudioMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m));
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `00:${String(s).padStart(2, '0')}`;
}

interface VoicePlayerProps {
  src?: string;
  durationSec?: number;
  inverted?: boolean; // true inside olive "me" bubble
}

const VoicePlayer: React.FC<VoicePlayerProps> = ({ src, durationSec = 0, inverted = false }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [total, setTotal] = useState(durationSec);

  useEffect(() => {
    setTotal(durationSec);
  }, [durationSec]);

  const togglePlay = async () => {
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
    <div className="flex items-center gap-2.5 min-w-[205px] py-0.5">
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
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition cursor-pointer disabled:opacity-40 ${
          inverted
            ? 'bg-white text-[#4F6D3A] shadow-xs hover:scale-105'
            : 'bg-[#4F6D3A] text-white shadow-xs hover:scale-105'
        }`}
      >
        {playing ? (
          <Pause className="w-4 h-4 fill-current" />
        ) : (
          <Play className="w-4 h-4 fill-current ml-0.5" />
        )}
      </button>

      <div className="flex-1 space-y-1">
        <div className="flex items-center gap-[3px] h-6">
          {WAVE_HEIGHTS.map((h, i) => {
            const active = i / WAVE_HEIGHTS.length <= progress;
            return (
              <span
                key={i}
                className={`w-[3px] rounded-full transition-colors ${
                  inverted
                    ? active
                      ? 'bg-white'
                      : 'bg-white/35'
                    : active
                    ? 'bg-[#4F6D3A]'
                    : 'bg-[#4F6D3A]/30'
                }`}
                style={{ height: `${h}%` }}
              />
            );
          })}
        </div>
        <div
          className={`text-[10px] font-mono fg-num ${
            inverted ? 'text-white/80' : 'text-[#5C6856]'
          }`}
        >
          {playing || elapsed > 0 ? `${formatSec(elapsed)} / ${formatSec(total)}` : formatSec(total)}
        </div>
      </div>
    </div>
  );
};

export const CircleChatView: React.FC<CircleChatViewProps> = ({
  friends,
  activeFriendId,
  onSelectFriendId,
  messages,
  onSendMessage,
  onToast,
}) => {
  const [text, setText] = useState('');
  const [pending, setPending] = useState<PendingDraft | null>(null);
  const [sending, setSending] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const recSecRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const threadListRef = useRef<HTMLDivElement | null>(null);

  const friend = friends.find((f) => f.id === activeFriendId) || friends[0];
  const thread = messages.filter((m) => m.friendId === friend?.id);

  useEffect(() => {
    if (threadListRef.current) {
      threadListRef.current.scrollTop = threadListRef.current.scrollHeight;
    }
  }, [thread.length, activeFriendId]);

  const discardPending = () => {
    if (pending?.previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(pending.previewUrl);
    }
    setPending(null);
  };

  const handleMediaSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    discardPending();
    const kind: 'image' | 'video' = file.type.startsWith('video/') ? 'video' : 'image';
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
        const finalType = mr.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalType });
        if (blob.size === 0) {
          onToast('No audio recorded — try speaking a little longer');
          return;
        }
        const dataUrl = await blobToDataUrl(blob);
        setPending({
          kind: 'audio',
          blob,
          previewUrl: dataUrl,
          durationSec: Math.max(1, recSecRef.current),
        });
      };

      recorderRef.current = mr;
      mr.start(250); // Capture chunks every 250ms so short clips never end up empty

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

    if (pending) {
      setSending(true);
      try {
        const uploaded = await encryptAndUploadMedia(pending.blob, pending.kind);
        onSendMessage({
          id: `msg_${Date.now()}`,
          friendId: friend.id,
          sender: 'me',
          text: trimmed || undefined,
          mediaType: pending.kind,
          mediaDataUrl: uploaded.previewDataUrl,
          s3ObjectKey: uploaded.s3ObjectKey,
          encryptedIv: uploaded.encryptedIv,
          durationSec: pending.durationSec,
          createdAt: new Date().toISOString(),
        });
        setText('');
        discardPending();
        onToast(
          pending.kind === 'audio'
            ? 'Voice message sent'
            : pending.kind === 'video'
            ? 'Video sent'
            : 'Photo sent'
        );
      } finally {
        setSending(false);
      }
      return;
    }

    if (!trimmed) return;
    onSendMessage({
      id: `msg_${Date.now()}`,
      friendId: friend.id,
      sender: 'me',
      text: trimmed,
      createdAt: new Date().toISOString(),
    });
    setText('');
  };

  return (
    <section className="w-full h-full shrink-0 flex flex-col px-4 py-1.5 space-y-3">
      <div className="flex items-end justify-between">
        <div>
          <p className="fg-eyebrow text-[#4F6D3A] flex items-center gap-1">
            <Lock className="w-3 h-3" aria-hidden="true" />
            <span>Private circle</span>
          </p>
          <h2 className="fg-heading text-[#1C2418] mt-1">Messages</h2>
        </div>
        <Badge tone="olive">Encrypted</Badge>
      </div>

      {/* Friend Switcher */}
      <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
        {friends.map((f) => {
          const active = f.id === friend?.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => onSelectFriendId(f.id)}
              className={`shrink-0 min-h-[40px] flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full text-xs border transition cursor-pointer fg-3d-icon ${
                active
                  ? 'bg-[#4F6D3A] text-white border-[#4F6D3A] font-semibold'
                  : 'bg-white text-[#1C2418] border-[rgba(34,48,26,0.12)] hover:border-[#4F6D3A]/40'
              }`}
            >
              <img src={f.photo} alt={f.name} className="w-5 h-5 rounded-full object-cover" />
              <span>{f.name}</span>
            </button>
          );
        })}
      </div>

      {/* Thread */}
      <div
        ref={threadListRef}
        className="flex-1 overflow-y-auto fg-surface rounded-3xl p-3.5 space-y-3 text-xs no-scrollbar"
      >
        {thread.length === 0 && (
          <div className="h-full flex items-center justify-center text-[#5C6856] text-center px-6 leading-relaxed">
            Private thread with {friend?.name}. Send text, photos, videos, or a voice message.
          </div>
        )}
        {thread.map((m) => (
          <div key={m.id} className={`flex ${m.sender === 'me' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 space-y-1.5 shadow-xs ${
                m.sender === 'me'
                  ? 'bg-[#4F6D3A] text-white rounded-br-sm'
                  : 'bg-[#F3F6EE] text-[#1C2418] border border-[rgba(34,48,26,0.08)] rounded-bl-sm'
              }`}
            >
              {m.mediaType === 'image' && m.mediaDataUrl && (
                <img src={m.mediaDataUrl} alt="Shared" className="rounded-xl max-h-52 object-cover" />
              )}
              {m.mediaType === 'video' && m.mediaDataUrl && (
                <video src={m.mediaDataUrl} controls playsInline className="rounded-xl max-h-52 w-full" />
              )}
              {m.mediaType === 'audio' && (
                <VoicePlayer
                  src={m.mediaDataUrl}
                  durationSec={m.durationSec}
                  inverted={m.sender === 'me'}
                />
              )}
              {m.text && <div className="leading-[1.55] text-[15px]">{m.text}</div>}
              <div
                className={`text-[9px] text-right flex items-center justify-end gap-1 ${
                  m.sender === 'me' ? 'text-white/75' : 'text-[#5C6856]'
                }`}
              >
                {m.s3ObjectKey && <Lock className="w-2.5 h-2.5" aria-hidden="true" />}
                <span>{formatTimeShort(m.createdAt)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Live Recording Bar */}
      {isRecording && (
        <div className="fg-surface rounded-2xl px-4 py-2.5 border-[#C68B2C]/50 flex items-center justify-between text-xs">
          <div className="flex items-center gap-1 h-5">
            {[40, 85, 55, 100, 70, 92, 48, 80, 62, 95].map((h, i) => (
              <span
                key={i}
                className="fg-recording-bar w-1 rounded-full bg-[#C68B2C]"
                style={{ height: `${h}%`, animationDelay: `${i * 0.07}s` }}
              />
            ))}
          </div>
          <div className="flex items-center gap-2.5">
            <span className="font-mono fg-num text-[#B87D20] font-semibold">
              {formatSec(recSec)} / 00:30
            </span>
            <button
              type="button"
              onClick={toggleVoiceRecording}
              className="px-2.5 py-1 rounded-full bg-[#C68B2C] text-white text-[11px] font-semibold cursor-pointer"
            >
              Stop &amp; review
            </button>
          </div>
        </div>
      )}

      {/* Pre-Send Review Tray (Listen to Voice / Watch Video / Check Photo BEFORE sending!) */}
      {pending && !isRecording && (
        <div className="fg-surface rounded-2xl p-3 border-[#4F6D3A]/35 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[#4F6D3A]">
              {pending.kind === 'audio'
                ? 'Review voice message before sending'
                : pending.kind === 'video'
                ? 'Preview video before sending'
                : 'Preview photo before sending'}
            </span>
            <button
              type="button"
              onClick={discardPending}
              className="w-7 h-7 rounded-full bg-[#F3F6EE] hover:bg-[#FCE6E2] text-[#5C6856] hover:text-[#B43B2D] flex items-center justify-center transition cursor-pointer"
              aria-label="Discard attachment"
            >
              {pending.kind === 'audio' ? <Trash2 className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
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
            <VoicePlayer src={pending.previewUrl} durationSec={pending.durationSec} />
          )}
        </div>
      )}

      {/* Composer */}
      <div className="flex items-center gap-1.5 pb-1">
        <label
          title="Attach photo or video"
          className="cursor-pointer w-11 h-11 rounded-full bg-white fg-3d-icon border border-[rgba(34,48,26,0.12)] hover:border-[#4F6D3A] flex items-center justify-center text-[#4F6D3A] transition shrink-0"
        >
          <ImagePlus className="w-4 h-4" />
          <input type="file" accept="image/*,video/*" className="hidden" onChange={handleMediaSelect} />
        </label>

        <button
          type="button"
          onClick={toggleVoiceRecording}
          className={`w-11 h-11 rounded-full fg-3d-icon border flex items-center justify-center shrink-0 transition cursor-pointer ${
            isRecording
              ? 'bg-[#C68B2C] border-[#C68B2C] text-white'
              : 'bg-white border-[rgba(34,48,26,0.12)] text-[#C68B2C] hover:border-[#C68B2C]'
          }`}
          aria-label="Record voice message"
        >
          {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSend()}
          placeholder={
            pending ? 'Add an optional caption...' : `Message ${friend?.name || 'circle'}...`
          }
          className="flex-1 min-h-[44px] px-4 py-2.5 rounded-full bg-white border border-[rgba(34,48,26,0.15)] text-xs text-[#1C2418] placeholder:text-[#8E9A88] shadow-xs focus:outline-none focus:border-[#4F6D3A]"
        />

        <button
          type="button"
          onClick={handleSend}
          disabled={sending || (!text.trim() && !pending)}
          className="w-11 h-11 rounded-full bg-[#4F6D3A] hover:bg-[#3F592D] disabled:opacity-45 text-white fg-3d-icon flex items-center justify-center shrink-0 transition cursor-pointer"
          aria-label="Send"
        >
          <Send className="w-4 h-4" />
        </button>
      </div>
    </section>
  );
};
