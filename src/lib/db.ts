import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { ChatMessage, DeviceIdentity, Friend, GiftOrder, TimeCapsule } from '../types';
import { getStarterCapsules, getStarterFriends, getStarterMessages } from '../data/catalog';
import { generateDeviceIdentityKey } from './crypto';

interface FriendGroveDB extends DBSchema {
  identity: {
    key: string;
    value: DeviceIdentity;
  };
  friends: {
    key: string;
    value: Friend;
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
}

let dbPromise: Promise<IDBPDatabase<FriendGroveDB>> | null = null;

function getDb(): Promise<IDBPDatabase<FriendGroveDB>> {
  if (!dbPromise) {
    dbPromise = openDB<FriendGroveDB>('friend-grove-local-v1', 1, {
      upgrade(db) {
        db.createObjectStore('identity');
        db.createObjectStore('friends', { keyPath: 'id' });
        const msgStore = db.createObjectStore('messages', { keyPath: 'id' });
        msgStore.createIndex('by-friend', 'friendId');
        db.createObjectStore('orders', { keyPath: 'id' });
        db.createObjectStore('capsules', { keyPath: 'id' });
      },
    });
  }
  return dbPromise;
}

export async function bootstrapLocalStore(): Promise<{
  identity: DeviceIdentity;
  friends: Friend[];
  messages: ChatMessage[];
  orders: GiftOrder[];
  capsules: TimeCapsule[];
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

  return { identity, friends, messages, orders, capsules };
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

export async function exportLocalVaultJson(): Promise<string> {
  const db = await getDb();
  const payload = {
    exportedAt: new Date().toISOString(),
    identity: await db.get('identity', 'me'),
    friends: await db.getAll('friends'),
    messages: await db.getAll('messages'),
    orders: await db.getAll('orders'),
    capsules: await db.getAll('capsules'),
  };
  return JSON.stringify(payload, null, 2);
}
