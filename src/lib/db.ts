import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { ChatMessage, ClusterGroup, DeviceIdentity, Friend, GiftOrder, TimeCapsule, VoiceWish } from '../types';
import { getStarterCapsules, getStarterFriends, getStarterMessages } from '../data/catalog';
import { getStarterWishes } from '../data/wishes';
import { generateDeviceIdentityKey } from './crypto';

export const DEFAULT_CLUSTERS: ClusterGroup[] = [
  { id: 'cluster-0', cornerIndex: 0, name: '' },
  { id: 'cluster-1', cornerIndex: 1, name: '' },
  { id: 'cluster-2', cornerIndex: 2, name: '' },
  { id: 'cluster-3', cornerIndex: 3, name: '' },
];

const LEGACY_PLACEHOLDER_NAMES = new Set(['Office', 'College', 'Family', 'Squad']);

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
  orders: {
    key: string;
    value: GiftOrder;
  };
  capsules: {
    key: string;
    value: TimeCapsule;
  };
  wishes: {
    key: string;
    value: VoiceWish;
  };
}

let dbPromise: Promise<IDBPDatabase<FriendGroveDB>> | null = null;

function getDb(): Promise<IDBPDatabase<FriendGroveDB>> {
  if (!dbPromise) {
    dbPromise = openDB<FriendGroveDB>('friend-grove-local-v1', 4, {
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
        if (!db.objectStoreNames.contains('orders')) {
          db.createObjectStore('orders', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('capsules')) {
          db.createObjectStore('capsules', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('wishes')) {
          db.createObjectStore('wishes', { keyPath: 'id' });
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
  orders: GiftOrder[];
  capsules: TimeCapsule[];
  wishes: VoiceWish[];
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
      primaryFriendId: 'alex',
      mutualVisibility: 'hidden',
      hasStarted: false,
    };
    await db.put('identity', identity, 'me');
  }

  let friends = await db.getAll('friends');
  if (friends.length === 0) {
    const starter = getStarterFriends();
    const tx = db.transaction('friends', 'readwrite');
    await Promise.all(starter.map((f) => tx.store.put(f)));
    await tx.done;
    friends = starter;
  }

  let clusters = await db.getAll('clusters');
  if (clusters.length === 0) {
    const tx = db.transaction('clusters', 'readwrite');
    await Promise.all(DEFAULT_CLUSTERS.map((c) => tx.store.put(c)));
    await tx.done;
    clusters = [...DEFAULT_CLUSTERS];
  } else {
    clusters.sort((a, b) => a.cornerIndex - b.cornerIndex);
    // Clear old pre-filled placeholder names so all 4 circles stay user-named
    let migrated = false;
    const cleaned = clusters.map((c) => {
      if (LEGACY_PLACEHOLDER_NAMES.has(c.name)) {
        migrated = true;
        return { ...c, name: '' };
      }
      return c;
    });
    if (migrated) {
      const tx = db.transaction('clusters', 'readwrite');
      await Promise.all(cleaned.map((c) => tx.store.put(c)));
      await tx.done;
      clusters = cleaned;
    }
  }

  let messages = await db.getAll('messages');
  if (messages.length === 0) {
    const starterMsgs = getStarterMessages();
    const tx = db.transaction('messages', 'readwrite');
    await Promise.all(starterMsgs.map((m) => tx.store.put(m)));
    await tx.done;
    messages = starterMsgs;
  }

  let capsules = await db.getAll('capsules');
  if (capsules.length === 0) {
    const starterCaps = getStarterCapsules();
    const tx = db.transaction('capsules', 'readwrite');
    await Promise.all(starterCaps.map((c) => tx.store.put(c)));
    await tx.done;
    capsules = starterCaps;
  }

  const orders = await db.getAll('orders');
  orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  let wishes = await db.getAll('wishes');
  if (wishes.length === 0) {
    const starterWishes = getStarterWishes(friends);
    const tx = db.transaction('wishes', 'readwrite');
    await Promise.all(starterWishes.map((w) => tx.store.put(w)));
    await tx.done;
    wishes = starterWishes;
  } else {
    wishes.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  return { identity, friends, clusters, messages, orders, capsules, wishes };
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

export async function saveMessage(msg: ChatMessage): Promise<void> {
  const db = await getDb();
  await db.put('messages', msg);
}

export async function saveOrder(order: GiftOrder): Promise<void> {
  const db = await getDb();
  await db.put('orders', order);
}

export async function saveCapsule(capsule: TimeCapsule): Promise<void> {
  const db = await getDb();
  await db.put('capsules', capsule);
}

export async function saveWish(wish: VoiceWish): Promise<void> {
  const db = await getDb();
  await db.put('wishes', wish);
}

export async function deleteWish(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('wishes', id);
}

export async function exportLocalVaultJson(): Promise<string> {
  const db = await getDb();
  const payload = {
    exportedAt: new Date().toISOString(),
    identity: await db.get('identity', 'me'),
    friends: await db.getAll('friends'),
    messages: await db.getAll('messages'),
    orders: await db.getAll('orders'),
    capsules: await db.getAll('capsules'),
    wishes: await db.getAll('wishes'),
  };
  return JSON.stringify(payload, null, 2);
}
