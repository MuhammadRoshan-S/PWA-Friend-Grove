import React, { useState } from 'react';
import { Cake, Camera, Candy, CheckCircle2, Flower2, Gift, MapPin } from 'lucide-react';
import type { Friend, GiftOrder } from '../../types';
import { GIFT_CATALOG, GIFT_VENUES } from '../../data/catalog';
import { daysUntilAnnualDate } from '../../lib/dates';
import { Badge, Button } from '../ui/primitives';

interface SurpriseGiftsViewProps {
  friends: Friend[];
  selectedFriendId: string;
  onSelectFriendId: (id: string) => void;
  orders: GiftOrder[];
  onBookOrder: (order: GiftOrder) => void;
}

const GIFT_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  choco: Candy,
  cake: Cake,
  memory: Camera,
  bouquet: Flower2,
  hamper: Gift,
};

export const SurpriseGiftsView: React.FC<SurpriseGiftsViewProps> = ({
  friends,
  selectedFriendId,
  onSelectFriendId,
  orders,
  onBookOrder,
}) => {
  const [venueId, setVenueId] = useState(GIFT_VENUES[0].id);
  const [giftId, setGiftId] = useState(GIFT_CATALOG[0].id);
  const [note, setNote] = useState('');

  const friend = friends.find((f) => f.id === selectedFriendId) || friends[0];
  const venue = GIFT_VENUES.find((v) => v.id === venueId) || GIFT_VENUES[0];
  const gift = GIFT_CATALOG.find((g) => g.id === giftId) || GIFT_CATALOG[0];
  const totalInr = gift.basePriceInr + venue.travelAddonInr;

  const handleBook = () => {
    if (!friend) return;
    onBookOrder({
      id: `ord_${Date.now()}`,
      friendId: friend.id,
      friendName: friend.name,
      giftId: gift.id,
      giftName: gift.name,
      giftIcon: gift.icon,
      venueLabel: venue.label,
      deliveryDate: friend.birthday || new Date().toISOString().slice(0, 10),
      note: note.trim(),
      totalInr,
      status: 'scheduled',
      createdAt: new Date().toISOString(),
    });
    setNote('');
  };

  return (
    <section className="w-full h-full shrink-0 overflow-y-auto px-4 py-1.5 space-y-4 pb-6 no-scrollbar">
      <div className="flex items-end justify-between">
        <div>
          <p className="fg-eyebrow text-[#4F6D3A]">Gift service</p>
          <h2 className="fg-heading text-[#1C2418] mt-1">Surprise gifts</h2>
        </div>
        <Badge tone="olive">Travel included</Badge>
      </div>

      {/* Recipient */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold text-[#5C6856]">Recipient</div>
        <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
          {friends.map((f) => {
            const active = f.id === friend?.id;
            const days = daysUntilAnnualDate(f.birthday);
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
                <img src={f.photo} alt={f.name} className="w-6 h-6 rounded-full object-cover" />
                <span>{f.name}</span>
                <span className={`text-[10px] font-mono fg-num ${active ? 'text-[#DCE8D1]' : 'text-[#B87D20]'}`}>
                  {days}d
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Venue */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold text-[#5C6856] flex items-center gap-1">
          <MapPin className="w-3.5 h-3.5 text-[#4F6D3A]" aria-hidden="true" />
          <span>Delivery venue</span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {GIFT_VENUES.map((v) => {
            const active = v.id === venue.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setVenueId(v.id)}
                className={`min-h-[58px] p-3 rounded-2xl border text-left transition cursor-pointer ${
                  active
                    ? 'bg-[#EEF3E8] border-[#4F6D3A] fg-3d-icon'
                    : 'fg-surface fg-surface-interactive'
                }`}
              >
                <div className="text-xs font-semibold text-[#1C2418]">{v.label}</div>
                <div className="text-[10px] text-[#5C6856] mt-0.5">{v.setupNote}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Pre-fixed gifts */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold text-[#5C6856]">Pre-fixed gifts</div>
        <div className="space-y-2.5">
          {GIFT_CATALOG.map((g) => {
            const active = g.id === gift.id;
            const price = g.basePriceInr + venue.travelAddonInr;
            const Icon = GIFT_ICONS[g.id] || Gift;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setGiftId(g.id)}
                className={`w-full min-h-[66px] rounded-2xl p-3 flex items-center justify-between text-left border transition cursor-pointer ${
                  active
                    ? 'bg-[#EEF3E8] border-[#4F6D3A] fg-3d-icon'
                    : 'fg-surface fg-surface-interactive'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 fg-3d-icon ${
                      active
                        ? 'bg-[#4F6D3A] border-[#4F6D3A] text-white'
                        : 'bg-[#FAFBF8] border-[rgba(34,48,26,0.1)] text-[#4F6D3A]'
                    }`}
                  >
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#1C2418] truncate">{g.name}</div>
                    <div className="text-[11px] text-[#5C6856] truncate mt-0.5">{g.description}</div>
                  </div>
                </div>
                <div className="text-right shrink-0 ml-2.5">
                  <div className="font-mono fg-num text-sm font-semibold text-[#1C2418]">₹{price}</div>
                  <div className="text-[10px] text-[#4F6D3A] font-medium">all-in</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Checkout */}
      <div className="fg-surface rounded-3xl p-4 space-y-3">
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={`Handwritten note for ${friend?.name || 'your friend'}...`}
          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-2xl bg-[#FAFBF8] border border-[rgba(34,48,26,0.15)] text-xs text-[#1C2418] placeholder:text-[#8E9A88] focus:outline-none focus:border-[#4F6D3A]"
        />
        <div className="flex items-center justify-between text-xs">
          <div>
            <div className="text-[#1C2418] font-semibold">{gift.name}</div>
            <div className="text-[10px] text-[#5C6856]">
              {venue.label} · Travel &amp; voice QR card included
            </div>
          </div>
          <div className="font-mono fg-num text-base font-bold text-[#4F6D3A]">₹{totalInr}</div>
        </div>
        <Button variant="primary" size="lg" onClick={handleBook} className="w-full">
          Pay ₹{totalInr} &amp; book surprise
        </Button>
      </div>

      {orders.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-semibold text-[#5C6856]">Scheduled surprises</div>
          {orders.map((ord) => (
            <div
              key={ord.id}
              className="fg-surface rounded-2xl px-3.5 py-2.5 flex items-center justify-between text-xs"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-[#4F6D3A] shrink-0" aria-hidden="true" />
                <div className="truncate">
                  <div className="text-[#1C2418] font-medium truncate">
                    {ord.giftName} &rarr; {ord.friendName}
                  </div>
                  <div className="text-[10px] text-[#5C6856]">{ord.venueLabel} · Travel included</div>
                </div>
              </div>
              <span className="font-mono fg-num text-xs font-semibold text-[#4F6D3A] ml-2">
                ₹{ord.totalInr}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
