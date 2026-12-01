import React, { useEffect, useState } from 'react';
import { Calendar, Camera, Check, Copy, Gift, Heart, MessageCircle, Share2, Trash2, X } from 'lucide-react';
import type { Friend } from '../types';
import { createIllustratedAvatar } from '../data/catalog';
import { Button } from './ui/primitives';

interface FriendModalProps {
  friend: Friend | null;
  isOpen: boolean;
  onClose: () => void;
  onSave: (friend: Friend) => void;
  onDelete?: (id: string) => void;
  onBookGift: (friendId: string) => void;
  onOpenChat: (friendId: string) => void;
}

export const FriendModal: React.FC<FriendModalProps> = ({
  friend,
  isOpen,
  onClose,
  onSave,
  onDelete,
  onBookGift,
  onOpenChat,
}) => {
  const [name, setName] = useState('');
  const [birthday, setBirthday] = useState('');
  const [anniversary, setAnniversary] = useState('');
  const [photo, setPhoto] = useState('');
  const [copiedInvite, setCopiedInvite] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setCopiedInvite(false);
    if (friend) {
      setName(friend.name);
      setBirthday(friend.birthday);
      setAnniversary(friend.anniversary);
      setPhoto(friend.photo);
    } else {
      const d = new Date();
      d.setDate(d.getDate() + 3);
      setName('');
      setBirthday(d.toISOString().slice(0, 10));
      setAnniversary(new Date().toISOString().slice(0, 10));
      setPhoto(createIllustratedAvatar('#6E8F52', '#3F592D', '#E0AC69', '#1F2937', '#2D3E24'));
    }
  }, [friend, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setPhoto(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleCopyInvite = async () => {
    const targetName = name.trim() || 'friend';
    const inviteUrl = `${window.location.origin}/?invite=${encodeURIComponent(targetName)}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
    } catch {
      // ignore fallback
    }
    setCopiedInvite(true);
    window.setTimeout(() => setCopiedInvite(false), 2400);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim() || 'Close Friend';
    const next: Friend = friend
      ? { ...friend, name: trimmed, birthday, anniversary, photo }
      : {
          id: `friend_${Date.now()}`,
          name: trimmed,
          birthday,
          anniversary,
          photo,
          joined: false,
          isPrimary: false,
        };
    onSave(next);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="friend-modal-title"
      className="absolute inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end justify-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full bg-[#181D1D] border-t border-[#D6B15E]/30 rounded-t-[28px] px-5 pt-3 pb-6 space-y-4 max-h-[90%] overflow-y-auto shadow-[0_-20px_60px_rgba(0,0,0,0.85)] text-[#F4F1EA]"
      >
        <div className="w-9 h-1 rounded-full bg-white/20 mx-auto" />

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <label className="relative cursor-pointer group shrink-0">
              <div className="w-15 h-15 rounded-full p-0.5 bg-gradient-to-b from-[#E5C678] to-[#9E782F] fg-3d-orb overflow-hidden">
                <img
                  src={photo}
                  alt={name || 'Friend'}
                  className="w-full h-full rounded-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                />
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[#D6B15E] text-[#141007] fg-3d-icon flex items-center justify-center">
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
              <input type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} />
            </label>
            <div className="min-w-0">
              <h3 id="friend-modal-title" className="fg-serif text-xl font-semibold text-[#F4F1EA] truncate">
                {friend ? friend.name : 'Invite to Brass Coin'}
              </h3>
              <p className="text-[11px] text-[#A0ABA6]">
                {friend?.joined ? 'In your circle · Tap photo to change' : 'Upload their photo or send an invite link'}
              </p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X className="w-4 h-4" />
          </Button>
        </div>

        {friend ? (
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="accent" size="md" onClick={() => onBookGift(friend.id)}>
              <Gift className="w-4 h-4" aria-hidden="true" />
              <span>Book surprise</span>
            </Button>
            <Button variant="secondary" size="md" onClick={() => onOpenChat(friend.id)}>
              <MessageCircle className="w-4 h-4 text-[#D6B15E]" aria-hidden="true" />
              <span>Open chat</span>
            </Button>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleCopyInvite}
            className="w-full min-h-[42px] px-4 py-2 rounded-2xl bg-[#D6B15E]/12 hover:bg-[#D6B15E]/20 border border-[#D6B15E]/35 text-[#E8C97A] text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
          >
            {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
            <span>{copiedInvite ? 'Circle Invite Link Copied!' : 'Copy Invite Link for This Coin Slot'}</span>
          </button>
        )}

        <div className="space-y-3">
          <div>
            <label htmlFor="fg-friend-name" className="text-[11px] font-semibold text-[#D6B15E]">
              Friend&apos;s Name
            </label>
            <input
              id="fg-friend-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Maya"
              required
              className="w-full min-h-[44px] mt-1 px-3.5 py-2.5 rounded-2xl bg-[#222828] border border-white/15 text-sm text-[#F4F1EA] placeholder:text-[#707C77] focus:outline-none focus:border-[#D6B15E]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="fg-friend-bday"
                className="text-[11px] font-semibold text-[#D6B15E] flex items-center gap-1"
              >
                <Calendar className="w-3 h-3 text-[#D6B15E]" aria-hidden="true" />
                <span>Birthday (3-day alert)</span>
              </label>
              <input
                id="fg-friend-bday"
                type="date"
                value={birthday}
                onChange={(e) => setBirthday(e.target.value)}
                className="w-full min-h-[44px] mt-1 px-3 py-2 rounded-2xl bg-[#222828] border border-white/15 text-xs text-[#F4F1EA] focus:outline-none focus:border-[#D6B15E]"
              />
            </div>
            <div>
              <label
                htmlFor="fg-friend-anniv"
                className="text-[11px] font-semibold text-[#A0ABA6] flex items-center gap-1"
              >
                <Heart className="w-3 h-3 text-[#52B07A]" aria-hidden="true" />
                <span>Friendversary</span>
              </label>
              <input
                id="fg-friend-anniv"
                type="date"
                value={anniversary}
                onChange={(e) => setAnniversary(e.target.value)}
                className="w-full min-h-[44px] mt-1 px-3 py-2 rounded-2xl bg-[#222828] border border-white/15 text-xs text-[#F4F1EA] focus:outline-none focus:border-[#D6B15E]"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 pt-1">
          {friend && (
            <button
              type="button"
              onClick={handleCopyInvite}
              title="Copy personal invite link"
              className="h-12 px-3.5 rounded-full bg-[#222828] hover:bg-[#2A3232] border border-white/15 text-xs font-semibold text-[#D6B15E] flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedInvite ? 'Copied' : 'Invite'}</span>
            </button>
          )}
          {friend && !friend.isPrimary && onDelete && (
            <Button
              variant="destructive"
              size="icon"
              onClick={() => onDelete(friend.id)}
              aria-label="Remove friend"
              className="w-12 h-12 shrink-0"
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          )}
          <Button type="submit" variant="primary" size="lg" className="flex-1">
            {friend ? 'Save Profile' : 'Add to Circle'}
          </Button>
        </div>
      </form>
    </div>
  );
};
