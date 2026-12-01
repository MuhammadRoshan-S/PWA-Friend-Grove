import React, { useState } from 'react';
import { CalendarHeart, Lock, Play, Plus } from 'lucide-react';
import type { Friend, TimeCapsule } from '../../types';
import { formatShortDate } from '../../lib/dates';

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
    <section
      aria-label="Voice Time Capsules"
      className="w-full h-full bg-[#131717] flex flex-col overflow-hidden"
    >
      <header className="flex items-center justify-between gap-2 px-4 pt-[max(0.875rem,env(safe-area-inset-top))] pb-3 border-b border-white/10">
        <div>
          <p className="text-[9.5px] font-mono uppercase tracking-[0.18em] text-[#D6B15E]">
            ENCRYPTED FUTURE VAULT
          </p>
          <h2 className="fg-serif text-xl font-semibold text-[#F4F1EA]">
            Time Capsules
          </h2>
        </div>

        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="h-7 px-3 rounded-full bg-gradient-to-r from-[#E5C472] to-[#C69B3D] text-[#141007] font-bold text-[10px] uppercase tracking-[0.08em] flex items-center gap-1 shadow-[0_4px_14px_rgba(214,177,94,0.35)] cursor-pointer"
        >
          <Plus className="w-3 h-3 stroke-[2.6]" aria-hidden="true" />
          <span>{creating ? 'Close' : 'Seal Capsule'}</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 pt-3 pb-44 space-y-3.5 no-scrollbar">
        {creating && (
          <form
            onSubmit={handleCreate}
            className="rounded-3xl bg-[#1A2020] border border-[#D6B15E]/35 p-4 space-y-3 text-xs shadow-[0_12px_32px_rgba(0,0,0,0.6)]"
          >
            <select
              value={friendId}
              onChange={(e) => setFriendId(e.target.value)}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-2xl bg-[#222929] border border-white/15 text-[#F4F1EA] focus:outline-none focus:border-[#D6B15E]"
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
              className="w-full min-h-[42px] px-3.5 py-2 rounded-2xl bg-[#222929] border border-white/15 text-[#F4F1EA] placeholder:text-[#7F8D88] focus:outline-none focus:border-[#D6B15E]"
            />
            <input
              type="date"
              value={unlockDate}
              onChange={(e) => setUnlockDate(e.target.value)}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-2xl bg-[#222929] border border-white/15 text-[#F4F1EA] focus:outline-none focus:border-[#D6B15E]"
            />
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-full bg-gradient-to-r from-[#E5C472] to-[#C69B3D] text-[#141007] font-bold text-xs cursor-pointer"
            >
              Lock &amp; Seal Capsule
            </button>
          </form>
        )}

        <div className="space-y-3">
          {capsules.map((cap) => (
            <div
              key={cap.id}
              className="rounded-3xl bg-[#1A2020]/95 border border-white/10 p-4 space-y-3 shadow-[0_8px_24px_rgba(0,0,0,0.5)]"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="fg-serif text-lg font-semibold text-[#F4F1EA] leading-tight">
                    {cap.friendName} · {cap.title}
                  </div>
                  <div className="text-[11px] text-[#95A39E] mt-0.5">
                    Unlocks {cap.unlockDate} · Key stays in your local vault
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-[#D6B15E]/15 border border-[#D6B15E]/40 text-[#FFE59C] text-[10px] font-semibold flex items-center gap-1 shrink-0">
                  <Lock className="w-3 h-3" aria-hidden="true" />
                  <span>Sealed</span>
                </span>
              </div>

              <div className="space-y-1.5">
                {cap.notes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onToast(`Previewing "${n.label}" (00:${n.durationSec})`)}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-2xl bg-[#222A29] hover:bg-[#2B3533] border border-white/10 flex items-center justify-between text-xs transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2 text-[#F4F1EA] font-medium">
                      <Play className="w-3 h-3 text-[#E5C472] fill-[#E5C472]" aria-hidden="true" />
                      <span>{n.label}</span>
                    </span>
                    <span className="font-mono fg-num text-[#E5C472] font-semibold">
                      00:{String(n.durationSec).padStart(2, '0')}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Friendship Anniversaries */}
        <div className="rounded-3xl bg-[#1A2020]/95 border border-white/10 p-4 space-y-2.5">
          <div className="text-xs font-semibold text-[#E5C472] flex items-center gap-1.5">
            <CalendarHeart className="w-4 h-4" aria-hidden="true" />
            <span>Friendship Anniversaries</span>
          </div>
          {friends.map((f) => (
            <div
              key={f.id}
              className="flex items-center justify-between py-2 border-b border-white/[0.08] last:border-0 text-xs"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full p-[1.5px] bg-gradient-to-b from-[#E5C472] to-[#7B5B1E] overflow-hidden">
                  <img src={f.photo} alt={f.name} className="w-full h-full rounded-full object-cover" />
                </div>
                <span className="text-[#F4F1EA] font-semibold">{f.name}</span>
              </div>
              <span className="text-[#95A39E] font-mono fg-num text-[11px]">
                {formatShortDate(f.anniversary)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
