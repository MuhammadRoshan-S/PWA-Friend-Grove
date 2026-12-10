import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { findGiftPreset, GIFT_PRESET_CATALOG } from '../gifts/catalog.js';
import {
  createGiftFulfillmentProvider,
  INDIAN_PINCODE_REGEX,
} from '../gifts/provider.js';
import { createRequireAuth } from '../lib/authGuard.js';
import type { RealtimeHub } from '../realtime/hub.js';
import type { DataStore } from '../store/interface.js';
import type { GiftOrderRecord, GiftOrderStatus } from '../types.js';

const deliveryAddressSchema = z.object({
  line1: z.string().trim().min(4, 'Enter house, flat, or street address').max(220),
  landmark: z.string().trim().max(120).optional(),
  city: z.string().trim().min(2, 'Enter city name').max(80),
  state: z.string().trim().min(2, 'Enter state name').max(80),
  pincode: z
    .string()
    .trim()
    .regex(INDIAN_PINCODE_REGEX, 'Enter a valid 6-digit Indian PIN code'),
});

function extractIndianTenDigits(raw: string): string {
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
  return digits;
}

function getMinimumAllowedDeliveryDateIso(): string {
  // Use IST (+05:30) calendar day minus 1 day grace so timezone differences never reject same-day bookings
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000 - 24 * 60 * 60 * 1000);
  const y = istNow.getUTCFullYear();
  const m = String(istNow.getUTCMonth() + 1).padStart(2, '0');
  const d = String(istNow.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const createGiftOrderSchema = z
  .object({
    id: z.string().min(4).max(80).optional(),
    presetId: z.string().min(2).max(60),
    recipientFriendId: z.string().min(1).max(80).optional(),
    recipientName: z.string().trim().min(2, 'Enter recipient name').max(80),
    recipientPhone: z
      .string()
      .trim()
      .min(10, 'Enter a valid 10-digit Indian phone number')
      .max(20),
    deliveryDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Delivery date must be YYYY-MM-DD'),
    deliverySlot: z.string().trim().max(60).optional(),
    addressMode: z.enum(['partner_call', 'provided']).default('partner_call'),
    deliveryAddress: deliveryAddressSchema.optional(),
    giftNote: z.string().trim().max(260).optional(),
    paymentMethod: z.enum(['upi', 'card', 'netbanking']).optional().default('upi'),
    paymentId: z.string().trim().min(4).max(120).optional(),
  })
  .superRefine((data, ctx) => {
    const national = extractIndianTenDigits(data.recipientPhone);
    if (!/^[6-9]\d{9}$/.test(national)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['recipientPhone'],
        message: 'Enter a valid 10-digit Indian mobile number',
      });
    }
    if (data.deliveryDate < getMinimumAllowedDeliveryDateIso()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['deliveryDate'],
        message: 'Delivery date cannot be in the past',
      });
    }
    if (data.addressMode === 'provided' && !data.deliveryAddress) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['deliveryAddress'],
        message: 'Delivery address with 6-digit PIN code is required when address option is enabled',
      });
    }
  });

const updateStatusSchema = z.object({
  status: z.enum([
    'booked',
    'partner_calling',
    'confirmed',
    'out_for_delivery',
    'delivered',
    'cancelled',
  ]),
  partnerNotes: z.string().trim().max(280).optional(),
});

function formatIndianPhone(raw: string): string {
  const ten = extractIndianTenDigits(raw).slice(-10);
  if (ten.length === 10) {
    return `+91 ${ten.slice(0, 5)} ${ten.slice(5)}`;
  }
  return raw.trim();
}

const DEFAULT_STATUS_NOTES: Record<GiftOrderStatus, string> = {
  booked: 'Order received and queued with our pan-India delivery partner.',
  partner_calling: 'Delivery partner is calling the recipient to coordinate timing & handover.',
  confirmed: 'Recipient confirmed delivery time slot & location with partner.',
  out_for_delivery: 'Gift is hand-packed and out for delivery with a local courier.',
  delivered: 'Gift successfully delivered to the recipient.',
  cancelled: 'Gift booking cancelled prior to dispatch.',
};

