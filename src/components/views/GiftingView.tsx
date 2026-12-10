import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Gift,
  Info,
  Landmark,
  Loader2,
  MapPin,
  MessageSquareHeart,
  Package,
  Phone,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Truck,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import {
  extractIndianMobileDigits,
  formatDeliveryDateLabel,
  formatIndianMobileDisplay,
  formatInr,
  formatNationalMobileInput,
  getDefaultGiftDeliveryDate,
  getNextGiftStatus,
  GIFT_DELIVERY_SLOTS,
  GIFT_PRESETS,
  GIFT_STATUS_STEPS,
  INDIAN_PINCODE_REGEX,
  isValidIndianMobile,
  lookupIndianPincodeLocal,
  type GiftPincodeLookupResult,
} from '../../data/gifts';
import { checkGiftPincodeServiceability, fetchGiftCatalog } from '../../lib/apiClient';
import { daysUntilAnnualDate } from '../../lib/dates';
import type {
  DeviceIdentity,
  Friend,
  GiftAddressMode,
  GiftDeliveryAddress,
  GiftOrder,
  GiftOrderStatus,
  GiftPreset,
} from '../../types';
import { BrassMedallionAvatar } from '../BrassMedallionAvatar';

export interface BookGiftSubmission {
  preset: GiftPreset;
  recipientFriendId?: string;
  recipientName: string;
  recipientPhone: string;
  deliveryDate: string;
  deliverySlot: string;
  addressMode: GiftAddressMode;
  deliveryAddress?: GiftDeliveryAddress;
  giftNote?: string;
  paymentMethod: 'upi' | 'card' | 'netbanking';
  paymentId: string;
}

export interface GiftingViewProps {
  identity: DeviceIdentity;
  friends: Friend[];
  initialFriendId?: string | null;
  orders: GiftOrder[];
  onBookGift: (payload: BookGiftSubmission) => Promise<GiftOrder>;
  onAdvanceOrderStatus: (order: GiftOrder, nextStatus: GiftOrderStatus) => Promise<void>;
  onBack: () => void;
  onModalStateChange?: (open: boolean) => void;
  onToast?: (msg: string) => void;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const GiftingView: React.FC<GiftingViewProps> = ({
  identity,
  friends,
  initialFriendId,
  orders,
  onBookGift,
  onAdvanceOrderStatus,
  onBack,
  onModalStateChange,
  onToast,
}) => {
  const [presets, setPresets] = useState<GiftPreset[]>(() => [...GIFT_PRESETS]);
  const [activeTab, setActiveTab] = useState<'compose' | 'orders'>('compose');

  // Sort friends by closest upcoming birthday so imminent celebrations sit first
  const sortedFriends = useMemo(() => {
    return [...friends].sort(
      (a, b) => daysUntilAnnualDate(a.birthday) - daysUntilAnnualDate(b.birthday)
    );
  }, [friends]);

  // Selected recipient friend id, or 'custom' when typing someone outside circle
  const [selectedFriendId, setSelectedFriendId] = useState<string>(() => {
    if (initialFriendId && friends.some((f) => f.id === initialFriendId)) {
      return initialFriendId;
    }
    return sortedFriends[0]?.id ?? 'custom';
  });

  const selectedFriend = useMemo(
    () => sortedFriends.find((f) => f.id === selectedFriendId) ?? null,
    [sortedFriends, selectedFriendId]
  );

  // Selected preset gift (default: popular Roses & Ferrero Combo)
  const [selectedPresetId, setSelectedPresetId] = useState<string>('roses-ferrero');
  const [detailsExpanded, setDetailsExpanded] = useState(false);

  const selectedPreset = useMemo(
    () => presets.find((p) => p.id === selectedPresetId) ?? presets[1] ?? presets[0],
    [presets, selectedPresetId]
  );

  // Form fields
  const initialDateSpec = useMemo(
    () => getDefaultGiftDeliveryDate(selectedFriend?.birthday),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const [recipientName, setRecipientName] = useState<string>(selectedFriend?.name ?? '');
  const [recipientPhone, setRecipientPhone] = useState<string>('');
  const [deliveryDate, setDeliveryDate] = useState<string>(initialDateSpec.isoDate);
  const [isDateBirthdayMatch, setIsDateBirthdayMatch] = useState<boolean>(
    initialDateSpec.isBirthday
  );
  const [deliverySlot, setDeliverySlot] = useState<string>(GIFT_DELIVERY_SLOTS[1]);

  // Address details menu toggle (user explicitly requested option to add recipient address + PIN code)
  const [addressMode, setAddressMode] = useState<GiftAddressMode>('partner_call');
  const [addrLine1, setAddrLine1] = useState<string>('');
  const [addrLandmark, setAddrLandmark] = useState<string>('');
  const [addrPincode, setAddrPincode] = useState<string>('');
  const [addrCity, setAddrCity] = useState<string>('');
  const [addrState, setAddrState] = useState<string>('');
  const [pinLookup, setPinLookup] = useState<GiftPincodeLookupResult | null>(null);
  const [checkingPin, setCheckingPin] = useState(false);
  const lastAutoFilledPinRef = useRef<string>('');
  const lastAutoFilledCityRef = useRef<string>('');
  const lastAutoFilledStateRef = useRef<string>('');
  const lastAppliedInitialFriendIdRef = useRef<string | null>(initialFriendId ?? null);

  // Optional gift card message
  const [showGiftNote, setShowGiftNote] = useState(false);
  const [giftNote, setGiftNote] = useState('');

  // Form validation feedback
  const [formError, setFormError] = useState<string | null>(null);

  // Checkout modal & confirmation receipt
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'upi' | 'card' | 'netbanking'>('upi');
  const [upiHandle, setUpiHandle] = useState<string>('friendgrove@okaxis');
  const [processingPayment, setProcessingPayment] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<GiftOrder | null>(null);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);

  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const selectedPillRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    selectedPillRef.current?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [selectedFriendId]);

  // Sync live catalog from backend if reachable (keeps offline fallback instant)
  useEffect(() => {
    let active = true;
    void fetchGiftCatalog()
      .then((res) => {
        if (active && Array.isArray(res.presets) && res.presets.length > 0) {
          setPresets(res.presets);
        }
      })
      .catch(() => {
        // Offline / local mode uses bundled GIFT_PRESETS
      });
    return () => {
      active = false;
    };
  }, []);

