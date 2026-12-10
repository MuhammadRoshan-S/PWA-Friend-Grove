import type { GiftOrderStatus, GiftPreset } from '../types';

export const GIFT_PRESETS: readonly GiftPreset[] = [
  {
    id: 'truffle-box',
    sku: 'FNP-TRUFFLE-01',
    title: 'Golden Truffle Box',
    shortTitle: 'Golden Truffle Box',
    priceInr: 999,
    tagline: 'Velvet dark & hazelnut artisan truffles with satin brass ribbon',
    contents: [
      '16 Handcrafted Belgian Dark & Hazelnut Truffles',
      'Champagne-Gold Ribbon Keepsake Gift Box',
      'Printed Friend Grove Greeting Card',
    ],
    imageUrl: '/assets/gifts/gift-truffle-box.jpg',
    deliveryWindow: 'Same-day / Scheduled Pan-India',
  },
  {
    id: 'roses-ferrero',
    sku: 'FNP-ROSES-FERRERO-02',
    title: 'Roses & Ferrero Combo',
    shortTitle: 'Roses & Ferrero Combo',
    priceInr: 1299,
    popular: true,
    tagline: 'Hand-tied crimson roses paired with golden Ferrero Rocher pralines',
    contents: [
      '12 Fresh Long-Stem Crimson Velvet Roses',
      'Ferrero Rocher Hazelnut Pralines (16 pcs)',
      'Satin Crimson Ribbon & Friend Grove Note Card',
    ],
    imageUrl: '/assets/gifts/gift-roses-ferrero.jpg',
    deliveryWindow: 'Same-day / Scheduled Pan-India',
  },
  {
    id: 'cake-hamper',
    sku: 'FNP-CAKE-HAMPER-03',
    title: 'Celebration Cake Hamper',
    shortTitle: 'Celebration Cake Hamper',
    priceInr: 1799,
    tagline: 'Rich Belgian chocolate truffle cake with keepsake box & gold candles',
    contents: [
      '500g Eggless Belgian Chocolate Truffle Cake',
      'Artisan Keepsake Sweet Box with Gold Bow',
      '4 Metallic Gold Spiral Birthday Candles & Card',
    ],
    imageUrl: '/assets/gifts/gift-cake-hamper.jpg',
    deliveryWindow: 'Scheduled Slot Delivery Pan-India',
  },
] as const;

export const GIFT_DELIVERY_SLOTS = [
  '10:00 AM – 1:00 PM',
  '2:00 PM – 6:00 PM',
  '6:00 PM – 9:00 PM',
] as const;

export const INDIAN_PINCODE_REGEX = /^[1-9][0-9]{5}$/;

const LOCAL_PIN_PREFIX_MAP: Record<string, { city: string; state: string; sameDay: boolean }> = {
  '11': { city: 'New Delhi', state: 'Delhi', sameDay: true },
  '12': { city: 'Gurugram', state: 'Haryana', sameDay: true },
  '14': { city: 'Ludhiana', state: 'Punjab', sameDay: true },
  '16': { city: 'Chandigarh', state: 'Chandigarh', sameDay: true },
  '20': { city: 'Noida', state: 'Uttar Pradesh', sameDay: true },
  '22': { city: 'Lucknow', state: 'Uttar Pradesh', sameDay: true },
  '30': { city: 'Jaipur', state: 'Rajasthan', sameDay: true },
  '38': { city: 'Ahmedabad', state: 'Gujarat', sameDay: true },
  '39': { city: 'Surat', state: 'Gujarat', sameDay: true },
  '40': { city: 'Mumbai', state: 'Maharashtra', sameDay: true },
  '41': { city: 'Pune', state: 'Maharashtra', sameDay: true },
  '44': { city: 'Nagpur', state: 'Maharashtra', sameDay: true },
  '45': { city: 'Indore', state: 'Madhya Pradesh', sameDay: true },
  '46': { city: 'Bhopal', state: 'Madhya Pradesh', sameDay: true },
  '50': { city: 'Hyderabad', state: 'Telangana', sameDay: true },
  '53': { city: 'Visakhapatnam', state: 'Andhra Pradesh', sameDay: true },
  '56': { city: 'Bengaluru', state: 'Karnataka', sameDay: true },
  '57': { city: 'Mangaluru', state: 'Karnataka', sameDay: true },
  '60': { city: 'Chennai', state: 'Tamil Nadu', sameDay: true },
  '64': { city: 'Coimbatore', state: 'Tamil Nadu', sameDay: true },
  '67': { city: 'Kozhikode', state: 'Kerala', sameDay: true },
  '68': { city: 'Kochi', state: 'Kerala', sameDay: true },
  '69': { city: 'Thiruvananthapuram', state: 'Kerala', sameDay: true },
  '70': { city: 'Kolkata', state: 'West Bengal', sameDay: true },
  '75': { city: 'Bhubaneswar', state: 'Odisha', sameDay: true },
  '78': { city: 'Guwahati', state: 'Assam', sameDay: true },
  '80': { city: 'Patna', state: 'Bihar', sameDay: true },
};