export function registerGiftRoutes(
  app: FastifyInstance,
  store: DataStore,
  hub: RealtimeHub
): void {
  const requireAuth = createRequireAuth(store);
  const provider = createGiftFulfillmentProvider();

  app.get('/api/gifts/catalog', async () => {
    return {
      provider: provider.providerId,
      mode: provider.mode,
      currency: 'INR',
      presets: GIFT_PRESET_CATALOG,
    };
  });

  app.get('/api/gifts/serviceability', async (request, reply) => {
    const query = request.query as { pincode?: string };
    const rawPin = typeof query.pincode === 'string' ? query.pincode : '';
    const result = await provider.checkServiceability(rawPin);
    if (!result.serviceable) {
      return reply.code(400).send(result);
    }
    return result;
  });

  app.get('/api/gifts/orders', { preHandler: requireAuth }, async (request) => {
    const member = request.member!;
    const orders = await store.listGiftOrdersForMember(member.memberId);
    return { orders };
  });

  app.post('/api/gifts/orders', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = createGiftOrderSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid gift booking details',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const preset = findGiftPreset(parsed.data.presetId);
    if (!preset) {
      return reply.code(404).send({ error: 'Selected gift preset is not available' });
    }

    const sender = request.member!;
    if (parsed.data.id) {
      const existing = await store.getGiftOrderById(parsed.data.id);
      if (existing && existing.senderId === sender.memberId) {
        return reply.code(200).send({ order: existing });
      }
    }
    const formattedPhone = formatIndianPhone(parsed.data.recipientPhone);

    const dispatch = await provider.dispatchGiftOrder({
      recipientName: parsed.data.recipientName,
      recipientPhone: formattedPhone,
      deliveryDate: parsed.data.deliveryDate,
      addressMode: parsed.data.addressMode,
      deliveryAddress:
        parsed.data.addressMode === 'provided' ? parsed.data.deliveryAddress : undefined,
      presetSku: preset.sku,
    });

    const nowIso = new Date().toISOString();
    const record: GiftOrderRecord = {
      id: parsed.data.id ?? `gift_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      senderId: sender.memberId,
      senderName: sender.displayName,
      recipientFriendId: parsed.data.recipientFriendId,
      recipientName: parsed.data.recipientName,
      recipientPhone: formattedPhone,
      deliveryDate: parsed.data.deliveryDate,
      deliverySlot: parsed.data.deliverySlot ?? '2:00 PM – 6:00 PM',
      addressMode: parsed.data.addressMode,
      deliveryAddress:
        parsed.data.addressMode === 'provided' ? parsed.data.deliveryAddress : undefined,
      giftNote: parsed.data.giftNote?.trim() || undefined,
      presetId: preset.id,
      presetSku: preset.sku,
      presetTitle: preset.title,
      presetImageUrl: preset.imageUrl,
      amountInr: preset.priceInr,
      currency: 'INR',
      provider: dispatch.provider,
      providerOrderId: dispatch.providerOrderId,
      paymentProvider: 'razorpay_demo',
      paymentId:
        parsed.data.paymentId ??
        `pay_demo_${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
      paymentMethod: parsed.data.paymentMethod,
      status: 'booked',
      partnerNotes: dispatch.partnerNotes,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saved = await store.createGiftOrder(record);
    hub.sendToMember(sender.memberId, { type: 'gift:booked', order: saved });

    return reply.code(201).send({ order: saved });
  });

  app.patch('/api/gifts/orders/:id/status', { preHandler: requireAuth }, async (request, reply) => {
    const member = request.member!;
    const { id } = request.params as { id: string };
    const parsed = updateStatusSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid gift status update',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await store.getGiftOrderById(id);
    if (!existing || existing.senderId !== member.memberId) {
      return reply.code(404).send({ error: 'Gift order not found' });
    }
    if (existing.status === 'delivered' && parsed.data.status === 'cancelled') {
      return reply.code(400).send({ error: 'Delivered gift orders cannot be cancelled' });
    }

    const updated = await store.updateGiftOrderStatus(
      id,
      parsed.data.status,
      parsed.data.partnerNotes ?? DEFAULT_STATUS_NOTES[parsed.data.status],
      new Date().toISOString()
    );
    if (!updated) {
      return reply.code(404).send({ error: 'Gift order not found' });
    }

    hub.sendToMember(member.memberId, { type: 'gift:updated', order: updated });
    return { order: updated };
  });
}
