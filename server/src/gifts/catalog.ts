import type { GiftPresetItem } from '../types.js';

/**
 * Three curated pan-India preset gifts engineered for high fulfillment availability
 * across FNP / IGP / ONDC partner dark-stores nationwide.
 */
export const GIFT_PRESET_CATALOG: readonly GiftPresetItem[] = [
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

export function findGiftPreset(presetId: string): GiftPresetItem | undefined {
  return GIFT_PRESET_CATALOG.find((item) => item.id === presetId);
}
