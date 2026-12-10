import type {
  DeviceIdentity,
  GiftAddressMode,
  GiftDeliveryAddress,
  GiftOrder,
  GiftOrderStatus,
  GiftPreset,
  MessageDeliveryStatus,
} from '../types';

const SESSION_TOKEN_STORAGE_KEY = 'fg_backend_session_token_v1';

/**
 * Returns explicit VITE_API_BASE_URL if set, or '' (same-origin Vite / Nginx proxy `/api`).
 * That way one single Cloudflare Tunnel (`localhost:5173`) reaches the local Node.js server
 * on `localhost:8080` transparently over HTTPS with zero CORS friction!
 */
export function getApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
  return raw.trim().replace(/\/+$/, '');
}

export function isBackendConfigured(): boolean {
  return true;
}

export function getStoredSessionToken(): string | null {
  try {
    return window.localStorage.getItem(SESSION_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredSessionToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore restricted storage modes
  }
}

export function buildAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  const token = getStoredSessionToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const base = getApiBaseUrl();
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${base}${path}`, {
      ...init,
      signal: init.signal ?? controller.signal,
      credentials: 'include',
      headers: buildAuthHeaders({
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...((init.headers as Record<string, string>) ?? {}),
      }),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(errBody.error || `API request failed (${res.status})`);
    }
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function checkBackendHealth(): Promise<{
  status: string;
  storageDriver: string;
  onlineMembers: number;
  serverTime: string;
}> {
  return apiFetch('/api/health');
}

export async function joinBackendSession(identity: DeviceIdentity): Promise<{
  sessionToken: string;
  expiresAt: string;
}> {
  const result = await apiFetch<{ sessionToken: string; expiresAt: string }>('/api/auth/join', {
    method: 'POST',
    body: JSON.stringify({
      memberId: identity.memberId,
      displayName: identity.displayName || 'You',
      dateOfBirth: identity.dateOfBirth?.trim() || undefined,
      avatarUrl: identity.avatarUrl,
      publicKeyJwk: identity.publicKeyJwk,
      passkeyCredentialId: identity.passkeyCredentialId,
      mutualVisibility: identity.mutualVisibility,
    }),
  });
  setStoredSessionToken(result.sessionToken);
  return result;
}

export interface PasskeyLoginResponse {
  member: {
    memberId: string;
    displayName: string;
    dateOfBirth?: string;
    avatarUrl?: string;
    publicKeyJwk: JsonWebKey;
    passkeyCredentialId?: string;
    mutualVisibility: 'hidden' | 'mutuals_only';
    createdAt: string;
  };
  sessionToken: string;
  expiresAt: string;
}

export async function loginWithPasskeyOnBackend(params: {
  credentialId: string;
  memberId?: string;
}): Promise<PasskeyLoginResponse> {
  const result = await apiFetch<PasskeyLoginResponse>('/api/auth/passkey-login', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  setStoredSessionToken(result.sessionToken);
  return result;
}

export async function pushEncryptedCircleSnapshot(
  encryptedPayload: string,
  ivBase64: string
): Promise<{ version: number; updatedAt: string; etag: string }> {
  return apiFetch('/api/circle/snapshot', {
    method: 'PUT',
    body: JSON.stringify({ encryptedPayload, ivBase64 }),
  });
}

export async function fetchEncryptedCircleSnapshot(): Promise<{
  exists: boolean;
  version: number;
  updatedAt: string | null;
  etag: string | null;
  encryptedPayload: string | null;
  ivBase64: string | null;
}> {
  return apiFetch('/api/circle/me');
}

export async function createServerInviteCode(options?: {
  slotIndex?: number;
  clusterId?: string;
  clusterName?: string;
  friendHint?: string;
}): Promise<{ code: string; expiresAt: string }> {
  return apiFetch('/api/invites', {
    method: 'POST',
    body: JSON.stringify(options ?? {}),
  });
}

export interface RedeemedInviteResponse {
  kind: 'circle_invite';
  inviterId: string;
  inviterName: string;
  inviterDateOfBirth?: string | null;
  inviterAvatarUrl?: string | null;
  inviterPublicKeyJwk?: JsonWebKey | null;
  slotIndex: number | null;
  clusterId: string | null;
  clusterName?: string | null;
}

export async function redeemServerInviteCode(params: {
  code: string;
  identity: DeviceIdentity;
}): Promise<RedeemedInviteResponse> {
  return apiFetch('/api/invites/redeem', {
    method: 'POST',
    body: JSON.stringify({
      code: params.code,
      memberId: params.identity.memberId,
      displayName: params.identity.displayName || 'Friend',
      dateOfBirth: params.identity.dateOfBirth?.trim() || undefined,
      avatarUrl: params.identity.avatarUrl,
      publicKeyJwk: params.identity.publicKeyJwk,
    }),
  });
}

export interface ServerConnectionPeer {
  peerId: string;
  displayName: string;
  dateOfBirth?: string;
  avatarUrl?: string;
  slotIndex?: number;
  clusterId?: string;
  clusterName?: string;
  createdAt: string;
  online?: boolean;
}

export async function fetchServerConnections(): Promise<{
  connections: ServerConnectionPeer[];
}> {
  return apiFetch('/api/connections');
}

export async function removeServerConnection(peerId: string): Promise<void> {
  await apiFetch(`/api/connections/${encodeURIComponent(peerId)}`, {
    method: 'DELETE',
  });
}

export async function createServerRejoinCode(): Promise<{
  code: string;
  expiresAt: string;
  ttlMinutes: number;
}> {
  return apiFetch('/api/invites/rejoin', { method: 'POST', body: '{}' });
}

export interface ServerMessageRecord {
  id: string;
  senderId: string;
  recipientId: string;
  ciphertext?: string;
  ivBase64?: string;
  mediaType?: 'image' | 'video' | 'audio';
  mediaObjectKey?: string;
  mediaMimeType?: string;
  durationSec?: number;
  isWhisper: boolean;
  whisperRevealed: boolean;
  reaction?: string;
  deliveryStatus: Extract<MessageDeliveryStatus, 'sent' | 'delivered' | 'read'>;
  deliveredAt?: string;
  readAt?: string;
  createdAt: string;
}

export async function fetchInboxMessages(): Promise<{
  messages: ServerMessageRecord[];
  onlineMembers: string[];
}> {
  return apiFetch('/api/messages');
}

export async function sendServerMessage(payload: {
  id?: string;
  recipientId: string;
  ciphertext?: string;
  ivBase64?: string;
  mediaType?: 'image' | 'video' | 'audio';
  mediaObjectKey?: string;
  mediaMimeType?: string;
  durationSec?: number;
  isWhisper?: boolean;
}): Promise<{ message: ServerMessageRecord }> {
  return apiFetch('/api/messages', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function interactServerMessage(
  messageId: string,
  patch: { whisperRevealed?: boolean; reaction?: string | null }
): Promise<{ message: ServerMessageRecord }> {
  return apiFetch(`/api/messages/${encodeURIComponent(messageId)}/interact`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function acknowledgeMessageReceipt(
  messageId: string,
  status: Extract<MessageDeliveryStatus, 'delivered' | 'read'>
): Promise<void> {
  await apiFetch(`/api/messages/${encodeURIComponent(messageId)}/receipt`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export interface ServerWishRecord {
  id: string;
  senderId: string;
  senderName: string;
  senderPhoto?: string;
  recipientId: string;
  recipientName: string;
  prompt: string;
  transcript?: string;
  mediaType?: 'audio' | 'video' | 'image';
  mediaObjectKey?: string;
  encryptedIv?: string;
  mediaMimeType?: string;
  mediaSizeBytes?: number;
  durationSec: number;
  hasVideoReel?: boolean;
  scheduledFor?: string;
  slotIndex: number;
  createdAt: string;
}

export async function fetchServerWishes(): Promise<{ wishes: ServerWishRecord[] }> {
  return apiFetch('/api/wishes');
}

export async function createServerWish(payload: {
  id?: string;
  recipientId: string;
  recipientName: string;
  prompt?: string;
  transcript?: string;
  mediaType?: 'audio' | 'video' | 'image';
  mediaObjectKey?: string;
  encryptedIv?: string;
  mediaMimeType?: string;
  mediaSizeBytes?: number;
  durationSec: number;
  hasVideoReel?: boolean;
  scheduledFor?: string;
  slotIndex: number;
}): Promise<{ wish: ServerWishRecord }> {
  return apiFetch('/api/wishes', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteServerWish(id: string): Promise<void> {
  await apiFetch(`/api/wishes/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fetchGiftCatalog(): Promise<{
  provider: string;
  mode: 'sandbox' | 'live';
  currency: 'INR';
  presets: GiftPreset[];
}> {
  return apiFetch('/api/gifts/catalog');
}

export async function checkGiftPincodeServiceability(pincode: string): Promise<{
  serviceable: boolean;
  pincode: string;
  city?: string;
  state?: string;
  partner: string;
  mode: 'sandbox' | 'live';
  deliverySlots: string[];
  estimatedDispatch: string;
  message: string;
}> {
  return apiFetch(`/api/gifts/serviceability?pincode=${encodeURIComponent(pincode)}`);
}

export async function fetchServerGiftOrders(): Promise<{ orders: GiftOrder[] }> {
  return apiFetch('/api/gifts/orders');
}

export async function createServerGiftOrder(payload: {
  id?: string;
  presetId: string;
  recipientFriendId?: string;
  recipientName: string;
  recipientPhone: string;
  deliveryDate: string;
  deliverySlot?: string;
  addressMode: GiftAddressMode;
  deliveryAddress?: GiftDeliveryAddress;
  giftNote?: string;
  paymentMethod?: 'upi' | 'card' | 'netbanking';
  paymentId?: string;
}): Promise<{ order: GiftOrder }> {
  return apiFetch('/api/gifts/orders', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateServerGiftOrderStatus(
  id: string,
  status: GiftOrderStatus,
  partnerNotes?: string
): Promise<{ order: GiftOrder }> {
  return apiFetch(`/api/gifts/orders/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status, partnerNotes }),
  });
}

export interface RealtimeSocketEvent {
  type:
    | 'presence'
    | 'message:new'
    | 'message:receipt'
    | 'message:updated'
    | 'invite:accepted'
    | 'wish:new'
    | 'peer:updated'
    | 'peer:removed'
    | 'gift:booked'
    | 'gift:updated';
  [key: string]: unknown;
}

export function connectRealtimeSocket(
  onEvent: (event: RealtimeSocketEvent) => void
): WebSocket | null {
  const token = getStoredSessionToken();
  if (!token || typeof window === 'undefined') return null;

  const base = getApiBaseUrl() || window.location.origin;
  const wsBase = base.replace(/^http/i, 'ws');
  const ws = new WebSocket(`${wsBase}/ws?token=${encodeURIComponent(token)}`);

  ws.onmessage = (ev) => {
    try {
      const parsed = JSON.parse(String(ev.data)) as RealtimeSocketEvent;
      onEvent(parsed);
    } catch {
      // Ignore malformed socket frames
    }
  };

  return ws;
}
