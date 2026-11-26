import React, { useEffect, useState } from 'react';
import { Calendar, Camera, Gift, Heart, MessageCircle, Trash2, X } from 'lucide-react';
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

  useEffect(() => {
    if (!isOpen) return;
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
      className="absolute inset-0 z-40 bg-[#1C2418]/35 backdrop-blur-xs flex items-end justify-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full bg-[#FAFBF8] border-t border-[rgba(34,48,26,0.14)] rounded-t-[28px] px-5 pt-3 pb-6 space-y-5 max-h-[90%] overflow-y-auto shadow-[0_-18px_48px_rgba(28,36,24,0.18)]"
      >
        <div className="w-9 h-1 rounded-full bg-[#1C2418]/15 mx-auto" />

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <label className="relative cursor-pointer group shrink-0">
              <div className="w-15 h-15 rounded-full p-0.5 bg-white fg-3d-orb overflow-hidden">
                <img
                  src={photo}
                  alt={name || 'Friend'}
                  className="w-full h-full rounded-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                />
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[#4F6D3A] text-white fg-3d-icon flex items-center justify-center">
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
              <input type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} />
            </label>
            <div className="min-w-0">
              <h3 id="friend-modal-title" className="fg-serif text-2xl font-semibold text-[#1C2418] truncate">
                {friend ? friend.name : 'Add friend'}
              </h3>
              <p className="text-[11px] text-[#5C6856]">
                {friend?.joined ? 'Joined circle · Tap photo to change' : 'Tap avatar to upload a photo'}
              </p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X className="w-4 h-4" />
          </Button>
        </div>

        {friend && (
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="accent" size="md" onClick={() => onBookGift(friend.id)}>
              <Gift className="w-4 h-4" aria-hidden="true" />
              <span>Book surprise</span>
            </Button>
            <Button variant="secondary" size="md" onClick={() => onOpenChat(friend.id)}>
              <MessageCircle className="w-4 h-4 text-[#4F6D3A]" aria-hidden="true" />
              <span>Open chat</span>
            </Button>
          </div>
        )}

        <div className="space-y-3.5">
          <div>
            <label htmlFor="fg-friend-name" className="text-[11px] font-semibold text-[#3C4837]">
              Name
            </label>
            <input
              id="fg-friend-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Maya"
              required
              className="w-full min-h-[44px] mt-1.5 px-3.5 py-2.5 rounded-2xl bg-white border border-[rgba(34,48,26,0.16)] text-sm text-[#1C2418] placeholder:text-[#8E9A88] focus:outline-none focus:border-[#4F6D3A]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="fg-friend-bday"
                className="text-[11px] font-semibold text-[#3C4837] flex items-center gap-1"
              >
                <Calendar className="w-3 h-3 text-[#C68B2C]" aria-hidden="true" />
                <span>Birthday</span>
              </label>
              <input
                id="fg-friend-bday"
                type="date"
                value={birthday}
                onChange={(e) => setBirthday(e.target.value)}
                className="w-full min-h-[44px] mt-1.5 px-3 py-2 rounded-2xl bg-white border border-[rgba(34,48,26,0.16)] text-xs text-[#1C2418] focus:outline-none focus:border-[#4F6D3A]"
              />
            </div>
            <div>
              <label
                htmlFor="fg-friend-anniv"
                className="text-[11px] font-semibold text-[#3C4837] flex items-center gap-1"
              >
                <Heart className="w-3 h-3 text-[#4F6D3A]" aria-hidden="true" />
                <span>Friendversary</span>
              </label>
              <input
                id="fg-friend-anniv"
                type="date"
                value={anniversary}
                onChange={(e) => setAnniversary(e.target.value)}
                className="w-full min-h-[44px] mt-1.5 px-3 py-2 rounded-2xl bg-white border border-[rgba(34,48,26,0.16)] text-xs text-[#1C2418] focus:outline-none focus:border-[#4F6D3A]"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 pt-1">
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
            Save profile
          </Button>
        </div>
      </form>
    </div>
  );
};