  // Apply external initialFriendId ONLY when initialFriendId changes (never reset user's form or tab on background sync!)
  useEffect(() => {
    if (!initialFriendId || initialFriendId === lastAppliedInitialFriendIdRef.current) return;
    const target = friends.find((f) => f.id === initialFriendId);
    if (!target) return;
    lastAppliedInitialFriendIdRef.current = initialFriendId;
    setSelectedFriendId(target.id);
    setRecipientName(target.name);
    const dateSpec = getDefaultGiftDeliveryDate(target.birthday);
    setDeliveryDate(dateSpec.isoDate);
    setIsDateBirthdayMatch(dateSpec.isBirthday);
    setActiveTab('compose');
  }, [initialFriendId, friends]);

  // Hide bottom Lantern Hub Dock while Checkout or Receipt modal is open
  useEffect(() => {
    onModalStateChange?.(checkoutOpen || Boolean(confirmedOrder));
    return () => {
      onModalStateChange?.(false);
    };
  }, [checkoutOpen, confirmedOrder, onModalStateChange]);

  // Live 6-digit Indian PIN code serviceability lookup & City/State auto-fill
  useEffect(() => {
    if (addressMode !== 'provided') return;
    const cleanPin = addrPincode.replace(/\D/g, '');
    if (cleanPin.length < 6) {
      setPinLookup(null);
      setCheckingPin(false);
      return;
    }

    let cancelled = false;
    setCheckingPin(true);

    const applyResult = (res: GiftPincodeLookupResult) => {
      if (cancelled) return;
      setPinLookup(res);
      setCheckingPin(false);
      if (res.serviceable && res.city && res.state && lastAutoFilledPinRef.current !== cleanPin) {
        const prevAutoCity = lastAutoFilledCityRef.current;
        const prevAutoState = lastAutoFilledStateRef.current;
        lastAutoFilledPinRef.current = cleanPin;
        lastAutoFilledCityRef.current = res.city;
        lastAutoFilledStateRef.current = res.state;
        setAddrCity((prev) =>
          prev.trim() === '' || prev === prevAutoCity ? res.city! : prev
        );
        setAddrState((prev) =>
          prev.trim() === '' || prev === prevAutoState ? res.state! : prev
        );
      }
    };

    void checkGiftPincodeServiceability(cleanPin)
      .then((serverRes) => applyResult(serverRes))
      .catch(() => applyResult(lookupIndianPincodeLocal(cleanPin)));

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addrPincode, addressMode]);

  const handleSelectFriendPill = (friend: Friend | 'custom') => {
    setFormError(null);
    if (friend === 'custom') {
      setSelectedFriendId('custom');
      setRecipientName('');
      const dateSpec = getDefaultGiftDeliveryDate();
      setDeliveryDate(dateSpec.isoDate);
      setIsDateBirthdayMatch(false);
      return;
    }
    setSelectedFriendId(friend.id);
    setRecipientName(friend.name);
    const dateSpec = getDefaultGiftDeliveryDate(friend.birthday);
    setDeliveryDate(dateSpec.isoDate);
    setIsDateBirthdayMatch(dateSpec.isBirthday);
  };

  const handlePhoneChange = (rawValue: string) => {
    setFormError(null);
    setRecipientPhone(extractIndianMobileDigits(rawValue));
  };

  const handleDateChange = (iso: string) => {
    setFormError(null);
    setDeliveryDate(iso);
    if (selectedFriend?.birthday && /^\d{4}-\d{2}-\d{2}$/.test(selectedFriend.birthday)) {
      setIsDateBirthdayMatch(iso.slice(5) === selectedFriend.birthday.slice(5));
    } else {
      setIsDateBirthdayMatch(false);
    }
  };

  const handlePincodeChange = (raw: string) => {
    setFormError(null);
    const clean = raw.replace(/\D/g, '').slice(0, 6);
    setAddrPincode(clean);
  };

  const phoneIsValid = isValidIndianMobile(recipientPhone);
  const firstNameLabel = (recipientName.trim().split(/\s+/)[0] || '').toUpperCase();

