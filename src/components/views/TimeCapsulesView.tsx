import React, { useState } from 'react';
import { CalendarHeart, Lock, Play, Plus } from 'lucide-react';
import type { Friend, TimeCapsule } from '../../types';
import { formatShortDate } from '../../lib/dates';
import { Badge, Button } from '../ui/primitives';

interface TimeCapsulesViewProps {
  friends: Friend[];
  capsules: TimeCapsule[];
  onCreateCapsule: (capsule: TimeCapsule) => void;
  onToast: (msg: string) => void;
}

export const TimeCapsulesView: React.FC<TimeCapsulesViewProps> = ({
  friends,
  capsules,
  onCreateCapsule,
  onToast,
}) => {
  const [creating, setCreating] = useState(false);
  const [friendId, setFriendId] = useState(friends[0]?.id || '');
  const [title, setTitle] = useState('');
  const [unlockDate, setUnlockDate] = useState('2027-01-01');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const target = friends.find((f) => f.id === friendId) || friends[0];
    if (!target || !title.trim()) return;
    onCreateCapsule({
      id: `cap_${Date.now()}`,
      friendId: target.id,
      friendName: target.name,
      title: title.trim(),
      unlockDate,
      locked: true,
      createdAt: new Date().toISOString(),
      notes: [{ id: `n_${Date.now()}`, label: 'Sealed voice memory', durationSec: 22 }],
    });
    setTitle('');
    setCreating(false);
  };

  return (
    <section className="w-full h-full shrink-0 overflow-y-auto px-4 py-1.5 space-y-4 pb-6 no-scrollbar">
      <div className="flex items-end justify-between">
        <div>
          <p className="fg-eyebrow text-[#4F6D3A]">Future vault</p>
          <h2 className="fg-heading text-[#1C2418] mt-1">Time capsules</h2>
        </div>
        <Button variant="secondary" size="sm" onClick={() => setCreating((v) => !v)}>
          <Plus className="w-3.5 h-3.5 text-[#4F6D3A]" aria-hidden="true" />
          <span>{creating ? 'Close' : 'Seal capsule'}</span>
        </Button>
      </div>

      {creating && (
        <form onSubmit={handleCreate} className="fg-surface rounded-3xl p-4 space-y-3 text-xs">
          <select
            value={friendId}
            onChange={(e) => setFriendId(e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2.5 rounded-2xl bg-[#FAFBF8] border border-[rgba(34,48,26,0.16)] text-[#1C2418]"
          >
            {friends.map((f) => (
              <option key={f.id} value={f.id}>
                For {f.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Milestone (e.g. Graduation Day)"
            required
            className="w-full min-h-[44px] px-3.5 py-2.5 rounded-2xl bg-[#FAFBF8] border border-[rgba(34,48,26,0.16)] text-[#1C2418] placeholder:text-[#8E9A88]"
          />
          <input
            type="date"
            value={unlockDate}
            onChange={(e) => setUnlockDate(e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2.5 rounded-2xl bg-[#FAFBF8] border border-[rgba(34,48,26,0.16)] text-[#1C2418]"
          />
          <Button type="submit" variant="primary" size="md" className="w-full">
            Lock &amp; seal capsule
          </Button>
        </form>
      )}

      <div className="space-y-3">
        {capsules.map((cap) => (
          <div key={cap.id} className="fg-surface rounded-3xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="fg-serif text-xl font-semibold text-[#1C2418] leading-tight">
                  {cap.friendName} · {cap.title}
                </div>
                <div className="text-[11px] text-[#5C6856] mt-0.5">
                  Unlocks {cap.unlockDate} · Key stays in your vault
                </div>
              </div>
              <Badge tone="honey">
                <Lock className="w-3 h-3" aria-hidden="true" />
                <span>Sealed</span>
              </Badge>
            </div>

            <div className="space-y-1.5">
              {cap.notes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onToast(`Previewing "${n.label}" (00:${n.durationSec})`)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-2xl bg-[#F3F6EE] hover:bg-[#E8EFE0] border border-[rgba(34,48,26,0.08)] flex items-center justify-between text-xs transition cursor-pointer"
                >
                  <span className="flex items-center gap-2 text-[#1C2418] font-medium">
                    <Play className="w-3 h-3 text-[#4F6D3A] fill-[#4F6D3A]" aria-hidden="true" />
                    <span>{n.label}</span>
                  </span>
                  <span className="font-mono fg-num text-[#4F6D3A] font-semibold">
                    00:{String(n.durationSec).padStart(2, '0')}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Friendversaries */}
      <div className="fg-surface rounded-3xl p-4 space-y-2.5">
        <div className="text-xs font-semibold text-[#4F6D3A] flex items-center gap-1.5">
          <CalendarHeart className="w-4 h-4" aria-hidden="true" />
          <span>Friendship anniversaries</span>
        </div>
        {friends.map((f) => (
          <div
            key={f.id}
            className="flex items-center justify-between py-2 border-b border-[rgba(34,48,26,0.08)] last:border-0 text-xs"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full p-0.5 bg-white fg-3d-icon overflow-hidden">
                <img src={f.photo} alt={f.name} className="w-full h-full rounded-full object-cover" />
              </div>
              <span className="text-[#1C2418] font-semibold">{f.name}</span>
            </div>
            <span className="text-[#5C6856] font-mono fg-num text-[11px]">
              {formatShortDate(f.anniversary)}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
};
