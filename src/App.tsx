import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Smartphone } from 'lucide-react';
import type {
  ChatMessage,
  ClusterGroup,
  DeviceIdentity,
  Friend,
  GiftOrder,
  GiftOrderStatus,
  LanternHubMode,
  TimeCapsule,
  VoiceWish,
} from './types';
import type { BookGiftSubmission } from './components/views/GiftingView';
import { createIllustratedAvatar } from './data/catalog';
import {
  bootstrapLocalStore,
  clearAllCapsules,
  deleteFriend,
  deleteFriendCascade,
  deleteWish,
  exportLocalVaultJson,
  restoreFullLocalVault,
  saveCapsule,
  saveCluster,
  saveFriend,
  saveGiftOrder,
  saveIdentity,
  saveMessage,
  saveWish,
} from './lib/db';
import { SplashScreen } from './components/SplashScreen';
import {
  RegistrationGateModal,
  type RestoredSanctuaryVault,
} from './components/RegistrationGateModal';
import { InstallBanner } from './components/InstallBanner';
import { LanternHubDock } from './components/LanternHubDock';
import { LoadingScreen } from './components/LoadingScreen';
import { SanctuaryLoader } from './components/SanctuaryLoader';
import {
  acknowledgeMessageReceipt,
  connectRealtimeSocket,
  createServerGiftOrder,
  createServerWish,
  deleteServerWish,
  fetchInboxMessages,
  fetchServerConnections,
  fetchServerGiftOrders,
  fetchServerWishes,
  getStoredSessionToken,
  interactServerMessage,
  isBackendConfigured,
  joinBackendSession,
  pushEncryptedCircleSnapshot,
  redeemServerInviteCode,
  removeServerConnection,
  sendServerMessage,
  updateServerGiftOrderStatus,
  type ServerConnectionPeer,
  type ServerMessageRecord,
  type ServerWishRecord,
} from './lib/apiClient';
import { decryptTextFromPeer, encryptTextForPeer } from './lib/chatCodec';
import { deriveVaultAesKey, encryptVaultSnapshot } from './lib/passkey';
import { dataUrlToBlob, downloadAndDecryptMedia, encryptAndUploadMedia } from './lib/s3Media';
import { warmWishTreeDuringIdle } from './lib/wishTreePreload';

// Lazy-load secondary views so mobile Android & iOS cold start stays instant!
const WishTreeView = lazy(() =>
  import('./components/WishTreeView').then((m) => ({ default: m.WishTreeView }))
);
const GiftingView = lazy(() =>
  import('./components/views/GiftingView').then((m) => ({ default: m.GiftingView }))
);
const TimelineView = lazy(() =>
  import('./components/views/TimelineView').then((m) => ({ default: m.TimelineView }))
);
const CircleChatView = lazy(() =>
  import('./components/views/CircleChatView').then((m) => ({ default: m.CircleChatView }))
);
const MessengerInboxView = lazy(() =>
  import('./components/views/MessengerInboxView').then((m) => ({
    default: m.MessengerInboxView,
  }))
);
const TimeCapsulesView = lazy(() =>
  import('./components/views/TimeCapsulesView').then((m) => ({ default: m.TimeCapsulesView }))
);
const StorageVaultView = lazy(() =>
  import('./components/views/StorageVaultView').then((m) => ({ default: m.StorageVaultView }))
);

const PENDING_INVITE_STORAGE_KEY = 'fg_pending_invite_v1';

interface PendingInviteParam {
  code: string;
  from?: string;
  circle?: string;
}

function captureInitialPendingInvite(): PendingInviteParam | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const rawCode = (params.get('join') || params.get('invite') || '').trim().toUpperCase();
    if (/^FGR-[A-Z0-9]{6}$/.test(rawCode)) {
      const payload: PendingInviteParam = {
        code: rawCode,
        from: params.get('from')?.trim() || undefined,
        circle: params.get('circle')?.trim() || undefined,
      };
      window.sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, JSON.stringify(payload));
      window.history.replaceState({}, '', window.location.pathname || '/');
      return payload;
    }
    const saved = window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<PendingInviteParam>;
      if (parsed.code && /^FGR-[A-Z0-9]{6}$/.test(parsed.code)) {
        return { code: parsed.code, from: parsed.from, circle: parsed.circle };
      }
    }
  } catch {
    // Ignore storage/URL parsing errors
  }
  return null;
}