  const validateAndOpenCheckout = () => {
    const cleanName = recipientName.trim();
    if (cleanName.length < 2) {
      setFormError('Please enter the recipient’s name.');
      return;
    }
    if (!isValidIndianMobile(recipientPhone)) {
      setFormError('Please enter a valid 10-digit Indian mobile number (+91).');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) || deliveryDate < minDateIso) {
      setFormError('Please pick today or a future delivery date.');
      return;
    }
    if (addressMode === 'provided') {
      if (!INDIAN_PINCODE_REGEX.test(addrPincode.trim()) || (pinLookup && !pinLookup.serviceable)) {
        setFormError('Please enter a valid serviceable 6-digit Indian PIN code.');
        return;
      }
      if (addrLine1.trim().length < 4) {
        setFormError('Please enter the recipient’s house, flat, or street address.');
        return;
      }
      if (addrCity.trim().length < 2 || addrState.trim().length < 2) {
        setFormError('Please enter both City and State for delivery.');
        return;
      }
    }
    setFormError(null);
    setCheckoutOpen(true);
  };

  const handleConfirmPayment = async () => {
    if (processingPayment) return;
    setProcessingPayment(true);
    try {
      // Short realistic payment verification beat for demo checkout
      await new Promise((resolve) => window.setTimeout(resolve, 650));
      const demoPaymentId = `pay_demo_${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
      const booked = await onBookGift({
        preset: selectedPreset,
        recipientFriendId: selectedFriend?.id,
        recipientName: recipientName.trim(),
        recipientPhone: formatIndianMobileDisplay(recipientPhone),
        deliveryDate,
        deliverySlot,
        addressMode,
        deliveryAddress:
          addressMode === 'provided'
            ? {
                line1: addrLine1.trim(),
                landmark: addrLandmark.trim() || undefined,
                city: addrCity.trim(),
                state: addrState.trim(),
                pincode: addrPincode.trim(),
              }
            : undefined,
        giftNote: giftNote.trim() || undefined,
        paymentMethod,
        paymentId: demoPaymentId,
      });
      setCheckoutOpen(false);
      setConfirmedOrder(booked);
      onToast?.(`Gift booked for ${booked.recipientName}!`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to book gift right now.');
      setCheckoutOpen(false);
    } finally {
      setProcessingPayment(false);
    }
  };

  const handleAdvanceStatus = async (order: GiftOrder, nextStatus: GiftOrderStatus) => {
    setUpdatingOrderId(order.id);
    try {
      await onAdvanceOrderStatus(order, nextStatus);
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const minDateIso = useMemo(() => getTodayIso(), []);

  return (
    <section
      aria-label="All-India Gifting"
      className="relative w-full h-full flex flex-col overflow-hidden bg-[#0E1212] text-[#F4F1EA]"
      style={{
        backgroundImage:
          'radial-gradient(circle at 50% 0%, rgba(214, 177, 94, 0.16) 0%, rgba(214, 177, 94, 0.04) 32%, transparent 60%), radial-gradient(circle at 88% 86%, rgba(56, 146, 98, 0.1) 0%, transparent 48%), linear-gradient(180deg, #131817 0%, #0F1313 55%, #0B0F0F 100%)',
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

      {/* Top Header matching Approved Mockup */}
      <header className="relative z-20 px-4 pt-[max(1.1rem,calc(env(safe-area-inset-top,0px)+0.85rem))] pb-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="h-9 px-3 rounded-full bg-[#191F1E]/90 hover:bg-[#222928] active:scale-95 border border-white/12 text-[#E9DFC6] text-xs font-semibold flex items-center gap-1.5 shadow-[0_6px_18px_rgba(0,0,0,0.45)] transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#DFBA64]" aria-hidden="true" />
            <span>Circle</span>
          </button>

          <div className="text-center min-w-0">
            <p className="text-[9.5px] font-semibold uppercase tracking-[0.2em] text-[#D8B45E] leading-tight">
              ALL-INDIA GIFTING
            </p>
            <h1 className="text-[21px] font-bold tracking-[-0.02em] text-[#F7F4ED] leading-tight">
              {activeTab === 'compose' ? 'Send a Gift' : 'Booked Gifts'}
            </h1>
          </div>

          <span className="h-8 px-2.5 rounded-full bg-[#11261E] border border-[#45A772]/45 text-[#83DFAA] text-[9.5px] font-bold uppercase tracking-[0.1em] flex items-center gap-1.5 shadow-[0_0_16px_rgba(69,167,114,0.16)] shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-[#66DB98] shadow-[0_0_8px_#66DB98]" />
            <span>ALL-INDIA</span>
          </span>
        </div>
      </header>

      {/* Scrollable Main Area (bottom padding clears 3D Heritage Lantern Hub cleanly) */}
      <div className="relative z-10 flex-1 overflow-y-auto no-scrollbar px-4 pt-1 pb-48 space-y-3.5">
        {activeTab === 'compose' ? (
          <>
            {/* Friend Selector Strip with Brass Medallions & Birthday Countdowns */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5 -mx-0.5 px-0.5">
              {sortedFriends.map((f) => {
                const isSelected = selectedFriendId === f.id;
                const days = daysUntilAnnualDate(f.birthday);
                const badgeText =
                  days === 0 ? 'Today' : days < 365 ? `${days}d` : '';
                const firstName = f.name.trim().split(/\s+/)[0] || f.name;
                return (
                  <button
                    key={f.id}
                    ref={isSelected ? selectedPillRef : undefined}
                    type="button"
                    onClick={() => handleSelectFriendPill(f)}
                    className={`shrink-0 flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-full border transition-all cursor-pointer active:scale-[0.97] ${
                      isSelected
                        ? 'bg-[#1D2322] border-[#DFBA64] text-[#F7F4ED] shadow-[0_0_20px_rgba(214,177,94,0.22)]'
                        : 'bg-[#171C1C]/90 border-white/10 text-[#C8D0CC] hover:border-[#D6B15E]/35'
                    }`}
                  >
                    <BrassMedallionAvatar
                      src={f.photo}
                      alt={f.name}
                      size="xs"
                      status={f.joined ? 'online' : 'offline'}
                    />
                    <span className="text-[12.5px] font-semibold leading-none">{firstName}</span>
                    {badgeText && (
                      <span
                        className={`text-[11px] font-medium leading-none ${
                          isSelected ? 'text-[#E3C06E]' : 'text-[#899590]'
                        }`}
                      >
                        {badgeText}
                      </span>
                    )}
                  </button>
                );
              })}

              {/* Always allow sending a gift to anyone in India, even with 0 circle friends */}
              <button
                type="button"
                onClick={() => handleSelectFriendPill('custom')}
                className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-full border transition-all cursor-pointer active:scale-[0.97] ${
                  selectedFriendId === 'custom'
                    ? 'bg-[#1D2322] border-[#DFBA64] text-[#FFE49B] shadow-[0_0_20px_rgba(214,177,94,0.22)]'
                    : 'bg-[#171C1C]/85 border-white/10 text-[#9CA8A3] hover:border-[#D6B15E]/35'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5 text-[#DFBA64]" aria-hidden="true" />
                <span className="text-[12px] font-semibold">
                  {sortedFriends.length === 0 ? 'Recipient' : 'Other'}
                </span>
              </button>
            </div>

            {/* Section Label + Quick Switch to Orders History */}
            <div className="flex items-center justify-between pt-0.5">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[#C8A658]">
                CHOOSE A PRESET GIFT
              </p>

              <button
                type="button"
                onClick={() => setActiveTab('orders')}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#181E1E] border border-[#D6B15E]/30 hover:border-[#DFBA64]/65 text-[10.5px] font-semibold text-[#E8D5A3] transition cursor-pointer active:scale-95"
              >
                <Package className="w-3 h-3 text-[#DFBA64]" aria-hidden="true" />
                <span>Orders</span>
                {orders.length > 0 && (
                  <span className="min-w-[16px] h-4 px-1 rounded-full bg-[#DFBA64] text-[#141007] text-[9.5px] font-bold flex items-center justify-center">
                    {orders.length}
                  </span>
                )}
              </button>
            </div>

            {/* 3 Curated Preset Gift Cards */}
            <div className="grid grid-cols-3 gap-2.5 pt-1.5">
              {presets.map((preset) => {
                const active = preset.id === selectedPreset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setSelectedPresetId(preset.id);
                      setFormError(null);
                    }}
                    className={`relative flex flex-col text-left rounded-[18px] p-2 border transition-all duration-200 cursor-pointer active:scale-[0.98] ${
                      active
                        ? 'bg-[#1D2423] border-[#E4C16B] shadow-[0_0_24px_rgba(214,177,94,0.24),0_10px_24px_rgba(0,0,0,0.55)] scale-[1.015]'
                        : 'bg-[#151A1A]/95 border-white/10 hover:border-[#D6B15E]/35'
                    }`}
                  >
                    {preset.popular && (
                      <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 z-10 px-2.5 py-0.5 rounded-full bg-gradient-to-b from-[#F1D284] to-[#C89B3B] text-[#141007] text-[8.5px] font-extrabold uppercase tracking-[0.12em] shadow-[0_4px_12px_rgba(214,177,94,0.45)] whitespace-nowrap">
                        POPULAR
                      </span>
                    )}

                    <div className="relative w-full aspect-square rounded-[12px] overflow-hidden bg-[#0A1110] mb-2 border border-white/5">
                      <img
                        src={preset.imageUrl}
                        alt={preset.title}
                        className="w-full h-full object-cover"
                        loading="eager"
                      />
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute bottom-1.5 right-1.5 w-5 h-5 rounded-full bg-[#DFBA64] text-[#141007] flex items-center justify-center shadow-md"
                        >
                          <Check className="w-3 h-3 stroke-[3]" />
                        </span>
                      )}
                    </div>

                    <p className="text-[11.5px] font-bold leading-snug text-[#F4F1EA] line-clamp-2 min-h-[2.1rem]">
                      {preset.shortTitle}
                    </p>
                    <p
                      className={`mt-1 text-[12.5px] font-extrabold tracking-tight ${
                        active ? 'text-[#EAC773]' : 'text-[#CFAF65]'
                      }`}
                    >
                      {formatInr(preset.priceInr)}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Expandable "What's Inside" Compact Pill for Selected Gift */}
            <div className="rounded-[15px] bg-[#151B1A]/90 border border-[#D6B15E]/20 overflow-hidden">
              <button
                type="button"
                onClick={() => setDetailsExpanded((v) => !v)}
                className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-white/[0.02] transition"
                aria-expanded={detailsExpanded}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Sparkles className="w-3.5 h-3.5 text-[#DFBA64] shrink-0" aria-hidden="true" />
                  <span className="text-[11px] font-semibold text-[#E8D9B0] truncate">
                    Inside {selectedPreset.title}
                  </span>
                </div>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[#9AA6A1] shrink-0 transition-transform ${
                    detailsExpanded ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
              {detailsExpanded && (
                <div className="px-3 pb-2.5 pt-0.5 space-y-1.5 border-t border-white/[0.06]">
                  <p className="text-[11px] text-[#9EABA6] leading-snug">
                    {selectedPreset.tagline}
                  </p>
                  <ul className="space-y-1">
                    {selectedPreset.contents.map((item) => (
                      <li
                        key={item}
                        className="flex items-center gap-1.5 text-[11px] text-[#D8DFDC]"
                      >
                        <Check className="w-3 h-3 text-[#65D493] shrink-0" aria-hidden="true" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-[10px] text-[#C8A658] pt-0.5">
                    SKU: {selectedPreset.sku} · {selectedPreset.deliveryWindow}
                  </p>
                </div>
              )}
            </div>

            {/* Main Smoked-Glass Booking & Details Card */}
            <div className="rounded-[22px] bg-[#151B1B]/95 border border-[#D6B15E]/28 p-3.5 space-y-2.5 shadow-[0_14px_36px_rgba(0,0,0,0.58)]">
              {/* Recipient Name */}
              <label className="block rounded-[14px] bg-[#1C2222]/90 border border-white/10 focus-within:border-[#DFBA64]/75 px-3 py-2 transition">
                <span className="flex items-center gap-2.5">
                  <User className="w-4 h-4 text-[#DFBA64] shrink-0" aria-hidden="true" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[10px] font-medium text-[#8F9C97] leading-none mb-0.5">
                      Recipient Name
                    </span>
                    <input
                      id="gift-recipient-name"
                      type="text"
                      value={recipientName}
                      onChange={(e) => {
                        setFormError(null);
                        setRecipientName(e.target.value);
                      }}
                      placeholder="e.g. Maya Sharma"
                      maxLength={80}
                      className="w-full bg-transparent text-[15px] font-medium text-[#F5F2EB] placeholder:text-[#66726D] focus:outline-none"
                    />
                  </span>
                </span>
              </label>

              {/* Phone Number */}
              <label className="block rounded-[14px] bg-[#1C2222]/90 border border-white/10 focus-within:border-[#DFBA64]/75 px-3 py-2 transition">
                <span className="flex items-center gap-2.5">
                  <Phone className="w-4 h-4 text-[#DFBA64] shrink-0" aria-hidden="true" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[10px] font-medium text-[#8F9C97] leading-none mb-0.5">
                      Phone Number
                    </span>
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="text-[14.5px] font-semibold text-[#DFBA64] border-r border-white/12 pr-2 select-none shrink-0"
                      >
                        +91
                      </span>
                      <input
                        id="gift-recipient-phone"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel-national"
                        value={formatNationalMobileInput(recipientPhone)}
                        onChange={(e) => handlePhoneChange(e.target.value)}
                        placeholder="98765 43210"
                        maxLength={15}
                        className="w-full bg-transparent text-[15px] font-medium text-[#F5F2EB] placeholder:text-[#66726D] focus:outline-none"
                      />
                    </span>
                  </span>
                  {phoneIsValid && (
                    <CheckCircle2
                      className="w-4 h-4 text-[#65D493] shrink-0"
                      aria-label="Valid Indian mobile number"
                    />
                  )}
                </span>
              </label>

              {/* Delivery Date (transparent full-overlay native input works reliably on iOS Safari, Android & Desktop) */}
              <div className="relative rounded-[14px] bg-[#1C2222]/90 border border-white/10 focus-within:border-[#DFBA64]/75 px-3 py-2 transition">
                <div className="flex items-center gap-2.5 pointer-events-none">
                  <Calendar className="w-4 h-4 text-[#DFBA64] shrink-0" aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <span className="block text-[10px] font-medium text-[#8F9C97] leading-none mb-0.5">
                      Delivery Date
                    </span>
                    <div className="w-full text-left text-[15px] font-medium text-[#F5F2EB] truncate">
                      {formatDeliveryDateLabel(deliveryDate)}
                      {isDateBirthdayMatch ? (
                        <span className="text-[#E3C06E] font-semibold"> · Birthday</span>
                      ) : null}
                    </div>
                  </div>
                  <span
                    aria-hidden="true"
                    className="w-8 h-7 rounded-[9px] bg-gradient-to-b from-[#ECCB7A] to-[#C89B3B] text-[#141007] flex items-center justify-center shadow-[0_4px_12px_rgba(214,177,94,0.3)] shrink-0"
                  >
                    <Calendar className="w-3.5 h-3.5 stroke-[2.4]" aria-hidden="true" />
                  </span>
                </div>
                <input
                  id="gift-delivery-date"
                  ref={dateInputRef}
                  type="date"
                  min={minDateIso}
                  value={deliveryDate}
                  onChange={(e) => handleDateChange(e.target.value)}
                  onClick={(e) => {
                    try {
                      if ('showPicker' in e.currentTarget && typeof e.currentTarget.showPicker === 'function') {
                        e.currentTarget.showPicker();
                      }
                    } catch {
                      // Native click/focus opens picker cleanly on iOS Safari & Firefox
                    }
                  }}
                  aria-label="Choose delivery date"
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                />
              </div>

              {/* Recipient Delivery Address & PIN Code Menu (Explicit User Option) */}
              <div className="rounded-[15px] bg-[#181E1E]/95 border border-[#D6B15E]/22 p-2.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <MapPin className="w-4 h-4 text-[#DFBA64] shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-[11.5px] font-semibold text-[#F1ECE0] leading-tight">
                        Delivery Address Details
                      </p>
                      <p className="text-[10px] text-[#8E9B96] leading-tight truncate">
                        {addressMode === 'provided'
                          ? 'Full address & 6-digit PIN code'
                          : 'Or let partner call recipient'}
                      </p>
                    </div>
                  </div>

                  {/* Clean Mode Switcher: Partner Calls vs Add Address */}
                  <div
                    role="group"
                    aria-label="Recipient address mode"
                    className="inline-flex p-0.5 rounded-full bg-[#101515] border border-white/10 shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setAddressMode('partner_call');
                        setFormError(null);
                      }}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-semibold transition cursor-pointer ${
                        addressMode === 'partner_call'
                          ? 'bg-[#20382E] text-[#8DE2B0] border border-[#45A772]/45'
                          : 'text-[#8F9C97] hover:text-[#D5DDD9]'
                      }`}
                    >
                      Call First
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddressMode('provided');
                        setFormError(null);
                      }}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-semibold transition cursor-pointer ${
                        addressMode === 'provided'
                          ? 'bg-gradient-to-b from-[#ECCB7A] to-[#C89B3B] text-[#141007]'
                          : 'text-[#8F9C97] hover:text-[#D5DDD9]'
                      }`}
                    >
                      + Address
                    </button>
                  </div>
                </div>

                {/* Expandable Full Address + PIN Code Fields */}
                {addressMode === 'provided' && (
                  <div className="space-y-2 pt-1 border-t border-white/[0.07]">
                    {/* 6-Digit PIN Code with Instant Serviceability Check */}
                    <div>
                      <div className="flex items-center gap-2 rounded-[12px] bg-[#131818] border border-white/10 focus-within:border-[#DFBA64]/75 px-2.5 py-2 transition">
                        <div className="flex-1 min-w-0">
                          <span className="block text-[9.5px] font-medium text-[#8F9C97] leading-none mb-0.5">
                            PIN Code (6-digit India)
                          </span>
                          <input
                            id="gift-addr-pincode"
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={addrPincode}
                            onChange={(e) => handlePincodeChange(e.target.value)}
                            placeholder="e.g. 682001 or 560001"
                            className="w-full bg-transparent text-[14.5px] font-semibold tracking-[0.08em] text-[#F5F2EB] placeholder:text-[#5F6C67] placeholder:tracking-normal focus:outline-none"
                          />
                        </div>
                        {checkingPin ? (
                          <Loader2 className="w-4 h-4 text-[#DFBA64] animate-spin shrink-0" />
                        ) : pinLookup?.serviceable ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#132C22] border border-[#45A772]/45 text-[#83DFAA] text-[9.5px] font-bold shrink-0">
                            ✓ Deliverable
                          </span>
                        ) : addrPincode.length === 6 ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#332116] border border-[#E69A52]/45 text-[#F6BD82] text-[9.5px] font-bold shrink-0">
                            Invalid PIN
                          </span>
                        ) : null}
                      </div>

                      {pinLookup && (
                        <p
                          className={`mt-1 px-1 text-[10.5px] flex items-center gap-1 ${
                            pinLookup.serviceable ? 'text-[#7CDAA3]' : 'text-[#F3B97D]'
                          }`}
                        >
                          {pinLookup.serviceable ? (
                            <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                          ) : (
                            <Info className="w-3 h-3 shrink-0" aria-hidden="true" />
                          )}
                          <span>{pinLookup.message}</span>
                        </p>
                      )}
                    </div>

                    {/* House / Flat / Building / Street */}
                    <label className="block rounded-[12px] bg-[#131818] border border-white/10 focus-within:border-[#DFBA64]/75 px-2.5 py-2 transition">
                      <span className="block text-[9.5px] font-medium text-[#8F9C97] leading-none mb-0.5">
                        House / Flat No., Building & Street
                      </span>
                      <input
                        id="gift-addr-line1"
                        type="text"
                        value={addrLine1}
                        onChange={(e) => {
                          setFormError(null);
                          setAddrLine1(e.target.value);
                        }}
                        placeholder="Flat 4B, Green Park Residency, MG Road"
                        maxLength={220}
                        className="w-full bg-transparent text-[14px] text-[#F5F2EB] placeholder:text-[#5F6C67] focus:outline-none"
                      />
                    </label>

                    {/* Landmark (Optional) */}
                    <label className="block rounded-[12px] bg-[#131818] border border-white/10 focus-within:border-[#DFBA64]/75 px-2.5 py-2 transition">
                      <span className="block text-[9.5px] font-medium text-[#8F9C97] leading-none mb-0.5">
                        Landmark (Optional)
                      </span>
                      <input
                        type="text"
                        value={addrLandmark}
                        onChange={(e) => setAddrLandmark(e.target.value)}
                        placeholder="Near Metro Pillar 42 / Opposite Park"
                        maxLength={120}
                        className="w-full bg-transparent text-[14px] text-[#F5F2EB] placeholder:text-[#5F6C67] focus:outline-none"
                      />
                    </label>

                    {/* City & State 2-Col */}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block rounded-[12px] bg-[#131818] border border-white/10 focus-within:border-[#DFBA64]/75 px-2.5 py-2 transition">
                        <span className="block text-[9.5px] font-medium text-[#8F9C97] leading-none mb-0.5">
                          City
                        </span>
                        <input
                          id="gift-addr-city"
                          type="text"
                          value={addrCity}
                          onChange={(e) => {
                            setFormError(null);
                            setAddrCity(e.target.value);
                          }}
                          placeholder="Kochi"
                          maxLength={80}
                          className="w-full bg-transparent text-[14px] text-[#F5F2EB] placeholder:text-[#5F6C67] focus:outline-none"
                        />
                      </label>

                      <label className="block rounded-[12px] bg-[#131818] border border-white/10 focus-within:border-[#DFBA64]/75 px-2.5 py-2 transition">
                        <span className="block text-[9.5px] font-medium text-[#8F9C97] leading-none mb-0.5">
                          State
                        </span>
                        <input
                          id="gift-addr-state"
                          type="text"
                          value={addrState}
                          onChange={(e) => {
                            setFormError(null);
                            setAddrState(e.target.value);
                          }}
                          placeholder="Kerala"
                          maxLength={80}
                          className="w-full bg-transparent text-[14px] text-[#F5F2EB] placeholder:text-[#5F6C67] focus:outline-none"
                        />
                      </label>
                    </div>

                    {/* Preferred Delivery Slot Chips */}
                    <div className="space-y-1">
                      <span className="block text-[9.5px] font-medium text-[#8F9C97] px-0.5">
                        Preferred Delivery Slot
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {GIFT_DELIVERY_SLOTS.map((slot) => {
                          const active = deliverySlot === slot;
                          return (
                            <button
                              key={slot}
                              type="button"
                              onClick={() => setDeliverySlot(slot)}
                              className={`py-1.5 px-1 rounded-[10px] border text-[10px] font-semibold transition cursor-pointer ${
                                active
                                  ? 'bg-[#1D2D26] border-[#DFBA64]/75 text-[#FFE49B]'
                                  : 'bg-[#131818] border-white/10 text-[#9AA6A1] hover:border-white/25'
                              }`}
                            >
                              {slot.replace(':00', '').replace(':00', '')}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Optional Personal Card Note Toggle */}
              {!showGiftNote ? (
                <button
                  type="button"
                  onClick={() => setShowGiftNote(true)}
                  className="w-full flex items-center justify-center gap-1.5 py-1 text-[11px] font-medium text-[#B8A87A] hover:text-[#EAD08B] transition cursor-pointer"
                >
                  <MessageSquareHeart className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>+ Add a personal greeting card message (optional)</span>
                </button>
              ) : (
                <div className="rounded-[12px] bg-[#1C2222]/90 border border-white/10 focus-within:border-[#DFBA64]/75 px-3 py-2 transition">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-medium text-[#8F9C97]">
                      Printed Greeting Card Note
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setGiftNote('');
                        setShowGiftNote(false);
                      }}
                      className="text-[10px] text-[#8F9C97] hover:text-[#F4F1EA] cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    maxLength={220}
                    value={giftNote}
                    onChange={(e) => setGiftNote(e.target.value)}
                    placeholder={`Wishing you an unforgettable day! — ${identity.displayName || 'Your Friend'}`}
                    className="w-full bg-transparent text-[13.5px] text-[#F5F2EB] placeholder:text-[#5F6C67] focus:outline-none resize-none"
                  />
                </div>
              )}

              {/* Signature Emerald Coordination Strip */}
              <div className="rounded-[12px] bg-[#11241C] border border-[#3B8B60]/45 px-3 py-2 flex items-center gap-2 text-[11px] text-[#9EDAB6] leading-snug">
                <Info className="w-3.5 h-3.5 text-[#66D897] shrink-0" aria-hidden="true" />
                <span>
                  {addressMode === 'provided' && pinLookup?.serviceable
                    ? `Delivering to PIN ${pinLookup.pincode} (${addrCity || pinLookup.city}) · Partner confirms slot before arrival`
                    : addressMode === 'provided'
                    ? 'Partner will deliver to the entered address & call recipient before handover'
                    : 'Delivery partner calls recipient to confirm time & address'}
                </span>
              </div>

              {/* Validation Error Strip */}
              {formError && (
                <div
                  role="alert"
                  className="rounded-[12px] bg-[#2D1A14] border border-[#E68A64]/50 px-3 py-2 text-[11.5px] text-[#FFCAB3] font-medium"
                >
                  {formError}
                </div>
              )}

              {/* Signature Brushed-Gold Full-Width Booking CTA */}
              <button
                type="button"
                onClick={validateAndOpenCheckout}
                className="w-full py-3.5 px-4 rounded-full bg-gradient-to-b from-[#F0D181] via-[#DFB75A] to-[#C69736] hover:brightness-105 active:scale-[0.985] text-[#151107] text-[13.5px] font-extrabold tracking-[0.04em] shadow-[0_10px_28px_rgba(214,177,94,0.34),inset_0_1px_0_rgba(255,248,220,0.65)] transition cursor-pointer"
              >
                {firstNameLabel
                  ? `BOOK GIFT FOR ${firstNameLabel} · ${formatInr(selectedPreset.priceInr)}`
                  : `BOOK GIFT · ${formatInr(selectedPreset.priceInr)}`}
              </button>

              <p className="text-center text-[10.5px] text-[#8E9B96] pt-0.5">
                Secured via Razorpay · UPI & Cards
              </p>
            </div>
          </>
        ) : (
          /* MY BOOKED GIFTS / LIVE TRACKING TAB */
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[#C8A658]">
                YOUR GIFT ORDERS ({orders.length})
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('compose')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gradient-to-b from-[#ECCB7A] to-[#C89B3B] text-[#141007] text-[11px] font-bold cursor-pointer active:scale-95 transition"
              >
                <Gift className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Send Another</span>
              </button>
            </div>

            {orders.length === 0 ? (
              <div className="rounded-[22px] bg-[#151B1B]/90 border border-[#D6B15E]/22 px-5 py-9 text-center space-y-3">
                <div className="w-12 h-12 mx-auto rounded-full bg-[#1C2423] border border-[#D6B15E]/35 flex items-center justify-center">
                  <Gift className="w-5 h-5 text-[#DFBA64]" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <p className="text-[15px] font-bold text-[#F4F1EA]">No gifts booked yet</p>
                  <p className="text-[12px] text-[#92A09B] leading-relaxed max-w-[260px] mx-auto">
                    Pick one of the 3 curated pan-India presets, add their number (or full address &
                    PIN code), and track partner coordination right here.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('compose')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-b from-[#ECCB7A] to-[#C89B3B] text-[#141007] text-xs font-extrabold cursor-pointer active:scale-95 transition"
                >
                  <span>Browse 3 Preset Gifts</span>
                </button>
              </div>
            ) : (
              orders.map((order) => {
                const isCancelled = order.status === 'cancelled';
                const currentStepIdx = GIFT_STATUS_STEPS.findIndex(
                  (s) => s.status === order.status
                );
                const nextStatus = getNextGiftStatus(order.status);
                const isBusy = updatingOrderId === order.id;

                return (
                  <div
                    key={order.id}
                    className="rounded-[20px] bg-[#151B1B]/95 border border-[#D6B15E]/26 p-3.5 space-y-3 shadow-[0_12px_28px_rgba(0,0,0,0.48)]"
                  >
                    <div className="flex items-start gap-3">
                      <img
                        src={order.presetImageUrl}
                        alt={order.presetTitle}
                        className="w-14 h-14 rounded-[12px] object-cover border border-white/10 shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[14px] font-bold text-[#F5F2EB] truncate">
                              {order.presetTitle}
                            </p>
                            <p className="text-[11.5px] text-[#B8C4BE] truncate">
                              For <span className="text-[#F4F1EA] font-semibold">{order.recipientName}</span> · {order.recipientPhone}
                            </p>
                          </div>
                          <span className="text-[13px] font-extrabold text-[#E8C572] shrink-0">
                            {formatInr(order.amountInr)}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-[#8E9B96]">
                          <span>Date: {formatDeliveryDateLabel(order.deliveryDate)}</span>
                          {order.deliverySlot && <span>· {order.deliverySlot}</span>}
                          <span className="font-mono text-[#C9A85B]">· {order.providerOrderId}</span>
                        </div>
                      </div>
                    </div>

                    {/* Address or Partner-Call Summary */}
                    <div className="rounded-[12px] bg-[#111717] border border-white/[0.07] px-2.5 py-2 text-[11px] text-[#B9C5BF] flex items-start gap-2">
                      <MapPin className="w-3.5 h-3.5 text-[#DFBA64] shrink-0 mt-0.5" aria-hidden="true" />
                      {order.addressMode === 'provided' && order.deliveryAddress ? (
                        <span className="leading-snug">
                          {order.deliveryAddress.line1}
                          {order.deliveryAddress.landmark ? `, ${order.deliveryAddress.landmark}` : ''},{' '}
                          {order.deliveryAddress.city}, {order.deliveryAddress.state} —{' '}
                          <span className="font-semibold text-[#F4F1EA]">
                            PIN {order.deliveryAddress.pincode}
                          </span>
                        </span>
                      ) : (
                        <span className="leading-snug text-[#9EDAB6]">
                          Partner calling recipient on {order.recipientPhone} to confirm address &
                          exact handover slot
                        </span>
                      )}
                    </div>

                    {order.giftNote && (
                      <p className="text-[11px] italic text-[#D5C9A5] px-1">
                        “{order.giftNote}”
                      </p>
                    )}

                    {/* 5-Stage Progress Tracker */}
                    {isCancelled ? (
                      <div className="rounded-[11px] bg-[#2D1A14] border border-[#E68A64]/45 px-3 py-1.5 text-[11px] font-semibold text-[#FFCAB3]">
                        Booking Cancelled
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="grid grid-cols-5 gap-1">
                          {GIFT_STATUS_STEPS.map((step, idx) => {
                            const done = idx <= currentStepIdx;
                            return (
                              <div key={step.status} className="space-y-1">
                                <div
                                  className={`h-1.5 rounded-full transition-all ${
                                    done
                                      ? 'bg-gradient-to-r from-[#DFBA64] to-[#67D697]'
                                      : 'bg-white/10'
                                  }`}
                                />
                                <p
                                  className={`text-[8.5px] font-semibold text-center truncate ${
                                    done ? 'text-[#E8D5A3]' : 'text-[#6E7A75]'
                                  }`}
                                >
                                  {step.shortLabel}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                        {order.partnerNotes && (
                          <p className="text-[10.5px] text-[#94A49E] leading-snug pt-0.5">
                            {order.partnerNotes}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Live Demo Controls (for demonstrating partner workflow) */}
                    {!isCancelled && (
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                        {nextStatus ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleAdvanceStatus(order, nextStatus)}
                            className="flex-1 py-2 px-3 rounded-full bg-[#1C2A24] hover:bg-[#23352D] border border-[#45A772]/45 text-[#90E3B3] text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 transition"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            <span>
                              Simulate:{' '}
                              {GIFT_STATUS_STEPS.find((s) => s.status === nextStatus)?.label}
                            </span>
                          </button>
                        ) : (
                          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[#7CDAA3]">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Delivered & Completed</span>
                          </span>
                        )}

                        {(order.status === 'booked' || order.status === 'partner_calling') && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleAdvanceStatus(order, 'cancelled')}
                            className="px-3 py-2 rounded-full bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-[#C6A297] text-[11px] font-semibold cursor-pointer disabled:opacity-50 transition"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Smooth Bottom Charcoal Fade behind the floating 3D Heritage Lantern Hub */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-28 z-20"
        style={{
          background:
            'linear-gradient(0deg, #0E1212 24%, rgba(14,18,18,0.86) 58%, rgba(14,18,18,0) 100%)',
        }}
      />

      {/* INTERACTIVE RAZORPAY DEMO CHECKOUT SHEET */}
      {checkoutOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Razorpay Gift Checkout"
          className="absolute inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end justify-center p-3"
        >
          <div className="w-full rounded-[26px] bg-[#141A1A] border border-[#DFBA64]/40 p-4 space-y-3.5 shadow-[0_24px_60px_rgba(0,0,0,0.88)] fg-enter">
            {/* Sheet Header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-[#1C2A24] border border-[#DFBA64]/45 flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4 text-[#DFBA64]" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-[13px] font-bold text-[#F5F2EB] leading-tight">
                    Razorpay Checkout
                  </p>
                  <p className="text-[10px] text-[#8DE2B0] font-semibold uppercase tracking-[0.1em]">
                    Friend Grove · Sandbox Demo
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !processingPayment && setCheckoutOpen(false)}
                aria-label="Close checkout"
                className="w-8 h-8 rounded-full bg-white/[0.05] hover:bg-white/[0.1] flex items-center justify-center text-[#A9B5B0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Order Summary Card */}
            <div className="rounded-[16px] bg-[#1A2120] border border-white/10 p-3 flex items-start gap-3">
              <img
                src={selectedPreset.imageUrl}
                alt={selectedPreset.title}
                className="w-12 h-12 rounded-[10px] object-cover shrink-0 border border-white/10"
              />
              <div className="flex-1 min-w-0 text-[11.5px] space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold text-[#F5F2EB] truncate">{selectedPreset.title}</p>
                  <p className="font-extrabold text-[#ECCB7A] shrink-0">
                    {formatInr(selectedPreset.priceInr)}
                  </p>
                </div>
                <p className="text-[#AEB9B4] truncate">
                  To: {recipientName.trim()} ({formatIndianMobileDisplay(recipientPhone)})
                </p>
                <p className="text-[#8E9B96]">
                  Date: {formatDeliveryDateLabel(deliveryDate)}
                  {addressMode === 'provided' ? ` · PIN ${addrPincode}` : ' · Partner Calls'}
                </p>
              </div>
            </div>

            {/* Payment Method Selector */}
            <div className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C8A658]">
                SELECT PAYMENT METHOD
              </p>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'upi' as const, label: 'UPI', icon: Smartphone },
                  { id: 'card' as const, label: 'Card', icon: CreditCard },
                  { id: 'netbanking' as const, label: 'Netbank', icon: Landmark },
                ].map((method) => {
                  const Icon = method.icon;
                  const active = paymentMethod === method.id;
                  return (
                    <button
                      key={method.id}
                      type="button"
                      onClick={() => setPaymentMethod(method.id)}
                      className={`py-2.5 px-2 rounded-[14px] border flex flex-col items-center gap-1 text-[11px] font-semibold transition cursor-pointer ${
                        active
                          ? 'bg-[#1F2726] border-[#DFBA64] text-[#FFE59C]'
                          : 'bg-[#111616] border-white/10 text-[#96A39E] hover:border-white/25'
                      }`}
                    >
                      <Icon className="w-4 h-4" aria-hidden="true" />
                      <span>{method.label}</span>
                    </button>
                  );
                })}
              </div>

              {paymentMethod === 'upi' && (
                <label className="block rounded-[12px] bg-[#111616] border border-white/10 px-3 py-2">
                  <span className="block text-[9.5px] text-[#8F9C97] mb-0.5">
                    Demo UPI ID (GPay / PhonePe / Paytm)
                  </span>
                  <input
                    type="text"
                    value={upiHandle}
                    onChange={(e) => setUpiHandle(e.target.value)}
                    className="w-full bg-transparent text-[13.5px] text-[#F5F2EB] focus:outline-none"
                  />
                </label>
              )}
            </div>

            <button
              type="button"
              disabled={processingPayment}
              onClick={handleConfirmPayment}
              className="w-full py-3.5 px-4 rounded-full bg-gradient-to-b from-[#F0D181] via-[#DFB75A] to-[#C69736] text-[#151107] text-[13.5px] font-extrabold tracking-[0.04em] shadow-[0_10px_28px_rgba(214,177,94,0.34)] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70 transition"
            >
              {processingPayment ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>CONFIRMING BOOKING...</span>
                </>
              ) : (
                <span>PAY {formatInr(selectedPreset.priceInr)} & BOOK GIFT</span>
              )}
            </button>
          </div>
        </div>
      )}

      {/* BOOKING CONFIRMED CELEBRATION RECEIPT MODAL */}
      {confirmedOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Gift Booking Confirmed"
          className="absolute inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div className="w-full rounded-[26px] bg-[#141B1A] border border-[#DFBA64]/45 p-5 text-center space-y-4 shadow-[0_24px_64px_rgba(0,0,0,0.9)] fg-enter">
            <div className="w-14 h-14 mx-auto rounded-full bg-[#152E24] border border-[#56C685]/60 flex items-center justify-center shadow-[0_0_28px_rgba(86,198,133,0.28)]">
              <CheckCircle2 className="w-7 h-7 text-[#7CE0A6]" aria-hidden="true" />
            </div>

            <div className="space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#DFBA64]">
                BOOKING CONFIRMED
              </p>
              <h2 className="text-[20px] font-bold text-[#F7F4ED]">
                Gift Reserved for {confirmedOrder.recipientName}
              </h2>
              <p className="text-[12px] text-[#9BA9A3] leading-relaxed">
                {confirmedOrder.addressMode === 'provided' && confirmedOrder.deliveryAddress
                  ? `Scheduled for ${formatDeliveryDateLabel(confirmedOrder.deliveryDate)} to PIN ${confirmedOrder.deliveryAddress.pincode} (${confirmedOrder.deliveryAddress.city}).`
                  : `Our partner will call ${confirmedOrder.recipientName} on ${confirmedOrder.recipientPhone} to confirm their time & address for ${formatDeliveryDateLabel(confirmedOrder.deliveryDate)}.`}
              </p>
            </div>

            <div className="rounded-[16px] bg-[#101616] border border-white/10 p-3 text-left text-[11.5px] space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#8E9B96]">Gift</span>
                <span className="font-semibold text-[#F4F1EA]">{confirmedOrder.presetTitle}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8E9B96]">Partner Ref</span>
                <span className="font-mono font-semibold text-[#E8C572]">
                  {confirmedOrder.providerOrderId}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8E9B96]">Payment Ref</span>
                <span className="font-mono text-[#B7C3BD]">{confirmedOrder.paymentId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8E9B96]">Paid</span>
                <span className="font-bold text-[#7CE0A6]">
                  {formatInr(confirmedOrder.amountInr)}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmedOrder(null);
                  setActiveTab('orders');
                }}
                className="w-full py-3 rounded-full bg-gradient-to-b from-[#F0D181] via-[#DFB75A] to-[#C69736] text-[#151107] text-[13px] font-extrabold tracking-[0.04em] cursor-pointer active:scale-[0.98] transition"
              >
                TRACK GIFT ORDER
              </button>
              <button
                type="button"
                onClick={() => setConfirmedOrder(null)}
                className="w-full py-2.5 rounded-full bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-[#C8D0CC] text-[12px] font-semibold cursor-pointer transition"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

export default GiftingView;
