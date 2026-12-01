import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Smartphone, X } from 'lucide-react';
import type {
  ChatMessage,
  ClusterGroup,
  DeviceIdentity,
  Friend,
  GiftOrder,
  LanternHubMode,
  TimeCapsule,
  VoiceWish,
} from './types';
import { PWA_PAGES } from './data/catalog';
import {
  bootstrapLocalStore,
  deleteFriend,
  deleteWish,
  exportLocalVaultJson,
  saveCapsule,
  saveCluster,
  saveFriend,
  saveIdentity,
  saveMessage,
  saveOrder,
  saveWish,
} from './lib/db';
import { SplashScreen } from './components/SplashScreen';
import { InstallBanner } from './components/InstallBanner';
import { LanternHubDock } from './components/LanternHubDock';
import { LoadingScreen } from './components/LoadingScreen';
import { SanctuaryLoader } from './components/SanctuaryLoader';
import { warmWishTreeDuringIdle } from './lib/wishTreePreload';

// Lazy-load secondary views so mobile Android & iOS cold start stays instant!
const WishTreeView = lazy(() =>
  import('./components/WishTreeView').then((m) => ({ default: m.WishTreeView }))
);
const TimelineView = lazy(() =>
  import('./components/views/TimelineView').then((m) => ({ default: m.TimelineView }))
);
const SurpriseGiftsView = lazy(() =>
  import('./components/views/SurpriseGiftsView').then((m) => ({ default: m.SurpriseGiftsView }))
);
const CircleChatView = lazy(() =>
  import('./components/views/CircleChatView').then((m) => ({ default: m.CircleChatView }))
);
const TimeCapsulesView = lazy(() =>
  import('./components/views/TimeCapsulesView').then((m) => ({ default: m.TimeCapsulesView }))
);
const StorageVaultView = lazy(() =>
  import('./components/views/StorageVaultView').then((m) => ({ default: m.StorageVaultView }))
);