const LOCAL_ZONE_MAP: Record<string, { city: string; state: string }> = {
  '1': { city: 'New Delhi NCR', state: 'Delhi' },
  '2': { city: 'Lucknow', state: 'Uttar Pradesh' },
  '3': { city: 'Ahmedabad', state: 'Gujarat' },
  '4': { city: 'Mumbai', state: 'Maharashtra' },
  '5': { city: 'Bengaluru', state: 'Karnataka' },
  '6': { city: 'Kochi', state: 'Kerala' },
  '7': { city: 'Kolkata', state: 'West Bengal' },
  '8': { city: 'Patna', state: 'Bihar' },
  '9': { city: 'Postal Hub', state: 'India' },
};

export interface GiftPincodeLookupResult {
  serviceable: boolean;
  pincode: string;
  city?: string;
  state?: string;
  partner: string;
  deliverySlots: string[];
  estimatedDispatch: string;
  message: string;
}

export function lookupIndianPincodeLocal(rawPincode: string): GiftPincodeLookupResult {
  const pincode = rawPincode.replace(/\D/g, '').slice(0, 6);
  if (!INDIAN_PINCODE_REGEX.test(pincode)) {
    return {
      serviceable: false,
      pincode,
      partner: 'FNP Partner Network (Demo)',
      deliverySlots: [],
      estimatedDispatch: '',
      message: 'Enter a valid 6-digit Indian PIN code (e.g. 560001, 400001, 682001).',
    };
  }
  const direct = LOCAL_PIN_PREFIX_MAP[pincode.slice(0, 2)];
  const fallback = LOCAL_ZONE_MAP[pincode[0]] ?? { city: 'Pan-India Hub', state: 'India' };
  const city = direct?.city ?? fallback.city;
  const state = direct?.state ?? fallback.state;
  return {
    serviceable: true,
    pincode,
    city,
    state,
    partner: 'FNP Partner Network (Demo)',
    deliverySlots: [...GIFT_DELIVERY_SLOTS],
    estimatedDispatch: direct?.sameDay
      ? 'Express same-day & scheduled delivery available'
      : 'Scheduled pan-India partner delivery available',
    message: `Deliverable to ${city}, ${state} (${pincode})`,
  };
}

export function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function extractIndianMobileDigits(raw: string): string {
  const trimmed = raw.trim();
  let digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+91') && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 14 && digits.startsWith('0091')) {
    digits = digits.slice(4);
  } else if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits.slice(0, 10);
}

export function isValidIndianMobile(raw: string): boolean {
  const ten = extractIndianMobileDigits(raw);
  return /^[6-9]\d{9}$/.test(ten);
}

export function formatNationalMobileInput(raw: string): string {
  const ten = extractIndianMobileDigits(raw);
  if (ten.length <= 5) return ten;
  return `${ten.slice(0, 5)} ${ten.slice(5)}`;
}

export function formatIndianMobileDisplay(raw: string): string {
  const ten = extractIndianMobileDigits(raw);
  if (ten.length === 0) return '';
  if (ten.length <= 5) return `+91 ${ten}`;
  return `+91 ${ten.slice(0, 5)} ${ten.slice(5)}`;
}

export const GIFT_STATUS_STEPS: readonly {
  status: GiftOrderStatus;
  label: string;
  shortLabel: string;
}[] = [
  { status: 'booked', label: 'Booked', shortLabel: 'Booked' },
  { status: 'partner_calling', label: 'Partner Calling', shortLabel: 'Calling' },
  { status: 'confirmed', label: 'Slot Confirmed', shortLabel: 'Confirmed' },
  { status: 'out_for_delivery', label: 'Out for Delivery', shortLabel: 'On Way' },
  { status: 'delivered', label: 'Delivered', shortLabel: 'Delivered' },
] as const;

export function getNextGiftStatus(current: GiftOrderStatus): GiftOrderStatus | null {
  switch (current) {
    case 'booked':
      return 'partner_calling';
    case 'partner_calling':
      return 'confirmed';
    case 'confirmed':
      return 'out_for_delivery';
    case 'out_for_delivery':
      return 'delivered';
    default:
      return null;
  }
}

export function getDefaultGiftDeliveryDate(birthdayMmDd?: string): {
  isoDate: string;
  isBirthday: boolean;
} {
  const today = new Date();
  const baseToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  if (birthdayMmDd && /^\d{4}-\d{2}-\d{2}$/.test(birthdayMmDd)) {
    const [, mStr, dStr] = birthdayMmDd.split('-');
    const m = Number(mStr) - 1;
    const d = Number(dStr);
    if (!Number.isNaN(m) && !Number.isNaN(d)) {
      let next = new Date(baseToday.getFullYear(), m, d);
      if (next < baseToday) {
        next = new Date(baseToday.getFullYear() + 1, m, d);
      }
      const yyyy = next.getFullYear();
      const mm = String(next.getMonth() + 1).padStart(2, '0');
      const dd = String(next.getDate()).padStart(2, '0');
      return { isoDate: `${yyyy}-${mm}-${dd}`, isBirthday: true };
    }
  }

  const plusTwo = new Date(baseToday.getTime() + 2 * 24 * 60 * 60 * 1000);
  const yyyy = plusTwo.getFullYear();
  const mm = String(plusTwo.getMonth() + 1).padStart(2, '0');
  const dd = String(plusTwo.getDate()).padStart(2, '0');
  return { isoDate: `${yyyy}-${mm}-${dd}`, isBirthday: false };
}

export function formatDeliveryDateLabel(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
