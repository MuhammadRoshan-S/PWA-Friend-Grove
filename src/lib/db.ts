import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  ChatMessage,
  ClusterGroup,
  DeviceIdentity,
  Friend,
  GiftOrder,
  TimeCapsule,
  VoiceWish,
} from '../types';
import { generateDeviceIdentityKey } from './crypto';

export const DEFAULT_CLUSTERS: ClusterGroup[] = [
  { id: 'cluster-0', cornerIndex: 0, name: '' },
  { id: 'cluster-1', cornerIndex: 1, name: '' },
  { id: 'cluster-2', cornerIndex: 2, name: '' },
  { id: 'cluster-3', cornerIndex: 3, name: '' },
];

// Legacy pre-seeded demo IDs scrubbed cleanly on existing installs without touching real user data
const LEGACY_DEMO_FRIEND_IDS = new Set(['maya', 'alex', 'arjun', 'ananya', 'priya', 'kabir']);
const LEGACY_DEMO_MESSAGE_IDS = new Set(['msg-1', 'msg-2', 'msg-3']);
const LEGACY_DEMO_CAPSULE_IDS = new Set(['cap-1', 'cap-2']);
const LEGACY_DEMO_WISH_IDS = new Set([
  'wish-ananya-1',
  'wish-alex-1',
  'wish-arjun-1',
  'wish-nidhin-1',
]);

interface FriendGroveDB extends DBSchema {
  identity: {
    key: string;
    value: DeviceIdentity;
  };
  friends: {
    key: string;
    value: Friend;
  };
  clusters: {
    key: string;
    value: ClusterGroup;
  };
  messages: {
    key: string;
    value: ChatMessage;
    indexes: { 'by-friend': string };
  };
  capsules: {
    key: string;
    value: TimeCapsule;
  };
  wishes: {
    key: string;
    value: VoiceWish;
  };
  gift_orders: {
    key: string;
    value: GiftOrder;
  };
}

let dbPromise: Promise<IDBPDatabase<FriendGroveDB>> | null = null;