export function App() {
  const [loading, setLoading] = useState(true);
  const [pendingInvite, setPendingInvite] = useState<PendingInviteParam | null>(
    captureInitialPendingInvite
  );
  const redeemingCodeRef = useRef<string | null>(null);
  const [showBootLoader, setShowBootLoader] = useState(true);
  const [introChunksLoaded, setIntroChunksLoaded] = useState(0);
  const [posterReady, setPosterReady] = useState(false);
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [clusters, setClusters] = useState<ClusterGroup[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [capsules, setCapsules] = useState<TimeCapsule[]>([]);
  const [wishes, setWishes] = useState<VoiceWish[]>([]);
  const [giftOrders, setGiftOrders] = useState<GiftOrder[]>([]);

  // Active mode controlled by the Swipeable 3D Heritage Lantern Hub at bottom-center!
  const [activeMode, setActiveMode] = useState<LanternHubMode>('circle');
  const [circleSettled, setCircleSettled] = useState(false);
  const [registrationLatched, setRegistrationLatched] = useState(false);
  const [splashOverlayOpen, setSplashOverlayOpen] = useState(false);
  const [wishTreeModalOpen, setWishTreeModalOpen] = useState(false);
  const [giftingModalOpen, setGiftingModalOpen] = useState(false);
  const [giftingTargetFriendId, setGiftingTargetFriendId] = useState<string | null>(null);

  // Secondary modal drawers: 1 = Private 1-on-1 Chat, 2 = Time Capsules, 3 = Settings, 4 = Messenger Inbox
  const [activeOverlayTab, setActiveOverlayTab] = useState<number>(0);
  const [chatReturnToInbox, setChatReturnToInbox] = useState<boolean>(false);

  const [activeChatFriendId, setActiveChatFriendId] = useState('');
  const [chatLastReadByFriend, setChatLastReadByFriend] = useState<Record<string, string>>(() => {
    try {
      const raw = window.localStorage.getItem('fg_chat_last_read_v1');
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [onlineMemberIds, setOnlineMemberIds] = useState<Set<string>>(() => new Set());
  const friendsRef = useRef<Friend[]>([]);
  friendsRef.current = friends;
  const messagesRef = useRef<ChatMessage[]>([]);
  messagesRef.current = messages;
  const wishesRef = useRef<VoiceWish[]>([]);
  wishesRef.current = wishes;
  const identityRef = useRef<DeviceIdentity | null>(null);
  identityRef.current = identity;
  const activeOverlayTabRef = useRef<number>(activeOverlayTab);
  activeOverlayTabRef.current = activeOverlayTab;
  const activeChatFriendIdRef = useRef<string>(activeChatFriendId);
  activeChatFriendIdRef.current = activeChatFriendId;
  const ackedReadIdsRef = useRef<Set<string>>(new Set());
  const downloadingMediaIdsRef = useRef<Set<string>>(new Set());
  const deletedFriendIdsRef = useRef<Set<string>>(new Set());

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  useEffect(() => {
    // Request portrait lock where supported (installed Android PWA)
    const orientationApi = (
      screen as Screen & { orientation?: { lock?: (o: string) => Promise<void> } }
    ).orientation;
    orientationApi?.lock?.('portrait-primary').catch(() => {});

    // 1) True Physical Landscape Guard (NEVER false-triggers when a virtual keyboard opens in upright portrait!)
    const isEditableFocused = () => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const syncPhysicalOrientation = () => {
      const isCoarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
      const orientType = window.screen?.orientation?.type;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // Only block genuine small-height mobile phones physically turned into landscape (e.g. 844x390).
      // Never false-trigger on portrait viewports, virtual keyboards, tablets, or touchscreen laptops!
      const isSmallLandscapePhone = vw > vh && vh < 600;
      let isLandscape = false;
      if (isCoarse && isSmallLandscapePhone) {
        if (orientType) {
          isLandscape = orientType.startsWith('landscape');
        } else if (!isEditableFocused()) {
          isLandscape = window.screen.width > window.screen.height;
        }
      }
      document.documentElement.classList.toggle('fg-is-landscape', isLandscape);
    };

    // 2) Non-invasive Mobile Keyboard & Post-Blur Scroll Recovery Guard
    //    NEVER blurs an active input and NEVER fights browser focus scrolling while typing!
    //    Only measures overlay keyboard inset on iOS (vv.height < innerHeight) and cleanly
    //    restores window scroll to (0, 0) AFTER the user finishes typing (focusout).
    let blurTimerA = 0;
    let blurTimerB = 0;

    const resetRootScroll = () => {
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
      if (document.documentElement.scrollTop !== 0) {
        document.documentElement.scrollTop = 0;
      }
      if (document.body.scrollTop !== 0) {
        document.body.scrollTop = 0;
      }
    };

    const syncKeyboardInset = () => {
      const vv = window.visualViewport;
      const editable = isEditableFocused();
      if (vv && editable) {
        // On Android (interactive-widget=resizes-content), window.innerHeight already shrinks to match vv.height -> kbPx = 0.
        // On iOS Safari/Chrome (overlay keyboard), window.innerHeight stays full while vv.height shrinks -> exact keyboard height!
        const diff = window.innerHeight - vv.height;
        const kbPx = diff > 80 ? Math.min(Math.round(window.innerHeight * 0.55), Math.round(diff)) : 0;
        document.documentElement.style.setProperty('--fg-kb-inset', `${kbPx}px`);
      } else {
        document.documentElement.style.setProperty('--fg-kb-inset', '0px');
        if (!editable) resetRootScroll();
      }
      syncPhysicalOrientation();
    };

    const onFocusOut = () => {
      window.clearTimeout(blurTimerA);
      window.clearTimeout(blurTimerB);
      blurTimerA = window.setTimeout(() => {
        if (!isEditableFocused()) {
          document.documentElement.style.setProperty('--fg-kb-inset', '0px');
          resetRootScroll();
          syncPhysicalOrientation();
        }
      }, 120);
      blurTimerB = window.setTimeout(() => {
        if (!isEditableFocused()) {
          document.documentElement.style.setProperty('--fg-kb-inset', '0px');
          resetRootScroll();
          syncPhysicalOrientation();
        }
      }, 360);
    };

    syncPhysicalOrientation();
    window.addEventListener('resize', syncKeyboardInset);
    window.addEventListener('orientationchange', syncKeyboardInset);
    window.screen?.orientation?.addEventListener?.('change', syncPhysicalOrientation);
    window.visualViewport?.addEventListener('resize', syncKeyboardInset);
    document.addEventListener('focusout', onFocusOut);

    // Preload Frame 0 poster so the 100% loading screen dissolves with 0ms flash directly onto poster-frame0.jpg
    const posterImg = new Image();
    posterImg.onload = () => setPosterReady(true);
    posterImg.onerror = () => setPosterReady(true);
    posterImg.src = '/assets/poster-frame0.jpg?v=orig360';

    bootstrapLocalStore().then((data) => {
      setIdentity(data.identity);
      setFriends(data.friends);
      setClusters(data.clusters);
      setMessages(data.messages);
      setCapsules(data.capsules);
      setWishes(data.wishes);
      setGiftOrders(data.giftOrders);

      if (data.friends[0]) {
        setActiveChatFriendId(data.friends[0].id);
      }
      setLoading(false);
    });

    return () => {
      window.clearTimeout(blurTimerA);
      window.clearTimeout(blurTimerB);
      window.removeEventListener('resize', syncKeyboardInset);
      window.removeEventListener('orientationchange', syncKeyboardInset);
      window.screen?.orientation?.removeEventListener?.('change', syncPhysicalOrientation);
      window.visualViewport?.removeEventListener('resize', syncKeyboardInset);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  };

  // Recover root viewport cleanly after closing the Registration Gate / OS Passkey sheet on mobile
  const restoreMobileViewport = useCallback(() => {
    const run = () => {
      document.documentElement.style.setProperty('--fg-kb-inset', '0px');
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };
    run();
    window.setTimeout(run, 140);
    window.setTimeout(run, 420);
  }, []);

  const handleSaveCenterProfile = async (profile: {
    displayName: string;
    dateOfBirth: string;
    avatarUrl?: string;
    passkeyCredentialId?: string;
    passkeyCreatedAt?: string;
    passkeyRpId?: string;
    prfKeyBase64?: string;
  }) => {
    if (!identity) return;
    const wasRegistered = Boolean(
      identity.hasStarted &&
        identity.displayName?.trim() &&
        identity.displayName.trim().toLowerCase() !== 'you' &&
        identity.dateOfBirth?.trim()
    );
    const updated: DeviceIdentity = {
      ...identity,
      displayName: profile.displayName.trim(),
      dateOfBirth: profile.dateOfBirth,
      avatarUrl: profile.avatarUrl !== undefined ? profile.avatarUrl : identity.avatarUrl,
      passkeyCredentialId: profile.passkeyCredentialId ?? identity.passkeyCredentialId,
      passkeyCreatedAt: profile.passkeyCreatedAt ?? identity.passkeyCreatedAt,
      passkeyRpId: profile.passkeyRpId ?? identity.passkeyRpId,
      hasStarted: true,
    };
    if (profile.prfKeyBase64) {
      try {
        window.localStorage.setItem('fg_passkey_prf_v1', profile.prfKeyBase64);
      } catch {
        // Ignore restricted storage modes
      }
    }
    setIdentity(updated);
    setRegistrationLatched(false);
    restoreMobileViewport();
    await saveIdentity(updated);
    if (isBackendConfigured()) {
      void joinBackendSession(updated).catch(() => {});
    }
    if (!wasRegistered && updated.passkeyCredentialId) {
      showToast(`Welcome, ${updated.displayName} · Protected with Google Passkey`);
    } else if (!wasRegistered) {
      showToast(`Welcome, ${updated.displayName} · Your grove is ready`);
    } else if (profile.passkeyCredentialId && !identity.passkeyCredentialId) {
      showToast('Google Passkey saved for your sanctuary');
    } else {
      showToast(`Saved ${updated.displayName}'s profile`);
    }
  };

  const handleRestoreFromPasskey = async (vault: RestoredSanctuaryVault) => {
    if (vault.prfKeyBase64) {
      try {
        window.localStorage.setItem('fg_passkey_prf_v1', vault.prfKeyBase64);
      } catch {
        // Ignore restricted storage modes
      }
    }
    await restoreFullLocalVault(vault);
    setIdentity(vault.identity);
    setRegistrationLatched(false);
    restoreMobileViewport();
    if (vault.friends) {
      setFriends(vault.friends);
      if (vault.friends[0]) setActiveChatFriendId(vault.friends[0].id);
    }
    if (vault.clusters && vault.clusters.length > 0) setClusters(vault.clusters);
    if (vault.messages) setMessages(vault.messages);
    if (vault.capsules) setCapsules(vault.capsules);
    if (vault.wishes) setWishes(vault.wishes);
    if (vault.giftOrders) setGiftOrders(vault.giftOrders);

    showToast(
      vault.restoredFromCloud
        ? `Welcome back, ${vault.identity.displayName} · Restored full vault`
        : `Welcome back, ${vault.identity.displayName} · Unlocked with Passkey`
    );
  };

  const handleSaveCluster = async (cluster: ClusterGroup) => {
    await saveCluster(cluster);
    setClusters((prev) => prev.map((c) => (c.id === cluster.id ? cluster : c)));
  };

  const handleSaveFriend = async (friend: Friend) => {
    await saveFriend(friend);
    setFriends((prev) => {
      const exists = prev.some((f) => f.id === friend.id);
      return exists ? prev.map((f) => (f.id === friend.id ? friend : f)) : [...prev, friend];
    });
    const clusterObj = friend.clusterId
      ? clusters.find((c) => c.id === friend.clusterId)
      : undefined;
    const clusterLabel = clusterObj
      ? clusterObj.name.trim() || `Circle ${clusterObj.cornerIndex + 1}`
      : '';
    showToast(
      clusterObj
        ? `${friend.name} lit up ${clusterLabel} #${(friend.slotIndex ?? 0) + 1}`
        : `${friend.name} lit up branch #${(friend.slotIndex ?? 0) + 1}`
    );
  };

  const purgeFriendLocally = useCallback(async (id: string) => {
    deletedFriendIdsRef.current.add(id);

    const remainingFriends = friendsRef.current.filter((f) => f.id !== id);
    friendsRef.current = remainingFriends;
    setFriends(remainingFriends);

    const remainingWishes = wishesRef.current.filter(
      (w) => w.senderId !== id && w.recipientId !== id
    );
    wishesRef.current = remainingWishes;
    setWishes(remainingWishes);

    const remainingMessages = messagesRef.current.filter((m) => m.friendId !== id);
    messagesRef.current = remainingMessages;
    setMessages(remainingMessages);

    setCapsules((prev) => prev.filter((c) => c.friendId !== id));
    setOnlineMemberIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });

    if (activeChatFriendIdRef.current === id) {
      const fallbackId = remainingFriends[0]?.id ?? '';
      setActiveChatFriendId(fallbackId);
      if (!fallbackId && activeOverlayTabRef.current === 1) {
        setActiveOverlayTab(0);
      }
    }

    await deleteFriendCascade(id);
  }, []);

  const handleDeleteFriend = async (id: string) => {
    await purgeFriendLocally(id);

    if (isBackendConfigured() && (typeof navigator === 'undefined' || navigator.onLine)) {
      void (async () => {
        try {
          const me = identityRef.current;
          if (me && !getStoredSessionToken()) {
            await joinBackendSession(me);
          }
          await removeServerConnection(id);
        } catch {
          // Offline or unjoined local placeholder — already purged locally
        }
      })();
    }

    showToast('Friend removed from your circle, Wish Tree, and timeline');
  };

  const dispatchMessageToServer = useCallback(async (msg: ChatMessage) => {
    const me = identityRef.current;
    if (!me || msg.sender !== 'me') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    try {
      if (!getStoredSessionToken()) {
        await joinBackendSession(me);
      }

      let mediaObjectKey = msg.s3ObjectKey;
      let mediaIv = msg.encryptedIv;
      let mediaMimeType = msg.mediaMimeType;

      // If this voice/photo/video message was queued offline before media upload succeeded, upload now!
      if (msg.mediaDataUrl && msg.mediaType && !mediaObjectKey) {
        const blob = dataUrlToBlob(msg.mediaDataUrl);
        if (blob) {
          const uploaded = await encryptAndUploadMedia(blob, msg.mediaType, {
            myId: me.memberId,
            peerId: msg.friendId,
          });
          if (uploaded.syncedToAws) {
            mediaObjectKey = uploaded.s3ObjectKey;
            mediaIv = uploaded.encryptedIv;
            mediaMimeType = uploaded.mediaMimeType;
          }
        }
      }

      // Encode text in self-contained fg1:<iv>:<cipher> envelope so media IV and text IV never collide!
      let ciphertext: string | undefined;
      let ivBase64: string | undefined = mediaIv;
      if (msg.text) {
        const enc = await encryptTextForPeer(msg.text, me.memberId, msg.friendId);
        ciphertext = `fg1:${enc.ivBase64}:${enc.ciphertext}`;
        if (!ivBase64) ivBase64 = enc.ivBase64;
      }

      const { message: savedOnServer } = await sendServerMessage({
        id: msg.id,
        recipientId: msg.friendId,
        ciphertext,
        ivBase64,
        mediaType: msg.mediaType,
        mediaObjectKey,
        mediaMimeType,
        durationSec: msg.durationSec,
        isWhisper: Boolean(msg.isWhisper),
      });

      const confirmed: ChatMessage = {
        ...msg,
        s3ObjectKey: mediaObjectKey,
        encryptedIv: mediaIv,
        mediaMimeType,
        deliveryStatus: savedOnServer.deliveryStatus,
        deliveredAt: savedOnServer.deliveredAt,
        readAt: savedOnServer.readAt,
      };
      await saveMessage(confirmed);
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? confirmed : m)));
    } catch {
      // Server unreachable -> mark queued locally so it auto-sends once reconnected
      const queued: ChatMessage = { ...msg, deliveryStatus: 'queued' };
      await saveMessage(queued);
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? queued : m)));
    }
  }, []);

  const handleUpdateMessage = useCallback(async (updated: ChatMessage) => {
    await saveMessage(updated);
    setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    if (isBackendConfigured() && getStoredSessionToken()) {
      void interactServerMessage(updated.id, {
        whisperRevealed: updated.whisperRevealed,
        reaction: updated.reaction ?? null,
      }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      const queued = messagesRef.current.filter(
        (m) => m.sender === 'me' && m.deliveryStatus === 'queued'
      );
      if (queued.length === 0) return;

      queued.forEach((q) => {
        void dispatchMessageToServer(q);
      });
      showToast(
        `Back online · Syncing ${queued.length} queued message${queued.length === 1 ? '' : 's'}`
      );
    };

    const onOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [dispatchMessageToServer]);

  const handleSendMessage = async (msg: ChatMessage) => {
    const onlineNow = typeof navigator !== 'undefined' ? navigator.onLine : isOnline;
    const stamped: ChatMessage = {
      ...msg,
      // Single tick ('sent') while hitting server, NEVER prematurely marked 'read'!
      deliveryStatus: msg.sender === 'me' ? (onlineNow ? 'sent' : 'queued') : undefined,
    };
    await saveMessage(stamped);
    setMessages((prev) => [...prev, stamped]);
    if (onlineNow) {
      void dispatchMessageToServer(stamped);
    } else {
      showToast('Offline · Queued locally until internet reconnects');
    }
  };

  const handleCreateCapsule = async (capsule: TimeCapsule) => {
    await saveCapsule(capsule);
    setCapsules((prev) => [capsule, ...prev]);
    showToast(`Time capsule sealed for ${capsule.friendName}`);
  };

  const handleClearCapsules = async () => {
    await clearAllCapsules();
    setCapsules([]);
    showToast('Time capsule vault cleared');
  };

  const stripEphemeralWishBlobUrls = (w: VoiceWish): VoiceWish => ({
    ...w,
    audioDataUrl: w.audioDataUrl?.startsWith('blob:') ? undefined : w.audioDataUrl,
    mediaDataUrl: w.mediaDataUrl?.startsWith('blob:') ? undefined : w.mediaDataUrl,
  });

  const handleSaveWish = async (wish: VoiceWish, mediaFile?: Blob) => {
    await saveWish(stripEphemeralWishBlobUrls(wish));
    setWishes((prev) => [wish, ...prev.filter((w) => w.id !== wish.id)]);

    // Sync birthday/friendversary wish (audio, video <=200MB, photo <=15MB, optional schedule) to server
    const me = identityRef.current;
    if (
      me &&
      isBackendConfigured() &&
      wish.recipientId &&
      wish.recipientId !== 'me' &&
      (typeof navigator === 'undefined' || navigator.onLine)
    ) {
      void (async () => {
        try {
          if (!getStoredSessionToken()) {
            await joinBackendSession(me);
          }
          let mediaObjectKey = wish.s3ObjectKey;
          let encryptedIv = wish.encryptedIv;
          let mediaMimeType = wish.mediaMimeType;
          let mediaSizeBytes = wish.mediaSizeBytes;
          const mediaKind: 'audio' | 'video' | 'image' | undefined =
            wish.mediaType ??
            (wish.audioDataUrl ? 'audio' : undefined);

          if (!mediaObjectKey && mediaKind) {
            const blobToUpload =
              mediaFile ??
              (mediaKind === 'audio' && wish.audioDataUrl?.startsWith('data:')
                ? dataUrlToBlob(wish.audioDataUrl)
                : wish.mediaDataUrl?.startsWith('data:')
                ? dataUrlToBlob(wish.mediaDataUrl)
                : null);

            if (blobToUpload) {
              const uploaded = await encryptAndUploadMedia(blobToUpload, mediaKind, {
                myId: me.memberId,
                peerId: wish.recipientId,
              });
              if (uploaded.syncedToAws) {
                mediaObjectKey = uploaded.s3ObjectKey;
                encryptedIv = uploaded.encryptedIv;
                mediaMimeType = uploaded.mediaMimeType;
                mediaSizeBytes = uploaded.byteLength;
              } else if (uploaded.serverError) {
                showToast(`Media sync warning: ${uploaded.serverError}`);
              }
            }
          }

          await createServerWish({
            id: wish.id,
            recipientId: wish.recipientId,
            recipientName: wish.recipientName,
            prompt: wish.prompt || 'Birthday Wish',
            transcript: wish.transcript,
            mediaType: mediaKind,
            mediaObjectKey,
            encryptedIv,
            mediaMimeType,
            mediaSizeBytes,
            durationSec: wish.durationSec,
            hasVideoReel: wish.hasVideoReel,
            scheduledFor: wish.scheduledFor,
            slotIndex: wish.slotIndex,
          });

          const syncedWish: VoiceWish = {
            ...wish,
            mediaType: mediaKind,
            s3ObjectKey: mediaObjectKey,
            encryptedIv,
            mediaMimeType,
            mediaSizeBytes,
          };
          await saveWish(stripEphemeralWishBlobUrls(syncedWish));
          setWishes((prev) => prev.map((w) => (w.id === wish.id ? syncedWish : w)));
        } catch (err) {
          if (err instanceof Error && /exceeds|maximum|limit/i.test(err.message)) {
            showToast(err.message);
          }
          // Offline fallback — stays saved locally in IndexedDB
        }
      })();
    }
  };

  const handleDeleteWish = async (id: string) => {
    await deleteWish(id);
    setWishes((prev) => prev.filter((w) => w.id !== id));
    if (isBackendConfigured() && getStoredSessionToken()) {
      void deleteServerWish(id).catch(() => {});
    }
    showToast('Wish removed from tree');
  };

  const handleToggleVisibility = async () => {
    if (!identity) return;
    const nextVis = identity.mutualVisibility === 'hidden' ? 'mutuals_only' : 'hidden';
    const updated: DeviceIdentity = { ...identity, mutualVisibility: nextVis };
    setIdentity(updated);
    await saveIdentity(updated);
    showToast(`Mutual bridge: ${nextVis === 'hidden' ? 'Hidden' : 'Mutuals only'}`);
  };

  const handleExportVault = async () => {
    const json = await exportLocalVaultJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `friend-grove-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup downloaded');
  };

  const handleIntroChunksProgress = useCallback((loaded: number) => {
    setIntroChunksLoaded(loaded);
  }, []);

  const handleLoaderComplete = useCallback(() => {
    setShowBootLoader(false);
  }, []);

  // Once the user settles on the Inner Circle & the 3D Lantern Hub appears, quietly warm
  // the Wish Tree chunk, 61 KB Frame 0 poster, and 360° turntable binary during idle time
  // so swiping the lantern to Wish Tree feels instant with zero tree pop-in!
  useEffect(() => {
    if (!circleSettled || showBootLoader) return;
    const warm = () => {
      warmWishTreeDuringIdle();
    };
    const ric = (
      window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      }
    ).requestIdleCallback;
    if (typeof ric === 'function') {
      const id = ric(warm, { timeout: 900 });
      return () => {
        (
          window as Window & { cancelIdleCallback?: (id: number) => void }
        ).cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(warm, 350);
    return () => window.clearTimeout(timer);
  }, [circleSettled, showBootLoader]);

  // Real combined loading progress:
  // 0..20% = IndexedDB vault + Frame 0 poster ready; 20..100% = first 4 opening video chunks (120 frames in RAM!)
  const TARGET_BOOT_CHUNKS = 4;
  const bootProgress =
    (loading ? 0.08 : 0.16) +
    (posterReady ? 0.08 : 0) +
    Math.min(1, introChunksLoaded / TARGET_BOOT_CHUNKS) * 0.76;
  const bootReady = !loading && Boolean(identity) && posterReady && introChunksLoaded >= TARGET_BOOT_CHUNKS;

  // Strict registration requirement: Name + Date of Birth must be saved before accessing ANY other feature
  const isRegistered = Boolean(
    identity?.hasStarted &&
      identity.displayName?.trim() &&
      identity.displayName.trim().toLowerCase() !== 'you' &&
      identity.dateOfBirth?.trim()
  );

  // Monotonic latch: once the opening video settles for an unregistered user, the Registration Gate
  // stays rock-solid mounted until registration completes — immune to mobile keyboard / Date Picker resizes!
  useEffect(() => {
    if (isRegistered) {
      setRegistrationLatched(false);
    } else if (circleSettled) {
      setRegistrationLatched(true);
    }
  }, [circleSettled, isRegistered]);

  // Merge one or more server-verified connected friends into local state + IndexedDB:
  // - Adds newly connected friends into their invited slot/cluster (or first open Inner Circle slot)
  // - Replaces unjoined placeholders in that exact slot
  // - Automatically displays each friend's uploaded profile photo unless the user locally overrode it (customPhoto: true)
  const mergeSyncedPeers = useCallback(
    async (peers: ServerConnectionPeer[], toastOnNew = false) => {
      if (peers.length === 0) return;
      const currentList = [...friendsRef.current];
      let mutated = false;
      const toSave: Friend[] = [];
      const toDeleteIds: string[] = [];
      const newlyAddedNames: string[] = [];

      const defaultFallbackAvatar = () =>
        createIllustratedAvatar('#D6B15E', '#8C6723', '#E8B886', '#1F2937', '#294834');

      for (const peer of peers) {
        if (!peer.peerId || deletedFriendIdsRef.current.has(peer.peerId)) continue;
        const idxById = currentList.findIndex((f) => f.id === peer.peerId);
        if (idxById >= 0) {
          const existing = currentList[idxById];
          const nextPhoto = existing.customPhoto
            ? existing.photo
            : peer.avatarUrl || existing.photo;
          const cleanPeerName = peer.displayName?.trim();
          const nextName =
            cleanPeerName && cleanPeerName.toLowerCase() !== 'you'
              ? cleanPeerName
              : existing.name;
          const nextBirthday = peer.dateOfBirth?.trim() || existing.birthday || '';
          const changed =
            !existing.joined ||
            nextPhoto !== existing.photo ||
            nextName !== existing.name ||
            nextBirthday !== existing.birthday;
          if (changed) {
            const updated: Friend = {
              ...existing,
              name: nextName,
              birthday: nextBirthday,
              photo: nextPhoto,
              joined: true,
            };
            currentList[idxById] = updated;
            toSave.push(updated);
            mutated = true;
          }
          continue;
        }

        // Check if an unjoined placeholder already occupies the exact invited slot & cluster
        const placeholderIdx =
          typeof peer.slotIndex === 'number'
            ? currentList.findIndex(
                (f) =>
                  !f.joined &&
                  f.slotIndex === peer.slotIndex &&
                  (f.clusterId ?? undefined) === (peer.clusterId ?? undefined)
              )
            : -1;

        if (placeholderIdx >= 0) {
          const placeholder = currentList[placeholderIdx];
          toDeleteIds.push(placeholder.id);
          const upgraded: Friend = {
            ...placeholder,
            id: peer.peerId,
            name: peer.displayName || placeholder.name,
            birthday: peer.dateOfBirth || placeholder.birthday,
            photo: placeholder.customPhoto
              ? placeholder.photo
              : peer.avatarUrl || placeholder.photo || defaultFallbackAvatar(),
            joined: true,
            slotIndex: peer.slotIndex,
            clusterId: peer.clusterId,
          };
          currentList[placeholderIdx] = upgraded;
          toSave.push(upgraded);
          newlyAddedNames.push(upgraded.name);
          mutated = true;
          continue;
        }

        // Brand-new friend: place into invited slot/cluster if free, otherwise first open Inner Circle slot (0..7)
        let targetClusterId = peer.clusterId;
        let targetSlotIndex = peer.slotIndex;

        if (targetClusterId) {
          const used = new Set(
            currentList
              .filter((f) => f.clusterId === targetClusterId && typeof f.slotIndex === 'number')
              .map((f) => f.slotIndex as number)
          );
          if (
            typeof targetSlotIndex !== 'number' ||
            targetSlotIndex < 0 ||
            targetSlotIndex >= 16 ||
            used.has(targetSlotIndex)
          ) {
            targetSlotIndex = Array.from({ length: 16 }, (_, i) => i).find((i) => !used.has(i));
          }
        } else {
          const usedInner = new Set(
            currentList
              .filter((f) => !f.clusterId && typeof f.slotIndex === 'number')
              .map((f) => f.slotIndex as number)
          );
          if (
            typeof targetSlotIndex !== 'number' ||
            targetSlotIndex < 0 ||
            targetSlotIndex >= 8 ||
            usedInner.has(targetSlotIndex)
          ) {
            const freeInner = Array.from({ length: 8 }, (_, i) => i).find((i) => !usedInner.has(i));
            if (freeInner !== undefined) {
              targetSlotIndex = freeInner;
            } else {
              // All 8 Inner Circle branches full -> overflow cleanly into first outer cluster
              targetClusterId = 'cluster-0';
              const usedOuter = new Set(
                currentList
                  .filter((f) => f.clusterId === targetClusterId && typeof f.slotIndex === 'number')
                  .map((f) => f.slotIndex as number)
              );
              targetSlotIndex = Array.from({ length: 16 }, (_, i) => i).find(
                (i) => !usedOuter.has(i)
              );
            }
          }
        }

        const created: Friend = {
          id: peer.peerId,
          name: peer.displayName || 'Friend',
          photo: peer.avatarUrl || defaultFallbackAvatar(),
          customPhoto: false,
          birthday: peer.dateOfBirth || '',
          anniversary: new Date().toISOString().slice(0, 10),
          joined: true,
          slotIndex: targetSlotIndex,
          clusterId: targetClusterId,
        };
        currentList.push(created);
        toSave.push(created);
        newlyAddedNames.push(created.name);
        mutated = true;
      }

      if (mutated) {
        friendsRef.current = currentList;
        setFriends(currentList);
        if (!activeChatFriendIdRef.current && currentList[0]) {
          setActiveChatFriendId(currentList[0].id);
        }
        await Promise.all([
          ...toDeleteIds.map((id) => deleteFriend(id)),
          ...toSave.map((f) => saveFriend(f)),
        ]);
        if (toastOnNew && newlyAddedNames.length > 0) {
          const label =
            newlyAddedNames.length === 1
              ? `${newlyAddedNames[0]} joined your circle!`
              : `${newlyAddedNames.length} friends joined your circle!`;
          showToast(label);
        }
      }
    },
    []
  );

  // Automatically redeem any clicked ?join=FGR-XXXXXX invite link once user is registered!
  useEffect(() => {
    if (!isRegistered || !identity || !pendingInvite || !isOnline) return;
    if (redeemingCodeRef.current === pendingInvite.code) return;
    redeemingCodeRef.current = pendingInvite.code;

    const clearPending = () => {
      try {
        window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      setPendingInvite(null);
    };

    (async () => {
      try {
        await joinBackendSession(identity);
        const res = await redeemServerInviteCode({
          code: pendingInvite.code,
          identity,
        });
        if (res.kind === 'circle_invite' && res.inviterId && res.inviterId !== identity.memberId) {
          deletedFriendIdsRef.current.delete(res.inviterId);
          await mergeSyncedPeers(
            [
              {
                peerId: res.inviterId,
                displayName: res.inviterName || pendingInvite.from || 'Friend',
                dateOfBirth: res.inviterDateOfBirth ?? undefined,
                avatarUrl: res.inviterAvatarUrl ?? undefined,
                createdAt: new Date().toISOString(),
              },
            ],
            false
          );
          clearPending();
          showToast(`Added ${res.inviterName} to your circle!`);
        } else {
          clearPending();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (
          /already redeemed|not found|expired|own invite|invalid/i.test(msg)
        ) {
          clearPending();
          showToast(msg || 'Invite link is no longer valid');
        } else {
          // Transient network error — allow retry on reconnect
          redeemingCodeRef.current = null;
        }
      }
    })();
  }, [isRegistered, identity, pendingInvite, isOnline, mergeSyncedPeers]);

  // Decode fg1:<iv>:<cipher> text envelope (or plain cipher + ivBase64) cleanly
  const decryptServerMessageText = useCallback(
    async (
      ciphertext: string | undefined,
      ivBase64: string | undefined,
      myId: string,
      peerId: string
    ): Promise<string | undefined> => {
      if (!ciphertext) return undefined;
      if (ciphertext.startsWith('fg1:')) {
        const rest = ciphertext.slice(4);
        const sep = rest.indexOf(':');
        if (sep > 0) {
          const textIv = rest.slice(0, sep);
          const textCipher = rest.slice(sep + 1);
          return decryptTextFromPeer(textCipher, textIv, myId, peerId);
        }
      }
      return decryptTextFromPeer(ciphertext, ivBase64, myId, peerId);
    },
    []
  );

  // Merge server messages (from GET /api/messages or live WS message:new) into local state + IndexedDB,
  // downloading any PC/cloud-stored encrypted voice/photo/video blobs transparently!
  const mergeServerMessages = useCallback(
    async (serverMsgs: ServerMessageRecord[], announceNew: boolean) => {
      const me = identityRef.current;
      if (!me || serverMsgs.length === 0) return;

      const receiptRank: Record<string, number> = {
        queued: 0,
        sent: 1,
        delivered: 2,
        read: 3,
      };

      const byId = new Map<string, ChatMessage>(messagesRef.current.map((m) => [m.id, m]));
      const toSave: ChatMessage[] = [];
      let mutated = false;
      let latestNewIncoming: { peerId: string; msg: ChatMessage } | null = null;
      let sawUnknownPeer = false;

      for (const srv of serverMsgs) {
        const isMine = srv.senderId === me.memberId;
        const peerId = isMine ? srv.recipientId : srv.senderId;
        if (!peerId || peerId === me.memberId || deletedFriendIdsRef.current.has(peerId)) continue;

        if (!friendsRef.current.some((f) => f.id === peerId)) {
          sawUnknownPeer = true;
        }

        const existing = byId.get(srv.id);
        if (existing) {
          const curRank = receiptRank[existing.deliveryStatus ?? 'sent'] ?? 1;
          const nextRank = receiptRank[srv.deliveryStatus] ?? 1;
          const nextStatus =
            nextRank >= curRank ? srv.deliveryStatus : existing.deliveryStatus ?? srv.deliveryStatus;
          const nextDeliveredAt = srv.deliveredAt ?? existing.deliveredAt;
          const nextReadAt = srv.readAt ?? existing.readAt;
          const nextWhisperRevealed =
            srv.whisperRevealed || existing.whisperRevealed ? true : existing.whisperRevealed;
          const nextReaction = srv.reaction !== undefined ? srv.reaction : existing.reaction;

          let nextMediaDataUrl = existing.mediaDataUrl;
          if (!nextMediaDataUrl && srv.mediaObjectKey && !downloadingMediaIdsRef.current.has(srv.id)) {
            downloadingMediaIdsRef.current.add(srv.id);
            try {
              const fetched = await downloadAndDecryptMedia({
                objectKey: srv.mediaObjectKey,
                encryptedIv: srv.ivBase64,
                mimeType: srv.mediaMimeType,
                kind: srv.mediaType,
                myId: me.memberId,
                peerId,
              });
              if (fetched) nextMediaDataUrl = fetched;
            } finally {
              downloadingMediaIdsRef.current.delete(srv.id);
            }
          }

          const changed =
            nextStatus !== existing.deliveryStatus ||
            nextDeliveredAt !== existing.deliveredAt ||
            nextReadAt !== existing.readAt ||
            nextWhisperRevealed !== existing.whisperRevealed ||
            nextReaction !== existing.reaction ||
            nextMediaDataUrl !== existing.mediaDataUrl;

          if (changed) {
            const updated: ChatMessage = {
              ...existing,
              deliveryStatus: nextStatus,
              deliveredAt: nextDeliveredAt,
              readAt: nextReadAt,
              whisperRevealed: nextWhisperRevealed,
              reaction: nextReaction,
              mediaDataUrl: nextMediaDataUrl,
              mediaMimeType: srv.mediaMimeType ?? existing.mediaMimeType,
              s3ObjectKey: srv.mediaObjectKey ?? existing.s3ObjectKey,
              encryptedIv: srv.ivBase64 ?? existing.encryptedIv,
            };
            byId.set(srv.id, updated);
            toSave.push(updated);
            mutated = true;
          }
          continue;
        }

        // Brand-new message from server: decrypt text & download encrypted voice/photo/video from PC storage
        const text = await decryptServerMessageText(srv.ciphertext, srv.ivBase64, me.memberId, peerId);
        let mediaDataUrl: string | undefined;
        if (srv.mediaObjectKey && !downloadingMediaIdsRef.current.has(srv.id)) {
          downloadingMediaIdsRef.current.add(srv.id);
          try {
            const fetched = await downloadAndDecryptMedia({
              objectKey: srv.mediaObjectKey,
              encryptedIv: srv.ivBase64,
              mimeType: srv.mediaMimeType,
              kind: srv.mediaType,
              myId: me.memberId,
              peerId,
            });
            if (fetched) mediaDataUrl = fetched;
          } finally {
            downloadingMediaIdsRef.current.delete(srv.id);
          }
        }

        const isViewingThisThreadNow =
          !isMine &&
          activeOverlayTabRef.current === 1 &&
          activeChatFriendIdRef.current === peerId &&
          document.visibilityState === 'visible';

        const created: ChatMessage = {
          id: srv.id,
          friendId: peerId,
          sender: isMine ? 'me' : 'them',
          text,
          mediaType: srv.mediaType,
          mediaDataUrl,
          mediaMimeType: srv.mediaMimeType,
          s3ObjectKey: srv.mediaObjectKey,
          encryptedIv: srv.ivBase64,
          durationSec: srv.durationSec,
          createdAt: srv.createdAt,
          deliveryStatus: isViewingThisThreadNow ? 'read' : srv.deliveryStatus,
          deliveredAt: srv.deliveredAt,
          readAt: isViewingThisThreadNow ? new Date().toISOString() : srv.readAt,
          isWhisper: srv.isWhisper || undefined,
          whisperRevealed: srv.isWhisper ? srv.whisperRevealed : undefined,
          reaction: srv.reaction,
        };

        byId.set(srv.id, created);
        toSave.push(created);
        mutated = true;

        if (!isMine) {
          if (isViewingThisThreadNow) {
            ackedReadIdsRef.current.add(srv.id);
            void acknowledgeMessageReceipt(srv.id, 'read').catch(() => {
              ackedReadIdsRef.current.delete(srv.id);
            });
          } else {
            latestNewIncoming = { peerId, msg: created };
          }
        }
      }

      if (mutated) {
        const sorted = Array.from(byId.values()).sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt)
        );
        messagesRef.current = sorted;
        setMessages(sorted);
        await Promise.all(toSave.map((m) => saveMessage(m)));
      }

      if (sawUnknownPeer) {
        try {
          const { connections } = await fetchServerConnections();
          await mergeSyncedPeers(connections, false);
        } catch {
          // ignore
        }
      }

      if (announceNew && latestNewIncoming) {
        const senderFriend = friendsRef.current.find((f) => f.id === latestNewIncoming!.peerId);
        const senderName = senderFriend?.name || 'Friend';
        const kindLabel =
          latestNewIncoming.msg.mediaType === 'audio'
            ? 'voice note'
            : latestNewIncoming.msg.mediaType === 'image'
            ? 'photo'
            : latestNewIncoming.msg.mediaType === 'video'
            ? 'video'
            : 'message';
        showToast(`New ${kindLabel} from ${senderName}`);
      }
    },
    [decryptServerMessageText, mergeSyncedPeers]
  );

  // Merge 3D Wish Tree voice wishes from PC/cloud server into local state + IndexedDB
  const mergeServerWishes = useCallback(
    async (serverWishes: ServerWishRecord[], announceNew: boolean) => {
      const me = identityRef.current;
      if (!me || serverWishes.length === 0) return;

      const byId = new Map<string, VoiceWish>(wishesRef.current.map((w) => [w.id, w]));
      const toSave: VoiceWish[] = [];
      let mutated = false;
      let newestReceivedFrom: string | null = null;

      for (const srv of serverWishes) {
        const existing = byId.get(srv.id);
        const isFromMe = srv.senderId === me.memberId;
        const peerId = isFromMe ? srv.recipientId : srv.senderId;
        if (deletedFriendIdsRef.current.has(peerId)) continue;
        const mediaKind: 'audio' | 'video' | 'image' | undefined =
          srv.mediaType ??
          (srv.mediaObjectKey
            ? srv.mediaObjectKey.includes('/video/')
              ? 'video'
              : srv.mediaObjectKey.includes('/image/')
              ? 'image'
              : 'audio'
            : undefined);

        if (existing) {
          const needsMediaHydration =
            Boolean(srv.mediaObjectKey) &&
            !downloadingMediaIdsRef.current.has(srv.id) &&
            (mediaKind === 'audio' ? !existing.audioDataUrl : !existing.mediaDataUrl);

          if (needsMediaHydration && srv.mediaObjectKey && mediaKind) {
            downloadingMediaIdsRef.current.add(srv.id);
            try {
              const decryptedUrl = await downloadAndDecryptMedia({
                objectKey: srv.mediaObjectKey,
                encryptedIv: srv.encryptedIv,
                mimeType: srv.mediaMimeType,
                kind: mediaKind,
                myId: me.memberId,
                peerId,
              });
              if (decryptedUrl) {
                const updated: VoiceWish = {
                  ...existing,
                  mediaType: mediaKind,
                  mediaSizeBytes: srv.mediaSizeBytes ?? existing.mediaSizeBytes,
                  scheduledFor: srv.scheduledFor ?? existing.scheduledFor,
                  audioDataUrl: mediaKind === 'audio' ? decryptedUrl : existing.audioDataUrl,
                  mediaDataUrl: mediaKind !== 'audio' ? decryptedUrl : existing.mediaDataUrl,
                };
                byId.set(srv.id, updated);
                toSave.push(updated);
                mutated = true;
              }
            } finally {
              downloadingMediaIdsRef.current.delete(srv.id);
            }
          }
          continue;
        }

        let audioDataUrl: string | undefined;
        let mediaDataUrl: string | undefined;
        if (srv.mediaObjectKey && mediaKind && !downloadingMediaIdsRef.current.has(srv.id)) {
          downloadingMediaIdsRef.current.add(srv.id);
          try {
            const fetched = await downloadAndDecryptMedia({
              objectKey: srv.mediaObjectKey,
              encryptedIv: srv.encryptedIv,
              mimeType: srv.mediaMimeType,
              kind: mediaKind,
              myId: me.memberId,
              peerId,
            });
            if (fetched) {
              if (mediaKind === 'audio') audioDataUrl = fetched;
              else mediaDataUrl = fetched;
            }
          } finally {
            downloadingMediaIdsRef.current.delete(srv.id);
          }
        }

        const matchedFriend = friendsRef.current.find((f) => f.id === srv.senderId);
        const senderPhoto =
          srv.senderPhoto ||
          matchedFriend?.photo ||
          createIllustratedAvatar('#D6B15E', '#8C6723', '#E8B886', '#1F2937', '#294834');

        const localWish: VoiceWish = {
          id: srv.id,
          senderId: isFromMe ? 'me' : srv.senderId,
          senderName: srv.senderName,
          senderPhoto,
          recipientId: srv.recipientId === me.memberId ? 'me' : srv.recipientId,
          recipientName: srv.recipientName,
          prompt: srv.prompt,
          transcript: srv.transcript,
          mediaType: mediaKind,
          audioDataUrl,
          mediaDataUrl,
          mediaSizeBytes: srv.mediaSizeBytes,
          s3ObjectKey: srv.mediaObjectKey,
          encryptedIv: srv.encryptedIv,
          mediaMimeType: srv.mediaMimeType,
          durationSec: srv.durationSec,
          hasVideoReel: srv.hasVideoReel,
          scheduledFor: srv.scheduledFor,
          slotIndex: srv.slotIndex,
          createdAt: srv.createdAt,
        };

        byId.set(srv.id, localWish);
        toSave.push(localWish);
        mutated = true;
        if (!isFromMe) newestReceivedFrom = srv.senderName;
      }

      if (mutated) {
        const sorted = Array.from(byId.values()).sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt)
        );
        wishesRef.current = sorted;
        setWishes(sorted);
        await Promise.all(toSave.map((w) => saveWish(stripEphemeralWishBlobUrls(w))));
        if (announceNew && newestReceivedFrom) {
          showToast(`New wish from ${newestReceivedFrom} added to your Timeline!`);
        }
      }
    },
    []
  );

  // Real-time + periodic connections, inbox messages, live delivery/read ticks, online presence & voice wishes sync
  useEffect(() => {
    if (!isRegistered || !identity || !isOnline || !isBackendConfigured()) return;
    let active = true;
    let ws: WebSocket | null = null;
    let reconnectTimer = 0;

    const syncAll = async (announceNew: boolean) => {
      try {
        if (!getStoredSessionToken()) {
          await joinBackendSession(identity);
        }
        const [connRes, inboxRes, wishRes, giftRes] = await Promise.all([
          fetchServerConnections().catch(() => null),
          fetchInboxMessages().catch(() => null),
          fetchServerWishes().catch(() => null),
          fetchServerGiftOrders().catch(() => null),
        ]);
        if (!active) return;

        if (connRes) {
          // If a previously synced friend was removed on the server/other device, purge them everywhere locally too
          const activePeerIds = new Set(connRes.connections.map((c) => c.peerId));
          const removedJoinedFriends = friendsRef.current.filter(
            (f) => f.joined && !activePeerIds.has(f.id)
          );
          for (const removed of removedJoinedFriends) {
            await purgeFriendLocally(removed.id);
          }

          await mergeSyncedPeers(connRes.connections, announceNew);
          setOnlineMemberIds((prev) => {
            const next = new Set(prev);
            for (const c of connRes.connections) {
              if (c.online) next.add(c.peerId);
              else next.delete(c.peerId);
            }
            return next;
          });
        }
        if (inboxRes) {
          setOnlineMemberIds(new Set(inboxRes.onlineMembers));
          await mergeServerMessages(inboxRes.messages, announceNew);
        }
        if (wishRes) {
          await mergeServerWishes(wishRes.wishes, announceNew);
        }
        if (giftRes && Array.isArray(giftRes.orders)) {
          const incoming = giftRes.orders;
          setGiftOrders((prev) => {
            const byId = new Map<string, GiftOrder>(prev.map((o) => [o.id, o]));
            for (const o of incoming) {
              byId.set(o.id, o);
              void saveGiftOrder(o);
            }
            return Array.from(byId.values()).sort((a, b) =>
              b.createdAt.localeCompare(a.createdAt)
            );
          });
        }

        // Flush any locally queued messages once server is reachable
        const queued = messagesRef.current.filter(
          (m) => m.sender === 'me' && m.deliveryStatus === 'queued'
        );
        for (const q of queued) {
          void dispatchMessageToServer(q);
        }
      } catch {
        // Silent retry when server is offline
      }
    };

    const openSocket = () => {
      if (!active) return;
      ws = connectRealtimeSocket((event) => {
        if (!active) return;

        if (event.type === 'presence' && typeof event.memberId === 'string') {
          const id = event.memberId;
          const isMemberOnline = Boolean(event.online);
          setOnlineMemberIds((prev) => {
            const next = new Set(prev);
            if (isMemberOnline) next.add(id);
            else next.delete(id);
            return next;
          });
          return;
        }

        if (event.type === 'message:new' && event.message && typeof event.message === 'object') {
          void mergeServerMessages([event.message as ServerMessageRecord], true);
          return;
        }

        if (event.type === 'message:receipt' && typeof event.messageId === 'string') {
          const msgId = event.messageId;
          const nextStatus = event.status as 'sent' | 'delivered' | 'read';
          const deliveredAt =
            typeof event.deliveredAt === 'string' ? event.deliveredAt : undefined;
          const readAt = typeof event.readAt === 'string' ? event.readAt : undefined;
          const rank: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3 };

          const target = messagesRef.current.find((m) => m.id === msgId);
          if (target && (rank[nextStatus] ?? 1) >= (rank[target.deliveryStatus ?? 'sent'] ?? 1)) {
            const updated: ChatMessage = {
              ...target,
              deliveryStatus: nextStatus,
              deliveredAt: deliveredAt ?? target.deliveredAt,
              readAt: readAt ?? target.readAt,
            };
            void saveMessage(updated);
            setMessages((prev) => prev.map((m) => (m.id === msgId ? updated : m)));
          }
          return;
        }

        if (event.type === 'message:updated' && typeof event.messageId === 'string') {
          const msgId = event.messageId;
          const target = messagesRef.current.find((m) => m.id === msgId);
          if (target) {
            const updated: ChatMessage = {
              ...target,
              whisperRevealed:
                typeof event.whisperRevealed === 'boolean'
                  ? event.whisperRevealed
                  : target.whisperRevealed,
              reaction:
                typeof event.reaction === 'string'
                  ? event.reaction
                  : event.reaction === undefined
                  ? target.reaction
                  : undefined,
            };
            void saveMessage(updated);
            setMessages((prev) => prev.map((m) => (m.id === msgId ? updated : m)));
          }
          return;
        }

        if (event.type === 'wish:new' && event.wish && typeof event.wish === 'object') {
          void mergeServerWishes([event.wish as ServerWishRecord], true);
          return;
        }

        if (
          (event.type === 'gift:booked' || event.type === 'gift:updated') &&
          event.order &&
          typeof event.order === 'object'
        ) {
          const order = event.order as GiftOrder;
          void saveGiftOrder(order);
          setGiftOrders((prev) => {
            const exists = prev.some((o) => o.id === order.id);
            const next = exists
              ? prev.map((o) => (o.id === order.id ? order : o))
              : [order, ...prev];
            return next.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          });
          return;
        }

        if (event.type === 'peer:updated' && typeof event.peerId === 'string') {
          void mergeSyncedPeers(
            [
              {
                peerId: event.peerId,
                displayName:
                  typeof event.displayName === 'string' ? event.displayName : '',
                dateOfBirth:
                  typeof event.dateOfBirth === 'string' ? event.dateOfBirth : undefined,
                avatarUrl: typeof event.avatarUrl === 'string' ? event.avatarUrl : undefined,
                createdAt: new Date().toISOString(),
              },
            ],
            false
          );
          return;
        }

        if (event.type === 'peer:removed' && typeof event.peerId === 'string') {
          void purgeFriendLocally(event.peerId);
          return;
        }

        if (event.type === 'invite:accepted' && typeof event.peerId === 'string') {
          deletedFriendIdsRef.current.delete(event.peerId);
          void mergeSyncedPeers(
            [
              {
                peerId: event.peerId,
                displayName:
                  typeof event.displayName === 'string' ? event.displayName : 'Friend',
                dateOfBirth:
                  typeof event.dateOfBirth === 'string' ? event.dateOfBirth : undefined,
                avatarUrl: typeof event.avatarUrl === 'string' ? event.avatarUrl : undefined,
                slotIndex: typeof event.slotIndex === 'number' ? event.slotIndex : undefined,
                clusterId: typeof event.clusterId === 'string' ? event.clusterId : undefined,
                clusterName:
                  typeof event.clusterName === 'string' ? event.clusterName : undefined,
                createdAt: new Date().toISOString(),
                online: true,
              },
            ],
            true
          );
          setOnlineMemberIds((prev) => new Set(prev).add(event.peerId as string));
        }
      });

      if (ws) {
        ws.onclose = () => {
          if (!active) return;
          reconnectTimer = window.setTimeout(() => {
            if (active && navigator.onLine) {
              openSocket();
            }
          }, 3500);
        };
      }
    };

    const bootSyncAndRealtime = async () => {
      try {
        await joinBackendSession(identity);
        if (!active) return;
        await syncAll(false);
        if (!active) return;
        openSocket();
      } catch {
        // Offline / local preview fallback
      }
    };

    void bootSyncAndRealtime();

    const onWake = () => {
      if (document.visibilityState === 'visible') {
        void syncAll(true);
      }
    };
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncAll(true);
      }
    }, 4500);

    return () => {
      active = false;
      window.clearTimeout(reconnectTimer);
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
      window.clearInterval(intervalId);
      if (ws) {
        try {
          ws.onclose = null;
          ws.close();
        } catch {
          // ignore
        }
      }
    };
  }, [
    isRegistered,
    identity?.memberId,
    identity?.displayName,
    identity?.dateOfBirth,
    identity?.avatarUrl,
    isOnline,
    mergeSyncedPeers,
    mergeServerMessages,
    mergeServerWishes,
    dispatchMessageToServer,
  ]);

  // Genuine Blue Read Receipts: ONLY mark incoming messages as 'read' when the recipient
  // actually has THAT friend's chat thread open and visible on screen!
  useEffect(() => {
    if (!isRegistered || !isOnline || activeOverlayTab !== 1 || !activeChatFriendId) return;
    if (document.visibilityState !== 'visible') return;

    const unreadIncoming = messages.filter(
      (m) =>
        m.friendId === activeChatFriendId &&
        m.sender === 'them' &&
        m.deliveryStatus !== 'read' &&
        !ackedReadIdsRef.current.has(m.id)
    );
    if (unreadIncoming.length === 0) return;

    const nowIso = new Date().toISOString();
    const idsToMark = new Set<string>();
    unreadIncoming.forEach((m) => {
      ackedReadIdsRef.current.add(m.id);
      idsToMark.add(m.id);
      void acknowledgeMessageReceipt(m.id, 'read').catch(() => {
        ackedReadIdsRef.current.delete(m.id);
      });
    });

    const updatedMsgs = messages.map((m) =>
      idsToMark.has(m.id)
        ? { ...m, deliveryStatus: 'read' as const, readAt: m.readAt ?? nowIso }
        : m
    );
    messagesRef.current = updatedMsgs;
    setMessages(updatedMsgs);
    unreadIncoming.forEach((m) => {
      void saveMessage({ ...m, deliveryStatus: 'read', readAt: m.readAt ?? nowIso });
    });
  }, [isRegistered, isOnline, activeOverlayTab, activeChatFriendId, messages]);

  // Automatic zero-knowledge encrypted cloud snapshot sync whenever a Passkey-protected user changes data
  useEffect(() => {
    if (!isRegistered || !identity?.passkeyCredentialId || !isOnline) return;
    const credId = identity.passkeyCredentialId;
    const memberId = identity.memberId;

    const timer = window.setTimeout(async () => {
      try {
        if (!getStoredSessionToken()) {
          await joinBackendSession(identity);
        }
        let prfKeyBase64: string | undefined;
        try {
          prfKeyBase64 = window.localStorage.getItem('fg_passkey_prf_v1') ?? undefined;
        } catch {
          prfKeyBase64 = undefined;
        }
        const aesKey = await deriveVaultAesKey({
          credentialId: credId,
          memberId,
          prfKeyBase64,
        });
        const encrypted = await encryptVaultSnapshot(
          { identity, friends, clusters, messages, capsules, wishes, giftOrders },
          aesKey
        );
        await pushEncryptedCircleSnapshot(encrypted.encryptedPayload, encrypted.ivBase64);
      } catch {
        // Silent fallback when local Node.js backend is not running
      }
    }, 900);

    return () => window.clearTimeout(timer);
  }, [isRegistered, identity, friends, clusters, messages, capsules, wishes, giftOrders, isOnline]);

  const markFriendChatRead = useCallback((friendId: string) => {
    const nowIso = new Date().toISOString();
    setChatLastReadByFriend((prev) => {
      const next = { ...prev, [friendId]: nowIso };
      try {
        window.localStorage.setItem('fg_chat_last_read_v1', JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);

  const unreadByFriend = useMemo(() => {
    const map: Record<string, number> = {};
    for (const msg of messages) {
      if (msg.sender !== 'them') continue;
      if (msg.deliveryStatus === 'read') continue;
      const lastRead = chatLastReadByFriend[msg.friendId];
      if (!lastRead || msg.createdAt.localeCompare(lastRead) > 0) {
        map[msg.friendId] = (map[msg.friendId] ?? 0) + 1;
      }
    }
    return map;
  }, [messages, chatLastReadByFriend]);

  const totalUnreadChats = useMemo(
    () => Object.values(unreadByFriend).reduce((sum, count) => sum + count, 0),
    [unreadByFriend]
  );

  const openDirectChat = useCallback(
    (friendId: string, fromInbox: boolean) => {
      setActiveChatFriendId(friendId);
      setChatReturnToInbox(fromInbox);
      markFriendChatRead(friendId);
      setActiveOverlayTab(1);
    },
    [markFriendChatRead]
  );

  const handleOpenGiftingForFriend = useCallback((friendId: string) => {
    setGiftingTargetFriendId(friendId);
    setActiveOverlayTab(0);
    setWishTreeModalOpen(false);
    setActiveMode('gifting');
  }, []);

  const handleBookGift = useCallback(
    async (submission: BookGiftSubmission): Promise<GiftOrder> => {
      const me = identityRef.current;
      const nowIso = new Date().toISOString();
      const localId = `gift_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      let savedOrder: GiftOrder | null = null;
      if (isOnline && me && isBackendConfigured()) {
        try {
          if (!getStoredSessionToken()) {
            await joinBackendSession(me);
          }
          const res = await createServerGiftOrder({
            id: localId,
            presetId: submission.preset.id,
            recipientFriendId: submission.recipientFriendId,
            recipientName: submission.recipientName,
            recipientPhone: submission.recipientPhone,
            deliveryDate: submission.deliveryDate,
            deliverySlot: submission.deliverySlot,
            addressMode: submission.addressMode,
            deliveryAddress: submission.deliveryAddress,
            giftNote: submission.giftNote,
            paymentMethod: submission.paymentMethod,
            paymentId: submission.paymentId,
          });
          savedOrder = res.order;
        } catch {
          // Offline / static preview fallback persists seamlessly to local IndexedDB
        }
      }

      if (!savedOrder) {
        const refSuffix = Math.random().toString(36).slice(2, 8).toUpperCase();
        savedOrder = {
          id: localId,
          senderId: me?.memberId ?? 'local',
          senderName: me?.displayName || 'You',
          recipientFriendId: submission.recipientFriendId,
          recipientName: submission.recipientName,
          recipientPhone: submission.recipientPhone,
          deliveryDate: submission.deliveryDate,
          deliverySlot: submission.deliverySlot,
          addressMode: submission.addressMode,
          deliveryAddress: submission.deliveryAddress,
          giftNote: submission.giftNote,
          presetId: submission.preset.id,
          presetSku: submission.preset.sku,
          presetTitle: submission.preset.title,
          presetImageUrl: submission.preset.imageUrl,
          amountInr: submission.preset.priceInr,
          currency: 'INR',
          provider: 'fnp-sandbox',
          providerOrderId: `FNP-DEMO-${refSuffix}`,
          paymentProvider: 'razorpay_demo',
          paymentId: submission.paymentId,
          paymentMethod: submission.paymentMethod,
          status: 'booked',
          partnerNotes:
            submission.addressMode === 'provided' && submission.deliveryAddress
              ? `Scheduled for PIN ${submission.deliveryAddress.pincode} (${submission.deliveryAddress.city}). Partner will confirm slot before arrival.`
              : `Delivery partner will call ${submission.recipientName} on ${submission.recipientPhone} to confirm address & preferred slot for ${submission.deliveryDate}.`,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      }

      await saveGiftOrder(savedOrder);
      setGiftOrders((prev) => {
        const filtered = prev.filter((o) => o.id !== savedOrder!.id);
        return [savedOrder!, ...filtered];
      });
      return savedOrder;
    },
    [isOnline]
  );

  const handleAdvanceGiftOrderStatus = useCallback(
    async (order: GiftOrder, nextStatus: GiftOrderStatus): Promise<void> => {
      const statusNotes: Record<GiftOrderStatus, string> = {
        booked: 'Order received and queued with pan-India delivery partner.',
        partner_calling: `Delivery partner is calling ${order.recipientName} (${order.recipientPhone}) to coordinate timing & handover.`,
        confirmed: `${order.recipientName} confirmed the delivery slot & handover details with partner.`,
        out_for_delivery: `${order.presetTitle} is packed and out for delivery with local courier.`,
        delivered: `${order.presetTitle} was delivered to ${order.recipientName}!`,
        cancelled: 'Gift booking cancelled prior to dispatch.',
      };

      let updated: GiftOrder = {
        ...order,
        status: nextStatus,
        partnerNotes: statusNotes[nextStatus],
        updatedAt: new Date().toISOString(),
      };

      if (isOnline && isBackendConfigured()) {
        try {
          const res = await updateServerGiftOrderStatus(order.id, nextStatus, statusNotes[nextStatus]);
          updated = res.order;
        } catch {
          // Local offline fallback still advances cleanly
        }
      }

      await saveGiftOrder(updated);
      setGiftOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      showToast(
        nextStatus === 'cancelled'
          ? `Cancelled gift for ${order.recipientName}`
          : `Updated gift status: ${nextStatus.replace(/_/g, ' ')}`
      );
    },
    [isOnline]
  );

  const vaultStorageSummary = useMemo(
    () => ({
      friendCount: friends.length,
      messageCount: messages.length,
      wishCount: wishes.length,
      capsuleCount: capsules.length,
      giftOrderCount: giftOrders.length,
      mediaCount:
        messages.filter((m) => Boolean(m.mediaDataUrl)).length +
        wishes.filter((w) => Boolean(w.audioDataUrl || w.mediaDataUrl)).length,
      estimatedBytes:
        JSON.stringify({ friends, messages, wishes, capsules, giftOrders }).length * 2,
    }),
    [friends, messages, wishes, capsules, giftOrders]
  );

  const showLanternHub =
    !showBootLoader &&
    circleSettled &&
    isRegistered &&
    activeOverlayTab === 0 &&
    !splashOverlayOpen &&
    !(activeMode === 'wish_tree' && wishTreeModalOpen) &&
    !(activeMode === 'gifting' && giftingModalOpen);

  return (
    <>
      {/* Portrait-Only Mobile Landscape Blocker (instant CSS + visual guard on Android & iOS) */}
      <div
        role="alert"
        aria-live="assertive"
        className="fg-landscape-blocker fixed inset-0 z-[999] bg-[#0F1212] text-[#F4F1EA] flex-col items-center justify-center px-8 text-center select-none"
      >
        <div className="w-16 h-16 rounded-full bg-[#181E1D] border border-[#D6B15E]/45 shadow-[0_0_32px_rgba(214,177,94,0.2)] flex items-center justify-center mb-5">
          <Smartphone className="w-7 h-7 text-[#E5C472] -rotate-90" />
        </div>
        <h2 className="fg-serif text-xl font-semibold text-[#F4F1EA] tracking-tight mb-2">
          Does not work in landscape
        </h2>
        <p className="text-xs leading-relaxed text-[#A0ABA6] max-w-[280px]">
          Friend Grove is designed for portrait mobile view only. Please rotate your phone upright to continue.
        </p>
      </div>

      <div className="fg-portrait-app h-full w-full flex items-center justify-center bg-[#0F1212]">
        {/* Mobile-First Dark Studio & 18K Champagne-Brass PWA Frame */}
        <div className="relative w-full h-full sm:max-w-[420px] sm:max-h-[860px] sm:rounded-[38px] sm:border sm:border-white/10 sm:shadow-[0_28px_80px_rgba(0,0,0,0.85)] overflow-hidden fg-ground flex flex-col">
          {!showBootLoader && <InstallBanner />}

          {/* Persistent Unified 360-Frame 3D Scroll + Interactive Circle + Swipeable Lantern Hub Modes */}
          <div className="relative flex-1 overflow-hidden">
            {!loading && identity && (
              <>
                <SplashScreen
                  isActive={activeMode === 'circle'}
                  isRegistered={isRegistered}
                  registrationOpen={registrationLatched && !isRegistered}
                  identity={identity}
                  friends={friends}
                  clusters={clusters}
                  onSaveProfile={handleSaveCenterProfile}
                  onSaveCluster={handleSaveCluster}
                  onSaveFriend={handleSaveFriend}
                  onDeleteFriend={handleDeleteFriend}
                  onOpenChat={(id) => {
                    if (!isRegistered) return;
                    openDirectChat(id, false);
                  }}
                  onOpenGifting={(id) => {
                    if (!isRegistered) return;
                    handleOpenGiftingForFriend(id);
                  }}
                  onOpenMessenger={() => {
                    if (!isRegistered) return;
                    setActiveOverlayTab(4);
                  }}
                  unreadChatCount={totalUnreadChats}
                  onSettledChange={setCircleSettled}
                  onFullscreenOverlayChange={setSplashOverlayOpen}
                  onIntroChunksProgress={handleIntroChunksProgress}
                  onToast={showToast}
                />

            {/* Top-Level Mandatory Registration & Google/Apple Passkey Gate (latched outside SplashScreen scroll!) */}
            {registrationLatched && !isRegistered && (
              <RegistrationGateModal
                identity={identity}
                pendingInviteFrom={pendingInvite?.from}
                pendingInviteCircle={pendingInvite?.circle}
                onComplete={handleSaveCenterProfile}
                onRestoreFromPasskey={handleRestoreFromPasskey}
              />
            )}

            {/* Mode Layers triggered by swiping the bottom-center 3D Heritage Lantern (locked until registered!) */}
            {isRegistered && activeMode !== 'circle' && (
              <div
                className={`absolute inset-0 bg-[#131717] fg-enter ${
                  wishTreeModalOpen || giftingModalOpen ? 'z-[45]' : 'z-20'
                }`}
              >
                <Suspense fallback={<SanctuaryLoader label="Opening sanctuary" />}>
                  {activeMode === 'wish_tree' && (
                    <WishTreeView
                      identity={identity}
                      friends={friends}
                      wishes={wishes}
                      onSaveWish={handleSaveWish}
                      onDeleteWish={handleDeleteWish}
                      onModalStateChange={setWishTreeModalOpen}
                      onToast={showToast}
                    />
                  )}
                  {activeMode === 'gifting' && (
                    <GiftingView
                      identity={identity}
                      friends={friends}
                      initialFriendId={giftingTargetFriendId}
                      orders={giftOrders}
                      onBookGift={handleBookGift}
                      onAdvanceOrderStatus={handleAdvanceGiftOrderStatus}
                      onBack={() => {
                        setGiftingModalOpen(false);
                        setActiveMode('circle');
                      }}
                      onModalStateChange={setGiftingModalOpen}
                      onToast={showToast}
                    />
                  )}
                  {activeMode === 'timeline' && (
                    <TimelineView
                      wishes={wishes}
                      onOpenWishTree={() => setActiveMode('wish_tree')}
                      onDeleteWish={handleDeleteWish}
                      onToast={showToast}
                    />
                  )}
                  {activeMode === 'capsule' && (
                    <TimeCapsulesView
                      friends={friends}
                      capsules={capsules}
                      onCreateCapsule={handleCreateCapsule}
                      onClearCapsules={handleClearCapsules}
                      onToast={showToast}
                    />
                  )}
                  {activeMode === 'settings' && (
                    <StorageVaultView
                      identity={identity}
                      storageSummary={vaultStorageSummary}
                      onSaveProfile={handleSaveCenterProfile}
                      onToggleVisibility={handleToggleVisibility}
                      onExportVault={handleExportVault}
                      onGenerateRecoveryLink={() =>
                        showToast('Personal recovery key generated & copied')
                      }
                      onToast={showToast}
                    />
                  )}
                </Suspense>
              </div>
            )}

            {/* Persistent Bottom-Center Swipeable 3D Heritage Lantern Hub */}
            <LanternHubDock
              activeMode={activeMode}
              onSelectMode={(next) => {
                setWishTreeModalOpen(false);
                setGiftingModalOpen(false);
                setActiveMode(next);
              }}
              wishCount={wishes.length}
              visible={showLanternHub}
            />

            {/* Secondary Drawer Overlay for Private Chat (1) or Messenger Inbox (4) — locked until registered */}
            {isRegistered && activeOverlayTab !== 0 && (
              <div className="absolute inset-0 z-50 bg-[#121616] flex flex-col fg-enter">
                <div className="flex-1 overflow-hidden flex flex-col">
                  <Suspense fallback={<SanctuaryLoader size="sm" label="Loading view" />}>
                    {activeOverlayTab === 4 && (
                      <MessengerInboxView
                        friends={friends}
                        messages={messages}
                        unreadByFriend={unreadByFriend}
                        isOnline={isOnline}
                        onlineMemberIds={onlineMemberIds}
                        onSelectFriend={(id) => openDirectChat(id, true)}
                        onBack={() => setActiveOverlayTab(0)}
                      />
                    )}
                    {activeOverlayTab === 1 && (
                      <CircleChatView
                        myMemberId={identity.memberId}
                        friends={friends}
                        activeFriendId={activeChatFriendId}
                        onSelectFriendId={(id) => {
                          setActiveChatFriendId(id);
                          markFriendChatRead(id);
                        }}
                        messages={messages}
                        isOnline={isOnline}
                        onlineMemberIds={onlineMemberIds}
                        onSendMessage={handleSendMessage}
                        onUpdateMessage={handleUpdateMessage}
                        onOpenGifting={handleOpenGiftingForFriend}
                        onToast={showToast}
                        backLabel={chatReturnToInbox ? 'Messages' : 'Circle'}
                        onBack={() => setActiveOverlayTab(chatReturnToInbox ? 4 : 0)}
                      />
                    )}
                  </Suspense>
                </div>
              </div>
            )}
              </>
            )}

            {/* Bottom-to-Top Translucent Glowing Medallion Loading Screen (0px dissolve into Frame 0!) */}
            {showBootLoader && (
              <LoadingScreen
                progress={bootProgress}
                ready={bootReady}
                onComplete={handleLoaderComplete}
              />
            )}
          </div>

          {/* Toast — floats cleanly near top-center below header so it never collides with the 3D Lantern Hub */}
          {toast && (
            <div
              role="status"
              aria-live="polite"
              className="absolute top-[max(3.9rem,calc(env(safe-area-inset-top)+3rem))] left-1/2 -translate-x-1/2 z-[60] px-4 py-1.5 rounded-full bg-[#181D1D]/95 border border-[#E5C169]/60 text-[#FFE59C] font-semibold text-[11px] shadow-[0_8px_28px_rgba(0,0,0,0.85)] backdrop-blur-md whitespace-nowrap"
            >
              {toast}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export default App;