export function App() {
  const [loading, setLoading] = useState(true);
  const [showBootLoader, setShowBootLoader] = useState(true);
  const [introChunksLoaded, setIntroChunksLoaded] = useState(0);
  const [posterReady, setPosterReady] = useState(false);
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [clusters, setClusters] = useState<ClusterGroup[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [orders, setOrders] = useState<GiftOrder[]>([]);
  const [capsules, setCapsules] = useState<TimeCapsule[]>([]);
  const [wishes, setWishes] = useState<VoiceWish[]>([]);

  // Active mode controlled by the Swipeable 3D Heritage Lantern Hub at bottom-center!
  const [activeMode, setActiveMode] = useState<LanternHubMode>('circle');
  const [circleSettled, setCircleSettled] = useState(false);
  const [splashOverlayOpen, setSplashOverlayOpen] = useState(false);
  const [wishTreeModalOpen, setWishTreeModalOpen] = useState(false);

  // Secondary friend-specific modal drawers (Gifts = 1, Chat = 2) opened from inside a flipped coin
  const [activeOverlayTab, setActiveOverlayTab] = useState<number>(0);

  const [selectedGiftFriendId, setSelectedGiftFriendId] = useState('maya');
  const [activeChatFriendId, setActiveChatFriendId] = useState('maya');

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  useEffect(() => {
    // Request portrait lock where supported (installed Android PWA); CSS/UI guard enforces on iOS & mobile browsers
    const orientationApi = (
      screen as Screen & { orientation?: { lock?: (o: string) => Promise<void> } }
    ).orientation;
    orientationApi?.lock?.('portrait-primary').catch(() => {});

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
      setOrders(data.orders);
      setCapsules(data.capsules);
      setWishes(data.wishes);

      if (data.friends[0]) {
        setSelectedGiftFriendId(data.friends[0].id);
        setActiveChatFriendId(data.friends[0].id);
      }
      setLoading(false);
    });
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  };

  const handleSaveCenterProfile = async (profile: {
    displayName: string;
    dateOfBirth: string;
    avatarUrl?: string;
  }) => {
    if (!identity) return;
    const updated: DeviceIdentity = {
      ...identity,
      displayName: profile.displayName,
      dateOfBirth: profile.dateOfBirth,
      avatarUrl: profile.avatarUrl,
      hasStarted: true,
    };
    setIdentity(updated);
    await saveIdentity(updated);
    showToast(`Saved ${profile.displayName}'s center profile`);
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

  const handleDeleteFriend = async (id: string) => {
    await deleteFriend(id);
    setFriends((prev) => prev.filter((f) => f.id !== id));
    showToast('Friend removed from branch');
  };

  const handleSendMessage = async (msg: ChatMessage) => {
    await saveMessage(msg);
    setMessages((prev) => [...prev, msg]);
  };

  const handleBookOrder = async (order: GiftOrder) => {
    await saveOrder(order);
    setOrders((prev) => [order, ...prev]);
    showToast(`Surprise booked for ${order.friendName} (₹${order.totalInr})`);
  };

  const handleCreateCapsule = async (capsule: TimeCapsule) => {
    await saveCapsule(capsule);
    setCapsules((prev) => [capsule, ...prev]);
    showToast(`Time capsule sealed for ${capsule.friendName}`);
  };

  const handleSaveWish = async (wish: VoiceWish) => {
    await saveWish(wish);
    setWishes((prev) => [wish, ...prev.filter((w) => w.id !== wish.id)]);
  };

  const handleDeleteWish = async (id: string) => {
    await deleteWish(id);
    setWishes((prev) => prev.filter((w) => w.id !== id));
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

  const primaryFriend = identity ? friends.find((f) => f.id === identity.primaryFriendId) : undefined;
  const showLanternHub =
    !showBootLoader &&
    circleSettled &&
    activeOverlayTab === 0 &&
    !splashOverlayOpen &&
    !(activeMode === 'wish_tree' && wishTreeModalOpen);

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
                  identity={identity}
                  friends={friends}
                  clusters={clusters}
                  activeOverlayTab={activeOverlayTab}
                  onSelectOverlayTab={setActiveOverlayTab}
                  onSaveProfile={handleSaveCenterProfile}
                  onSaveCluster={handleSaveCluster}
                  onSaveFriend={handleSaveFriend}
                  onDeleteFriend={handleDeleteFriend}
                  onBookGift={(id) => {
                    setSelectedGiftFriendId(id);
                    setActiveOverlayTab(1);
                  }}
                  onOpenChat={(id) => {
                    setActiveChatFriendId(id);
                    setActiveOverlayTab(2);
                  }}
                  onSettledChange={setCircleSettled}
                  onFullscreenOverlayChange={setSplashOverlayOpen}
                  onIntroChunksProgress={handleIntroChunksProgress}
                  onToast={showToast}
                />

            {/* Mode Layers triggered by swiping the bottom-center 3D Heritage Lantern */}
            {activeMode !== 'circle' && (
              <div
                className={`absolute inset-0 bg-[#131717] fg-enter ${
                  wishTreeModalOpen ? 'z-[45]' : 'z-20'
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
                  {activeMode === 'timeline' && (
                    <TimelineView
                      friends={friends}
                      wishes={wishes}
                      messages={messages}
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
                      onToast={showToast}
                    />
                  )}
                  {activeMode === 'settings' && (
                    <StorageVaultView
                      identity={identity}
                      primaryFriend={primaryFriend}
                      onToggleVisibility={handleToggleVisibility}
                      onExportVault={handleExportVault}
                      onGenerateRecoveryLink={() =>
                        showToast('Single-use Rejoin Code generated & copied')
                      }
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
                setActiveMode(next);
              }}
              wishCount={wishes.length}
              visible={showLanternHub}
            />

            {/* Secondary Drawer Overlay for Gifts (1) or Chat (2) opened from inside a friend coin */}
            {activeOverlayTab !== 0 && (
              <div className="absolute inset-0 z-50 bg-[#141818]/96 backdrop-blur-xl flex flex-col fg-enter">
                <header className="flex items-center justify-between px-4 pt-[max(1rem,calc(env(safe-area-inset-top,0px)+0.85rem))] pb-2.5 border-b border-white/10">
                  <button
                    type="button"
                    onClick={() => setActiveOverlayTab(0)}
                    className="h-9 px-3.5 rounded-full bg-white/[0.07] hover:bg-white/[0.12] border border-white/15 text-xs font-semibold text-[#F4F1EA] flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 text-[#D6B15E]" />
                    <span>3D Circle</span>
                  </button>

                  <span className="font-bold text-xs uppercase tracking-[0.16em] text-[#D6B15E]">
                    {PWA_PAGES[activeOverlayTab]?.title}
                  </span>

                  <button
                    type="button"
                    onClick={() => setActiveOverlayTab(0)}
                    className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 flex items-center justify-center text-[#F4F1EA] cursor-pointer"
                    aria-label="Back to 3D Circle"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </header>

                <div className="flex-1 overflow-hidden flex flex-col">
                  <Suspense fallback={<SanctuaryLoader size="sm" label="Loading view" />}>
                    {activeOverlayTab === 1 && (
                      <SurpriseGiftsView
                        friends={friends}
                        selectedFriendId={selectedGiftFriendId}
                        onSelectFriendId={setSelectedGiftFriendId}
                        orders={orders}
                        onBookOrder={handleBookOrder}
                      />
                    )}
                    {activeOverlayTab === 2 && (
                      <CircleChatView
                        friends={friends}
                        activeFriendId={activeChatFriendId}
                        onSelectFriendId={setActiveChatFriendId}
                        messages={messages}
                        onSendMessage={handleSendMessage}
                        onToast={showToast}
                      />
                    )}
                    {activeOverlayTab === 3 && (
                      <TimeCapsulesView
                        friends={friends}
                        capsules={capsules}
                        onCreateCapsule={handleCreateCapsule}
                        onToast={showToast}
                      />
                    )}
                    {activeOverlayTab === 4 && (
                      <StorageVaultView
                        identity={identity}
                        primaryFriend={primaryFriend}
                        onToggleVisibility={handleToggleVisibility}
                        onExportVault={handleExportVault}
                        onGenerateRecoveryLink={() =>
                          showToast('Single-use Rejoin Code generated & copied')
                        }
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
