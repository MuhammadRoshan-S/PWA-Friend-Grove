import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { buildServer } from '../dist/app.js';
import { S3CompatibleMediaStore } from '../dist/media/s3MediaStore.js';
import { JsonFileStore } from '../dist/store/fileStore.js';

describe('Friend Grove Zero-Knowledge Node.js Backend', () => {
  let tmpDir;
  let app;
  let store;
  let roshanToken;
  let mayaToken;

  before(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fg-server-test-'));
    store = new JsonFileStore(path.join(tmpDir, 'vault-test.json'));
    const bundle = await buildServer({
      store,
      mediaStorageDir: path.join(tmpDir, 'media'),
      silent: true,
    });
    app = bundle.app;
  });

  after(async () => {
    await app.close();
    await store.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('GET /api/health returns ok status and server clock', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.storageDriver, 'json-file');
    assert.equal(body.mediaDriver, 'local');
    assert.ok(body.serverTime);
  });

  it('POST /api/auth/join creates passwordless ECDSA device sessions', async () => {
    const res1 = await app.inject({
      method: 'POST',
      url: '/api/auth/join',
      payload: {
        memberId: 'fg_roshan01',
        displayName: 'Roshan',
        dateOfBirth: '2001-05-14',
        avatarUrl: 'data:image/jpeg;base64,ROSHAN_AVATAR_V1',
        passkeyCredentialId: 'passkey_cred_roshan_001',
        publicKeyJwk: { kty: 'EC', crv: 'P-256', x: 'abc', y: 'def' },
      },
    });
    assert.equal(res1.statusCode, 200);
    roshanToken = res1.json().sessionToken;
    assert.ok(roshanToken);

    // Simulate PWA uninstall -> fresh Chrome login using only the saved Google/Apple Passkey credentialId
    const passkeyRestore = await app.inject({
      method: 'POST',
      url: '/api/auth/passkey-login',
      payload: { credentialId: 'passkey_cred_roshan_001' },
    });
    assert.equal(passkeyRestore.statusCode, 200);
    assert.equal(passkeyRestore.json().member.displayName, 'Roshan');
    assert.equal(passkeyRestore.json().member.dateOfBirth, '2001-05-14');
    assert.equal(
      passkeyRestore.json().member.avatarUrl,
      'data:image/jpeg;base64,ROSHAN_AVATAR_V1'
    );
    assert.ok(passkeyRestore.json().sessionToken);

    const res2 = await app.inject({
      method: 'POST',
      url: '/api/auth/join',
      payload: {
        memberId: 'fg_maya0002',
        displayName: 'Maya',
        dateOfBirth: '2002-09-21',
        avatarUrl: 'data:image/jpeg;base64,MAYA_AVATAR_V1',
        publicKeyJwk: { kty: 'EC', crv: 'P-256', x: 'ghi', y: 'jkl' },
      },
    });
    assert.equal(res2.statusCode, 200);
    mayaToken = res2.json().sessionToken;
    assert.ok(mayaToken);
  });

  it('Circle snapshot supports ETag/304 Not Modified and 409 Conflict guard', async () => {
    const put1 = await app.inject({
      method: 'PUT',
      url: '/api/circle/snapshot',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        encryptedPayload: 'ZW5jcnlwdGVkX2NpcmNsZV92MQ==',
        ivBase64: 'MTIzNDU2Nzg5MDEy',
      },
    });
    assert.equal(put1.statusCode, 200);
    const { etag, version } = put1.json();
    assert.equal(version, 1);
    assert.ok(etag);

    const get304 = await app.inject({
      method: 'GET',
      url: '/api/circle/me',
      headers: { Authorization: `Bearer ${roshanToken}`, 'If-None-Match': etag },
    });
    assert.equal(get304.statusCode, 304);

    const conflict = await app.inject({
      method: 'PUT',
      url: '/api/circle/snapshot',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        encryptedPayload: 'c3RhbGVfd3JpdGU=',
        ivBase64: 'MTIzNDU2Nzg5MDEy',
        expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
      },
    });
    assert.equal(conflict.statusCode, 409);
  });

  it('Circle invites (FGR) and single-use self-custody rejoin codes (RJN) enforce single-use', async () => {
    const inv = await app.inject({
      method: 'POST',
      url: '/api/invites',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: { slotIndex: 2, friendHint: 'Maya' },
    });
    assert.equal(inv.statusCode, 201);
    const { code: inviteCode } = inv.json();
    assert.match(inviteCode, /^FGR-[A-Z0-9]{6}$/);

    const redeem1 = await app.inject({
      method: 'POST',
      url: '/api/invites/redeem',
      payload: { code: inviteCode, memberId: 'fg_maya0002' },
    });
    assert.equal(redeem1.statusCode, 200);
    const redeemedBody = redeem1.json();
    assert.equal(redeemedBody.kind, 'circle_invite');
    assert.equal(redeemedBody.inviterName, 'Roshan');
    assert.equal(redeemedBody.inviterAvatarUrl, 'data:image/jpeg;base64,ROSHAN_AVATAR_V1');

    // Verify mutual connections + automatic live profile picture sync for BOTH users
    const roshanConns = await app.inject({
      method: 'GET',
      url: '/api/connections',
      headers: { Authorization: `Bearer ${roshanToken}` },
    });
    assert.equal(roshanConns.statusCode, 200);
    const mayaInRoshanCircle = roshanConns.json().connections.find((c) => c.peerId === 'fg_maya0002');
    assert.ok(mayaInRoshanCircle);
    assert.equal(mayaInRoshanCircle.slotIndex, 2);
    assert.equal(mayaInRoshanCircle.avatarUrl, 'data:image/jpeg;base64,MAYA_AVATAR_V1');

    // Roshan updates his name, dateOfBirth & profile photo -> Maya's /api/connections automatically receives ALL updates!
    await app.inject({
      method: 'POST',
      url: '/api/auth/join',
      payload: {
        memberId: 'fg_roshan01',
        displayName: 'Roshan K',
        dateOfBirth: '2000-11-28',
        avatarUrl: 'data:image/jpeg;base64,ROSHAN_AVATAR_V2',
        publicKeyJwk: { kty: 'EC', crv: 'P-256', x: 'abc', y: 'def' },
      },
    });
    const mayaConns = await app.inject({
      method: 'GET',
      url: '/api/connections',
      headers: { Authorization: `Bearer ${mayaToken}` },
    });
    assert.equal(mayaConns.statusCode, 200);
    const roshanInMayaCircle = mayaConns.json().connections.find((c) => c.peerId === 'fg_roshan01');
    assert.ok(roshanInMayaCircle);
    assert.equal(roshanInMayaCircle.displayName, 'Roshan K');
    assert.equal(roshanInMayaCircle.dateOfBirth, '2000-11-28');
    assert.equal(roshanInMayaCircle.avatarUrl, 'data:image/jpeg;base64,ROSHAN_AVATAR_V2');

    const redeem2 = await app.inject({
      method: 'POST',
      url: '/api/invites/redeem',
      payload: { code: inviteCode, memberId: 'fg_maya0002' },
    });
    assert.equal(redeem2.statusCode, 410);

    const rjn = await app.inject({
      method: 'POST',
      url: '/api/invites/rejoin',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {},
    });
    assert.equal(rjn.statusCode, 201);
    const { code: rejoinCode } = rjn.json();
    assert.match(rejoinCode, /^RJN-[A-Z0-9]{6}$/);

    const rejoinRes = await app.inject({
      method: 'POST',
      url: '/api/invites/redeem',
      payload: { code: rejoinCode },
    });
    assert.equal(rejoinRes.statusCode, 200);
    assert.equal(rejoinRes.json().kind, 'rejoin');
    assert.equal(rejoinRes.json().member.memberId, 'fg_roshan01');

    const rejoinReplay = await app.inject({
      method: 'POST',
      url: '/api/invites/redeem',
      payload: { code: rejoinCode },
    });
    assert.equal(rejoinReplay.statusCode, 410);
  });

  it('Messages track sent (1 tick) -> delivered (2 ticks) -> read (blue 2 ticks), whispers & reactions', async () => {
    const sendRes = await app.inject({
      method: 'POST',
      url: '/api/messages',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        recipientId: 'fg_maya0002',
        ciphertext: 'Y2lwaGVydGV4dF93aGlzcGVy',
        ivBase64: 'MTIzNDU2Nzg5MDEy',
        isWhisper: true,
      },
    });
    assert.equal(sendRes.statusCode, 201);
    const msg = sendRes.json().message;
    // Maya is not connected on WS -> stays at single tick ('sent')
    assert.equal(msg.deliveryStatus, 'sent');
    assert.equal(msg.isWhisper, true);
    assert.equal(msg.whisperRevealed, false);

    // Maya fetches her inbox -> message appears and auto-promotes from 'sent' to 'delivered' (NOT 'read')!
    const mayaInbox = await app.inject({
      method: 'GET',
      url: '/api/messages',
      headers: { Authorization: `Bearer ${mayaToken}` },
    });
    assert.equal(mayaInbox.statusCode, 200);
    const receivedInInbox = mayaInbox.json().messages.find((m) => m.id === msg.id);
    assert.ok(receivedInInbox);
    assert.equal(receivedInInbox.deliveryStatus, 'delivered');

    const readRes = await app.inject({
      method: 'PATCH',
      url: `/api/messages/${msg.id}/receipt`,
      headers: { Authorization: `Bearer ${mayaToken}` },
      payload: { status: 'read' },
    });
    assert.equal(readRes.statusCode, 200);
    assert.equal(readRes.json().message.deliveryStatus, 'read');

    const interactRes = await app.inject({
      method: 'PATCH',
      url: `/api/messages/${msg.id}/interact`,
      headers: { Authorization: `Bearer ${mayaToken}` },
      payload: { whisperRevealed: true, reaction: '💛' },
    });
    assert.equal(interactRes.statusCode, 200);
    assert.equal(interactRes.json().message.whisperRevealed, true);
    assert.equal(interactRes.json().message.reaction, '💛');
  });

  it('Time Capsules enforce server-clock lock and withhold future ciphertext', async () => {
    const futureDate = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    const pastDate = new Date(Date.now() - 60_000).toISOString();

    await app.inject({
      method: 'POST',
      url: '/api/capsules',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        recipientId: 'fg_maya0002',
        title: 'Future Sealed Vault',
        unlockDate: futureDate,
        encryptedPayload: 'c2VjcmV0X2Z1dHVyZQ==',
        ivBase64: 'MTIzNDU2Nzg5MDEy',
      },
    });

    await app.inject({
      method: 'POST',
      url: '/api/capsules',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        recipientId: 'fg_maya0002',
        title: 'Ready To Open Vault',
        unlockDate: pastDate,
        encryptedPayload: 'c2VjcmV0X3VubG9ja2Vk',
        ivBase64: 'MTIzNDU2Nzg5MDEy',
      },
    });

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/capsules',
      headers: { Authorization: `Bearer ${roshanToken}` },
    });
    assert.equal(listRes.statusCode, 200);
    const capsules = listRes.json().capsules;
    const futureCap = capsules.find((c) => c.title === 'Future Sealed Vault');
    const unlockedCap = capsules.find((c) => c.title === 'Ready To Open Vault');

    assert.equal(futureCap.locked, true);
    assert.equal(futureCap.encryptedPayload, null);
    assert.equal(unlockedCap.locked, false);
    assert.equal(unlockedCap.encryptedPayload, 'c2VjcmV0X3VubG9ja2Vk');
  });

  it('Encrypted media presign -> PUT ciphertext -> GET encrypted blob roundtrip', async () => {
    const presign = await app.inject({
      method: 'POST',
      url: '/v1/media/presign',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        objectKey: 'encrypted/audio/test_clip.enc',
        contentType: 'application/octet-stream',
      },
    });
    assert.equal(presign.statusCode, 200);
    const { uploadUrl, downloadUrl } = presign.json();
    const parsedUpload = new URL(uploadUrl);
    const uploadPathWithQuery = `${parsedUpload.pathname}${parsedUpload.search}`;
    const downloadPath = new URL(downloadUrl).pathname;

    const cipherBytes = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const putRes = await app.inject({
      method: 'PUT',
      url: uploadPathWithQuery,
      headers: { 'Content-Type': 'application/octet-stream' },
      payload: cipherBytes,
    });
    assert.equal(putRes.statusCode, 200);
    assert.equal(putRes.json().byteLength, cipherBytes.byteLength);

    const getRes = await app.inject({
      method: 'GET',
      url: downloadPath,
      headers: { Authorization: `Bearer ${roshanToken}` },
    });
    assert.equal(getRes.statusCode, 200);
    assert.deepEqual(getRes.rawPayload, cipherBytes);
  });

  it('3D Wish Tree voice wishes sync between sender and recipient with media reference', async () => {
    const postWish = await app.inject({
      method: 'POST',
      url: '/api/wishes',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        recipientId: 'fg_maya0002',
        recipientName: 'Maya',
        prompt: 'Happy Birthday Maya!',
        mediaObjectKey: 'encrypted/audio/test_clip.enc',
        encryptedIv: 'MTIzNDU2Nzg5MDEy',
        mediaMimeType: 'audio/mp4',
        durationSec: 12,
        slotIndex: 0,
      },
    });
    assert.equal(postWish.statusCode, 201);

    const mayaWishes = await app.inject({
      method: 'GET',
      url: '/api/wishes',
      headers: { Authorization: `Bearer ${mayaToken}` },
    });
    assert.equal(mayaWishes.statusCode, 200);
    const wish = mayaWishes.json().wishes.find((w) => w.prompt === 'Happy Birthday Maya!');
    assert.ok(wish);
    assert.equal(wish.senderName, 'Roshan K');
    assert.equal(wish.mediaObjectKey, 'encrypted/audio/test_clip.enc');
  });

  it('Media presign strictly rejects oversized videos (>200MB) and photos (>15MB) with 413', async () => {
    const oversizedVideo = await app.inject({
      method: 'POST',
      url: '/v1/media/presign',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        objectKey: 'encrypted/video/too_big.enc',
        contentType: 'application/octet-stream',
        byteLength: 250 * 1024 * 1024,
      },
    });
    assert.equal(oversizedVideo.statusCode, 413);

    const allowedVideo = await app.inject({
      method: 'POST',
      url: '/v1/media/presign',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        objectKey: 'encrypted/video/valid_clip.enc',
        contentType: 'application/octet-stream',
        byteLength: 180 * 1024 * 1024,
      },
    });
    assert.equal(allowedVideo.statusCode, 200);
    assert.equal(allowedVideo.json().maxMb, 200);

    const oversizedPhoto = await app.inject({
      method: 'POST',
      url: '/v1/media/presign',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        objectKey: 'encrypted/image/too_big.enc',
        contentType: 'application/octet-stream',
        byteLength: 25 * 1024 * 1024,
      },
    });
    assert.equal(oversizedPhoto.statusCode, 413);
  });

  it('Scheduled birthday video wishes stay hidden from recipient until scheduledFor arrives', async () => {
    const futureIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const postScheduled = await app.inject({
      method: 'POST',
      url: '/api/wishes',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        recipientId: 'fg_maya0002',
        recipientName: 'Maya',
        transcript: 'Surprise midnight birthday video!',
        mediaType: 'video',
        mediaObjectKey: 'encrypted/video/valid_clip.enc',
        mediaSizeBytes: 12_500_000,
        durationSec: 25,
        scheduledFor: futureIso,
        slotIndex: 1,
      },
    });
    assert.equal(postScheduled.statusCode, 201);
    const createdId = postScheduled.json().wish.id;

    // Sender sees their own scheduled wish immediately
    const roshanWishes = await app.inject({
      method: 'GET',
      url: '/api/wishes',
      headers: { Authorization: `Bearer ${roshanToken}` },
    });
    const senderSaw = roshanWishes.json().wishes.find((w) => w.id === createdId);
    assert.ok(senderSaw);
    assert.equal(senderSaw.mediaType, 'video');
    assert.equal(senderSaw.scheduledFor, futureIso);

    // Recipient must NOT receive the scheduled wish early
    const mayaWishes = await app.inject({
      method: 'GET',
      url: '/api/wishes',
      headers: { Authorization: `Bearer ${mayaToken}` },
    });
    const recipientSaw = mayaWishes.json().wishes.find((w) => w.id === createdId);
    assert.equal(recipientSaw, undefined);
  });

  it('DELETE /api/connections/:peerId removes friend everywhere (connections, wishes, messages)', async () => {
    const delRes = await app.inject({
      method: 'DELETE',
      url: '/api/connections/fg_maya0002',
      headers: { Authorization: `Bearer ${roshanToken}` },
    });
    assert.equal(delRes.statusCode, 200);
    assert.equal(delRes.json().ok, true);

    const [roshanConns, mayaConns, roshanWishes, mayaWishes, roshanInbox] = await Promise.all([
      app.inject({ method: 'GET', url: '/api/connections', headers: { Authorization: `Bearer ${roshanToken}` } }),
      app.inject({ method: 'GET', url: '/api/connections', headers: { Authorization: `Bearer ${mayaToken}` } }),
      app.inject({ method: 'GET', url: '/api/wishes', headers: { Authorization: `Bearer ${roshanToken}` } }),
      app.inject({ method: 'GET', url: '/api/wishes', headers: { Authorization: `Bearer ${mayaToken}` } }),
      app.inject({ method: 'GET', url: '/api/messages', headers: { Authorization: `Bearer ${roshanToken}` } }),
    ]);

    assert.equal(
      roshanConns.json().connections.some((c) => c.peerId === 'fg_maya0002'),
      false
    );
    assert.equal(
      mayaConns.json().connections.some((c) => c.peerId === 'fg_roshan01'),
      false
    );
    assert.equal(
      roshanWishes.json().wishes.some((w) => w.recipientId === 'fg_maya0002' || w.senderId === 'fg_maya0002'),
      false
    );
    assert.equal(
      mayaWishes.json().wishes.some((w) => w.recipientId === 'fg_roshan01' || w.senderId === 'fg_roshan01'),
      false
    );
    assert.equal(
      roshanInbox.json().messages.some((m) => m.recipientId === 'fg_maya0002' || m.senderId === 'fg_maya0002'),
      false
    );
  });

  it('All-India Gifting API serves 3 presets, validates PIN codes, books orders (with address & partner-call), and tracks status', async () => {
    const catalogRes = await app.inject({ method: 'GET', url: '/api/gifts/catalog' });
    assert.equal(catalogRes.statusCode, 200);
    const catalogBody = catalogRes.json();
    assert.equal(catalogBody.presets.length, 3);
    assert.equal(catalogBody.presets[1].id, 'roses-ferrero');
    assert.equal(catalogBody.presets[1].priceInr, 1299);

    const validPinRes = await app.inject({
      method: 'GET',
      url: '/api/gifts/serviceability?pincode=682001',
    });
    assert.equal(validPinRes.statusCode, 200);
    assert.equal(validPinRes.json().serviceable, true);
    assert.equal(validPinRes.json().city, 'Kochi');
    assert.equal(validPinRes.json().state, 'Kerala');

    const badPinRes = await app.inject({
      method: 'GET',
      url: '/api/gifts/serviceability?pincode=00123',
    });
    assert.equal(badPinRes.statusCode, 400);
    assert.equal(badPinRes.json().serviceable, false);

    // Reject provided address mode if address is omitted
    const missingAddrRes = await app.inject({
      method: 'POST',
      url: '/api/gifts/orders',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        presetId: 'roses-ferrero',
        recipientName: 'Maya Sharma',
        recipientPhone: '+91 98765 43210',
        deliveryDate: '2026-12-11',
        addressMode: 'provided',
      },
    });
    assert.equal(missingAddrRes.statusCode, 400);

    // Book gift WITH full delivery address + 6-digit PIN code
    const bookWithAddr = await app.inject({
      method: 'POST',
      url: '/api/gifts/orders',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        presetId: 'roses-ferrero',
        recipientFriendId: 'fg_maya0002',
        recipientName: 'Maya Sharma',
        recipientPhone: '9876543210',
        deliveryDate: '2026-12-11',
        deliverySlot: '2:00 PM – 6:00 PM',
        addressMode: 'provided',
        deliveryAddress: {
          line1: 'Flat 4B, Marine Drive Residency',
          landmark: 'Near Subhash Park',
          city: 'Kochi',
          state: 'Kerala',
          pincode: '682001',
        },
        giftNote: 'Happy Birthday Maya!',
        paymentMethod: 'upi',
      },
    });
    assert.equal(bookWithAddr.statusCode, 201);
    const addrOrder = bookWithAddr.json().order;
    assert.equal(addrOrder.amountInr, 1299);
    assert.equal(addrOrder.recipientPhone, '+91 98765 43210');
    assert.equal(addrOrder.addressMode, 'provided');
    assert.equal(addrOrder.deliveryAddress.pincode, '682001');
    assert.match(addrOrder.providerOrderId, /^FNP-DEMO-/);
    assert.equal(addrOrder.status, 'booked');

    // Book gift WITH partner-call mode (phone + date only)
    const bookPartnerCall = await app.inject({
      method: 'POST',
      url: '/api/gifts/orders',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        presetId: 'cake-hamper',
        recipientName: 'Arjun Nair',
        recipientPhone: '+91 99887 76655',
        deliveryDate: '2026-12-14',
        addressMode: 'partner_call',
        paymentMethod: 'card',
      },
    });
    assert.equal(bookPartnerCall.statusCode, 201);
    assert.equal(bookPartnerCall.json().order.addressMode, 'partner_call');
    assert.equal(bookPartnerCall.json().order.amountInr, 1799);

    // List orders & advance status
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/gifts/orders',
      headers: { Authorization: `Bearer ${roshanToken}` },
    });
    assert.equal(listRes.statusCode, 200);
    assert.equal(listRes.json().orders.length, 2);

    const statusRes = await app.inject({
      method: 'PATCH',
      url: `/api/gifts/orders/${addrOrder.id}/status`,
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: { status: 'partner_calling' },
    });
    assert.equal(statusRes.statusCode, 200);
    assert.equal(statusRes.json().order.status, 'partner_calling');

    // Reject past delivery dates
    const pastDateRes = await app.inject({
      method: 'POST',
      url: '/api/gifts/orders',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        presetId: 'truffle-box',
        recipientName: 'Past Date Check',
        recipientPhone: '09876543210',
        deliveryDate: '2020-01-01',
        addressMode: 'partner_call',
      },
    });
    assert.equal(pastDateRes.statusCode, 400);

    // Support 0-prefixed 11-digit Indian mobile numbers & idempotent client order IDs
    const zeroPrefixRes = await app.inject({
      method: 'POST',
      url: '/api/gifts/orders',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        id: 'gift_idempotent_qa_01',
        presetId: 'truffle-box',
        recipientName: 'Neha Rao',
        recipientPhone: '09876543210',
        deliveryDate: '2026-12-20',
        addressMode: 'partner_call',
      },
    });
    assert.equal(zeroPrefixRes.statusCode, 201);
    assert.equal(zeroPrefixRes.json().order.recipientPhone, '+91 98765 43210');

    const retrySameIdRes = await app.inject({
      method: 'POST',
      url: '/api/gifts/orders',
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: {
        id: 'gift_idempotent_qa_01',
        presetId: 'truffle-box',
        recipientName: 'Neha Rao',
        recipientPhone: '09876543210',
        deliveryDate: '2026-12-20',
        addressMode: 'partner_call',
      },
    });
    assert.equal(retrySameIdRes.statusCode, 200);
    assert.equal(retrySameIdRes.json().order.id, 'gift_idempotent_qa_01');

    // Delivered gift orders cannot be cancelled retroactively
    const deliverRes = await app.inject({
      method: 'PATCH',
      url: `/api/gifts/orders/${addrOrder.id}/status`,
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: { status: 'delivered' },
    });
    assert.equal(deliverRes.statusCode, 200);
    const cancelDeliveredRes = await app.inject({
      method: 'PATCH',
      url: `/api/gifts/orders/${addrOrder.id}/status`,
      headers: { Authorization: `Bearer ${roshanToken}` },
      payload: { status: 'cancelled' },
    });
    assert.equal(cancelDeliveredRes.statusCode, 400);
  });

  it('GET /api/ready verifies active database ping for AWS/GCP readiness probes', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/ready' });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.status, 'ready');
    assert.equal(body.dbOk, true);
    assert.equal(body.storageDriver, 'json-file');
    assert.equal(body.mediaDriver, 'local');
  });

  it('S3CompatibleMediaStore generates valid SigV4 direct presigned URLs for AWS S3 (with STS token) and GCP GCS', async () => {
    const awsStore = new S3CompatibleMediaStore({
      endpoint: 'https://s3.ap-south-1.amazonaws.com',
      bucket: 'friend-grove-prod-media',
      region: 'ap-south-1',
      accessKeyId: 'AKIATESTKEY123456',
      secretAccessKey: 'test-secret-access-key-0123456789',
      sessionToken: 'FwoGZXIvYXdzEBYaTESTTOKEN',
      forcePathStyle: false,
      directPresign: true,
    });
    const awsUrls = await awsStore.createDirectPresignedUrls(
      'encrypted/video/test_clip.enc',
      'application/octet-stream',
      300
    );
    assert.ok(awsUrls);
    assert.ok(
      awsUrls.uploadUrl.startsWith(
        'https://friend-grove-prod-media.s3.ap-south-1.amazonaws.com/encrypted/video/test_clip.enc?'
      )
    );
    assert.ok(awsUrls.uploadUrl.includes('X-Amz-Algorithm=AWS4-HMAC-SHA256'));
    assert.ok(awsUrls.uploadUrl.includes('X-Amz-Security-Token=FwoGZXIvYXdzEBYaTESTTOKEN'));
    assert.ok(awsUrls.uploadUrl.includes('X-Amz-Signature='));

    const gcpStore = new S3CompatibleMediaStore({
      endpoint: 'https://storage.googleapis.com',
      bucket: 'friend-grove-gcp-media',
      region: 'auto',
      accessKeyId: 'GOOG1ETESTHMACKEY',
      secretAccessKey: 'gcp-hmac-secret-0123456789',
      forcePathStyle: true,
      directPresign: true,
    });
    const gcpUrls = await gcpStore.createDirectPresignedUrls(
      'encrypted/audio/voice_wish.enc',
      'application/octet-stream',
      300
    );
    assert.ok(gcpUrls);
    assert.ok(
      gcpUrls.uploadUrl.startsWith(
        'https://storage.googleapis.com/friend-grove-gcp-media/encrypted/audio/voice_wish.enc?'
      )
    );
    assert.ok(gcpUrls.uploadUrl.includes('X-Amz-Signature='));
  });
});