function getDb(): Promise<IDBPDatabase<FriendGroveDB>> {
  if (!dbPromise) {
    dbPromise = openDB<FriendGroveDB>('friend-grove-local-v1', 6, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('identity')) {
          db.createObjectStore('identity');
        }
        if (!db.objectStoreNames.contains('friends')) {
          db.createObjectStore('friends', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('clusters')) {
          db.createObjectStore('clusters', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('messages')) {
          const msgStore = db.createObjectStore('messages', { keyPath: 'id' });
          msgStore.createIndex('by-friend', 'friendId');
        }
        if ((db.objectStoreNames as unknown as DOMStringList).contains('orders')) {
          (db as unknown as IDBDatabase).deleteObjectStore('orders');
        }
        if (!db.objectStoreNames.contains('capsules')) {
          db.createObjectStore('capsules', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('wishes')) {
          db.createObjectStore('wishes', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('gift_orders')) {
          db.createObjectStore('gift_orders', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export async function bootstrapLocalStore(): Promise<{
  identity: DeviceIdentity;
  friends: Friend[];
  clusters: ClusterGroup[];
  messages: ChatMessage[];
  capsules: TimeCapsule[];
  wishes: VoiceWish[];
  giftOrders: GiftOrder[];
}> {
  const db = await getDb();

  let identity = await db.get('identity', 'me');
  if (!identity) {
    const keys = await generateDeviceIdentityKey();
    identity = {
      memberId: keys.memberId,
      displayName: 'You',
      publicKeyJwk: keys.publicKeyJwk,
      createdAt: new Date().toISOString(),
      mutualVisibility: 'hidden',
      hasStarted: false,
    };
    await db.put('identity', identity, 'me');
  } else if ('primaryFriendId' in (identity as unknown as Record<string, unknown>)) {
    const cleanedIdentity = { ...(identity as unknown as Record<string, unknown>) };
    delete cleanedIdentity.primaryFriendId;
    identity = cleanedIdentity as unknown as DeviceIdentity;
    await db.put('identity', identity, 'me');
  }

  // Friends — start empty on fresh devices; purge any legacy seeded demo friends on older installs
  let friends = await db.getAll('friends');
  const demoFriendsToDelete = friends.filter((f) => LEGACY_DEMO_FRIEND_IDS.has(f.id));
  if (demoFriendsToDelete.length > 0) {
    const tx = db.transaction('friends', 'readwrite');
    await Promise.all(demoFriendsToDelete.map((f) => tx.store.delete(f.id)));
    await tx.done;
    friends = friends.filter((f) => !LEGACY_DEMO_FRIEND_IDS.has(f.id));
  }
  if (friends.some((f) => 'isPrimary' in (f as unknown as Record<string, unknown>))) {
    const cleanedFriends = friends.map((f) => {
      const rec = { ...(f as unknown as Record<string, unknown>) };
      delete rec.isPrimary;
      return rec as unknown as Friend;
    });
    const tx = db.transaction('friends', 'readwrite');
    await Promise.all(cleanedFriends.map((f) => tx.store.put(f)));
    await tx.done;
    friends = cleanedFriends;
  }

  let clusters = await db.getAll('clusters');
  if (clusters.length === 0) {
    const tx = db.transaction('clusters', 'readwrite');
    await Promise.all(DEFAULT_CLUSTERS.map((c) => tx.store.put(c)));
    await tx.done;
    clusters = [...DEFAULT_CLUSTERS];
  } else {
    clusters.sort((a, b) => a.cornerIndex - b.cornerIndex);
  }

  // Messages — start empty; purge any legacy seeded demo messages or orphaned demo-friend threads
  let messages = await db.getAll('messages');
  const demoMsgsToDelete = messages.filter(
    (m) => LEGACY_DEMO_MESSAGE_IDS.has(m.id) || LEGACY_DEMO_FRIEND_IDS.has(m.friendId)
  );
  if (demoMsgsToDelete.length > 0) {
    const tx = db.transaction('messages', 'readwrite');
    await Promise.all(demoMsgsToDelete.map((m) => tx.store.delete(m.id)));
    await tx.done;
    const removedIds = new Set(demoMsgsToDelete.map((m) => m.id));
    messages = messages.filter((m) => !removedIds.has(m.id));
  }

  // Time Capsules — start empty; purge any legacy seeded demo capsules
  let capsules = await db.getAll('capsules');
  const demoCapsToDelete = capsules.filter((c) => LEGACY_DEMO_CAPSULE_IDS.has(c.id));
  if (demoCapsToDelete.length > 0) {
    const tx = db.transaction('capsules', 'readwrite');
    await Promise.all(demoCapsToDelete.map((c) => tx.store.delete(c.id)));
    await tx.done;
    capsules = capsules.filter((c) => !LEGACY_DEMO_CAPSULE_IDS.has(c.id));
  }

  // Voice Wishes — start empty; purge any legacy seeded demo wishes
  let wishes = await db.getAll('wishes');
  const demoWishesToDelete = wishes.filter((w) => LEGACY_DEMO_WISH_IDS.has(w.id));
  if (demoWishesToDelete.length > 0) {
    const tx = db.transaction('wishes', 'readwrite');
    await Promise.all(demoWishesToDelete.map((w) => tx.store.delete(w.id)));
    await tx.done;
    wishes = wishes.filter((w) => !LEGACY_DEMO_WISH_IDS.has(w.id));
  }
  wishes.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const giftOrders = await db.getAll('gift_orders');
  giftOrders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return { identity, friends, clusters, messages, capsules, wishes, giftOrders };
}

export async function saveCluster(cluster: ClusterGroup): Promise<void> {
  const db = await getDb();
  await db.put('clusters', cluster);
}

export async function saveIdentity(identity: DeviceIdentity): Promise<void> {
  const db = await getDb();
  await db.put('identity', identity, 'me');
}

export async function saveFriend(friend: Friend): Promise<void> {
  const db = await getDb();
  await db.put('friends', friend);
}

export async function deleteFriend(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('friends', id);
}

/**
 * Completely removes a friend and all associated records (wishes, private chat messages,
 * and time capsules addressed to them) from local IndexedDB storage.
 */
export async function deleteFriendCascade(friendId: string): Promise<void> {
  const db = await getDb();
  const [allWishes, allMessages, allCapsules] = await Promise.all([
    db.getAll('wishes'),
    db.getAll('messages'),
    db.getAll('capsules'),
  ]);

  const tx = db.transaction(['friends', 'wishes', 'messages', 'capsules'], 'readwrite');
  await tx.objectStore('friends').delete(friendId);

  for (const w of allWishes) {
    if (w.senderId === friendId || w.recipientId === friendId) {
      await tx.objectStore('wishes').delete(w.id);
    }
  }
  for (const m of allMessages) {
    if (m.friendId === friendId) {
      await tx.objectStore('messages').delete(m.id);
    }
  }
  for (const c of allCapsules) {
    if (c.friendId === friendId) {
      await tx.objectStore('capsules').delete(c.id);
    }
  }
  await tx.done;
}

export async function saveMessage(msg: ChatMessage): Promise<void> {
  const db = await getDb();
  const safeMsg: ChatMessage =
    msg.mediaDataUrl?.startsWith('blob:') && msg.s3ObjectKey
      ? { ...msg, mediaDataUrl: undefined }
      : msg;
  await db.put('messages', safeMsg);
}

export async function saveCapsule(capsule: TimeCapsule): Promise<void> {
  const db = await getDb();
  await db.put('capsules', capsule);
}

export async function clearAllCapsules(): Promise<void> {
  const db = await getDb();
  await db.clear('capsules');
}

export async function saveWish(wish: VoiceWish): Promise<void> {
  const db = await getDb();
  const safeWish: VoiceWish =
    wish.s3ObjectKey &&
    (wish.mediaDataUrl?.startsWith('blob:') || wish.audioDataUrl?.startsWith('blob:'))
      ? {
          ...wish,
          mediaDataUrl: wish.mediaDataUrl?.startsWith('blob:') ? undefined : wish.mediaDataUrl,
          audioDataUrl: wish.audioDataUrl?.startsWith('blob:') ? undefined : wish.audioDataUrl,
        }
      : wish;
  await db.put('wishes', safeWish);
}

export async function deleteWish(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('wishes', id);
}

export async function saveGiftOrder(order: GiftOrder): Promise<void> {
  const db = await getDb();
  await db.put('gift_orders', order);
}

export async function listGiftOrders(): Promise<GiftOrder[]> {
  const db = await getDb();
  const orders = await db.getAll('gift_orders');
  return orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function exportLocalVaultJson(): Promise<string> {
  const db = await getDb();
  const payload = {
    exportedAt: new Date().toISOString(),
    identity: await db.get('identity', 'me'),
    friends: await db.getAll('friends'),
    clusters: await db.getAll('clusters'),
    messages: await db.getAll('messages'),
    capsules: await db.getAll('capsules'),
    wishes: await db.getAll('wishes'),
    giftOrders: await db.getAll('gift_orders'),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Restores a decrypted zero-knowledge vault snapshot back into local IndexedDB
 * (used after PWA uninstall/reinstall or opening Friend Grove in Chrome via Google/Apple Passkey).
 */
export async function restoreFullLocalVault(vault: {
  identity: DeviceIdentity;
  friends?: Friend[];
  clusters?: ClusterGroup[];
  messages?: ChatMessage[];
  capsules?: TimeCapsule[];
  wishes?: VoiceWish[];
  giftOrders?: GiftOrder[];
}): Promise<void> {
  const db = await getDb();
  await db.put('identity', vault.identity, 'me');

  if (vault.friends) {
    const tx = db.transaction('friends', 'readwrite');
    await tx.store.clear();
    await Promise.all(vault.friends.map((f) => tx.store.put(f)));
    await tx.done;
  }

  if (vault.clusters && vault.clusters.length > 0) {
    const tx = db.transaction('clusters', 'readwrite');
    await tx.store.clear();
    await Promise.all(vault.clusters.map((c) => tx.store.put(c)));
    await tx.done;
  }

  if (vault.messages) {
    const tx = db.transaction('messages', 'readwrite');
    await tx.store.clear();
    await Promise.all(vault.messages.map((m) => tx.store.put(m)));
    await tx.done;
  }

  if (vault.capsules) {
    const tx = db.transaction('capsules', 'readwrite');
    await tx.store.clear();
    await Promise.all(vault.capsules.map((c) => tx.store.put(c)));
    await tx.done;
  }

  if (vault.wishes) {
    const tx = db.transaction('wishes', 'readwrite');
    await tx.store.clear();
    await Promise.all(vault.wishes.map((w) => tx.store.put(w)));
    await tx.done;
  }

  if (vault.giftOrders) {
    const tx = db.transaction('gift_orders', 'readwrite');
    await tx.store.clear();
    await Promise.all(vault.giftOrders.map((o) => tx.store.put(o)));
    await tx.done;
  }
}
