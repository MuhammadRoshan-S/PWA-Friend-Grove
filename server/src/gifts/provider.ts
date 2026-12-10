import crypto from 'node:crypto';
import type { GiftOrderRecord } from '../types.js';

export interface PincodeServiceability {
  serviceable: boolean;
  pincode: string;
  city?: string;
  state?: string;
  partner: string;
  mode: 'sandbox' | 'live';
  deliverySlots: string[];
  estimatedDispatch: string;
  message: string;
}

export interface GiftDispatchResult {
  provider: string;
  providerOrderId: string;
  partnerNotes: string;
}

export interface GiftFulfillmentProvider {
  readonly providerId: string;
  readonly mode: 'sandbox' | 'live';
  checkServiceability(pincode: string): Promise<PincodeServiceability>;
  dispatchGiftOrder(order: Pick<
    GiftOrderRecord,
    'recipientName' | 'recipientPhone' | 'deliveryDate' | 'addressMode' | 'deliveryAddress' | 'presetSku'
  >): Promise<GiftDispatchResult>;
}

const PINCODE_PREFIX_CITY_MAP: Record<string, { city: string; state: string; sameDay: boolean }> = {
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

const POSTAL_ZONE_FALLBACK: Record<string, { city: string; state: string }> = {
  '1': { city: 'North India Hub', state: 'Delhi NCR / Punjab' },
  '2': { city: 'Lucknow Hub', state: 'Uttar Pradesh' },
  '3': { city: 'West Zone Hub', state: 'Gujarat / Rajasthan' },
  '4': { city: 'Mumbai Metro Hub', state: 'Maharashtra' },
  '5': { city: 'Deccan Hub', state: 'Karnataka / Telangana' },
  '6': { city: 'South India Hub', state: 'Kerala / Tamil Nadu' },
  '7': { city: 'East India Hub', state: 'West Bengal / Odisha' },
  '8': { city: 'Eastern Plains Hub', state: 'Bihar / Jharkhand' },
  '9': { city: 'Army Postal Hub', state: 'India' },
};

export const INDIAN_PINCODE_REGEX = /^[1-9][0-9]{5}$/;

export function lookupIndianPincode(rawPincode: string): PincodeServiceability {
  const pincode = rawPincode.replace(/\D/g, '').slice(0, 6);
  if (!INDIAN_PINCODE_REGEX.test(pincode)) {
    return {
      serviceable: false,
      pincode,
      partner: 'FNP Partner Network (Demo)',
      mode: 'sandbox',
      deliverySlots: [],
      estimatedDispatch: '',
      message: 'Enter a valid 6-digit Indian PIN code (e.g. 560001, 400001, 682001).',
    };
  }

  const prefix2 = pincode.slice(0, 2);
  const direct = PINCODE_PREFIX_CITY_MAP[prefix2];
  const fallback = POSTAL_ZONE_FALLBACK[pincode[0]] ?? { city: 'Pan-India Hub', state: 'India' };
  const city = direct?.city ?? fallback.city;
  const state = direct?.state ?? fallback.state;

  return {
    serviceable: true,
    pincode,
    city,
    state,
    partner: 'FNP Partner Network (Demo)',
    mode: 'sandbox',
    deliverySlots: ['10:00 AM – 1:00 PM', '2:00 PM – 6:00 PM', '6:00 PM – 9:00 PM'],
    estimatedDispatch: direct?.sameDay
      ? 'Express same-day & scheduled delivery available'
      : 'Scheduled pan-India partner delivery available',
    message: `Deliverable to ${city}, ${state} (${pincode})`,
  };
}

/**
 * Clean Provider Adapter ready to be swapped to live FNP / ONDC / IGP B2B credentials
 * without touching route handlers or the frontend UI.
 */
export class MockPartnerGiftProvider implements GiftFulfillmentProvider {
  readonly providerId = 'fnp-sandbox';
  readonly mode = 'sandbox' as const;

  async checkServiceability(pincode: string): Promise<PincodeServiceability> {
    return lookupIndianPincode(pincode);
  }

  async dispatchGiftOrder(
    order: Pick<
      GiftOrderRecord,
      'recipientName' | 'recipientPhone' | 'deliveryDate' | 'addressMode' | 'deliveryAddress' | 'presetSku'
    >
  ): Promise<GiftDispatchResult> {
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const providerOrderId = `FNP-DEMO-${suffix}`;
    const partnerNotes =
      order.addressMode === 'provided' && order.deliveryAddress
        ? `Dispatched to partner hub for PIN ${order.deliveryAddress.pincode} (${order.deliveryAddress.city}). Partner will call ${order.recipientName} ahead of the ${order.deliveryDate} slot to confirm arrival.`
        : `Dispatched to Pan-India concierge desk. Delivery partner will call ${order.recipientName} on ${order.recipientPhone} to confirm their exact address & preferred time for ${order.deliveryDate}.`;

    return {
      provider: this.providerId,
      providerOrderId,
      partnerNotes,
    };
  }
}

export function createGiftFulfillmentProvider(): GiftFulfillmentProvider {
  return new MockPartnerGiftProvider();
}
