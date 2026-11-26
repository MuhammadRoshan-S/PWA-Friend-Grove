import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Gift,
  Hourglass,
  List,
  MessageCircle,
  Plus,
  Shield,
  Trees,
} from 'lucide-react';
import type { ChatMessage, DeviceIdentity, Friend, GiftOrder, SwipeAxis, TimeCapsule } from './types';
import { PWA_PAGES } from './data/catalog';
import {
  bootstrapLocalStore,
  deleteFriend,
  exportLocalVaultJson,
  saveCapsule,
  saveFriend,
  saveIdentity,
  saveMessage,
  saveOrder,
} from './lib/db';
import { BrandLogo } from './components/BrandLogo';
import { SplashScreen } from './components/SplashScreen';
import { OnboardingFlow, type OnboardingProfileResult } from './components/OnboardingFlow';
import { InstallBanner } from './components/InstallBanner';
import { FriendModal } from './components/FriendModal';
import { CircleRootsView } from './components/views/CircleRootsView';
import { SurpriseGiftsView } from './components/views/SurpriseGiftsView';
import { CircleChatView } from './components/views/CircleChatView';
import { TimeCapsulesView } from './components/views/TimeCapsulesView';
import { StorageVaultView } from './components/views/StorageVaultView';

const PAGE_ICONS = [Trees, Gift, MessageCircle, Hourglass, Shield];

export function App() {
  const [loading, setLoading] = useState(true);
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [orders, setOrders] = useState<GiftOrder[]>([]);
  const [capsules, setCapsules] = useState<TimeCapsule[]>([]);

  const [entryStage, setEntryStage] = useState<'splash' | 'onboarding' | 'app'>('splash');
  const [isBlooming, setIsBlooming] = useState(false);
  const [currentPage, setCurrentPage] = useState(0);
  const [swipeAxis, setSwipeAxis] = useState<SwipeAxis>('horizontal');
  const [isListMode, setIsListMode] = useState(false);

  const [selectedGiftFriendId, setSelectedGiftFriendId] = useState('maya');
  const [activeChatFriendId, setActiveChatFriendId] = useState('maya');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingFriend, setEditingFriend] = useState<Friend | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0, moved: false });

  useEffect(() => {
    bootstrapLocalStore().then((data) => {
      setIdentity(data.identity);
      setFriends(data.friends);
      setMessages(data.messages);
      setOrders(data.orders);
      setCapsules(data.capsules);

      const hashRoute = window.location.hash.replace(/^#/, '');
      const match = PWA_PAGES.find((p) => p.route === hashRoute);
      if (match && hashRoute !== '/circle') {
        setCurrentPage(match.index);
        setEntryStage('app');
      } else {
        setEntryStage('splash');
      }

      if (data.friends[0]) {
        setSelectedGiftFriendId(data.friends[0].id);
        setActiveChatFriendId(data.friends[0].id);
      }
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (entryStage !== 'app' || modalOpen) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight' || (swipeAxis === 'vertical' && e.key === 'ArrowDown')) {
        setCurrentPage((p) => Math.min(PWA_PAGES.length - 1, p + 1));
      } else if (e.key === 'ArrowLeft' || (swipeAxis === 'vertical' && e.key === 'ArrowUp')) {
        setCurrentPage((p) => Math.max(0, p - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [entryStage, modalOpen, swipeAxis]);

  useEffect(() => {
    if (entryStage === 'app') {
      const meta = PWA_PAGES[currentPage];
      if (meta && window.location.hash !== `#${meta.route}`) {
        window.history.replaceState(null, '', `#${meta.route}`);
      }
    }
  }, [currentPage, entryStage]);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  };

  const handleStartApp = () => {
    setEntryStage('onboarding');
  };

  const handleCompleteOnboarding = async (profile: OnboardingProfileResult) => {
    if (identity) {
      const updated: DeviceIdentity = {
        ...identity,
        displayName: profile.displayName,
        dateOfBirth: profile.dateOfBirth,
        age: profile.age,
        avatarUrl: profile.avatarUrl,
        hasStarted: true,
      };
      setIdentity(updated);
      await saveIdentity(updated);
    }
    setEntryStage('app');
    setCurrentPage(0);
    setIsBlooming(true);
    window.setTimeout(() => {
      setIsBlooming(false);
    }, 1900);
  };

  const goToPage = (idx: number) => {
    const clamped = Math.max(0, Math.min(PWA_PAGES.length - 1, idx));
    setCurrentPage(clamped);
    setDragOffset(0);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement;
    if (modalOpen || target.closest('input, textarea, select, label, video, audio')) return;
    setIsDragging(true);
    dragStart.current = { x: e.clientX, y: e.clientY, moved: false };
    setDragOffset(0);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStart.current.x;
    const dy = e.clientY - dragStart.current.y;
    const primary = swipeAxis === 'horizontal' ? dx : dy;
    const cross = swipeAxis === 'horizontal' ? dy : dx;

    if (Math.abs(primary) > 12 && Math.abs(primary) > Math.abs(cross)) {
      dragStart.current.moved = true;
      const atEdge =
        (currentPage === 0 && primary > 0) ||
        (currentPage === PWA_PAGES.length - 1 && primary < 0);
      setDragOffset(atEdge ? primary * 0.26 : primary);
    }
  };

  const handlePointerUp = () => {
    if (!isDragging) return;
    setIsDragging(false);
    if (dragStart.current.moved) {
      if (dragOffset < -46 && currentPage < PWA_PAGES.length - 1) {
        goToPage(currentPage + 1);
      } else if (dragOffset > 46 && currentPage > 0) {
        goToPage(currentPage - 1);
      } else {
        setDragOffset(0);
      }
    } else {
      setDragOffset(0);
    }
  };

  const handleSaveFriend = async (friend: Friend) => {
    await saveFriend(friend);
    setFriends((prev) => {
      const exists = prev.some((f) => f.id === friend.id);
      return exists ? prev.map((f) => (f.id === friend.id ? friend : f)) : [...prev, friend];
    });
    setModalOpen(false);
    showToast(`Saved ${friend.name}'s profile`);
  };

  const handleDeleteFriend = async (id: string) => {
    await deleteFriend(id);
    setFriends((prev) => prev.filter((f) => f.id !== id));
    setModalOpen(false);
    showToast('Friend removed from circle');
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

  if (loading || !identity) {
    return (
      <div className="h-full fg-ground flex items-center justify-center text-sm text-[#5C6856]">
        Opening your grove...
      </div>
    );
  }

  const primaryFriend = friends.find((f) => f.id === identity.primaryFriendId);
  const trackTransform =
    swipeAxis === 'horizontal'
      ? `translate3d(calc(${-currentPage * 100}% + ${dragOffset}px), 0, 0)`
      : `translate3d(0, calc(${-currentPage * 100}% + ${dragOffset}px), 0)`;

  return (
    <div className="h-full w-full flex items-center justify-center bg-[#ECEEE8]">
      {/* Mobile-First Light Olive & White PWA Frame */}
      <div className="relative w-full h-full sm:max-w-[420px] sm:max-h-[860px] sm:rounded-[38px] sm:border sm:border-[rgba(34,48,26,0.14)] sm:shadow-[0_24px_64px_rgba(28,36,24,0.16)] overflow-hidden fg-ground flex flex-col">
        {entryStage === 'splash' && <SplashScreen onStart={handleStartApp} />}
        {entryStage === 'onboarding' && (
          <OnboardingFlow
            initialName={identity.displayName}
            initialDob={identity.dateOfBirth}
            initialAvatar={identity.avatarUrl}
            onBack={() => setEntryStage('splash')}
            onComplete={handleCompleteOnboarding}
          />
        )}

        {/* Crisp Light Header */}
        <header
          className={`flex items-center justify-between px-4 pt-4 pb-2 z-20 ${
            isBlooming ? 'fg-chrome-reveal' : ''
          }`}
          style={isBlooming ? { animationDelay: '960ms' } : undefined}
        >
          <button
            type="button"
            onClick={() => setEntryStage('splash')}
            className="flex items-center gap-2.5 cursor-pointer group focus-visible:outline-none"
            title="Show welcome screen"
          >
            <div className="w-9 h-9 rounded-full p-0.5 bg-white fg-3d-icon border border-[#4F6D3A]/20 overflow-hidden">
              <BrandLogo
                className="w-full h-full transition-transform duration-200 group-hover:scale-[1.03]"
                animate={false}
              />
            </div>
            <div className="text-left">
              <span className="fg-serif text-lg font-semibold tracking-tight text-[#1C2418] block leading-none">
                Friend Grove
              </span>
              <span className="text-[11px] text-[#5C6856] font-medium block mt-0.5">
                {PWA_PAGES[currentPage].title}
              </span>
            </div>
          </button>

          {/* Elevated Pill Action Rail */}
          <div className="flex items-center gap-1 bg-white border border-[rgba(34,48,26,0.12)] fg-3d-icon rounded-full p-1">
            <button
              type="button"
              onClick={() => {
                setEditingFriend(null);
                setModalOpen(true);
              }}
              className="min-h-[34px] px-3 py-1 rounded-full bg-[#4F6D3A] hover:bg-[#3F592D] text-white text-[11px] font-semibold flex items-center gap-1 shadow-xs transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add</span>
            </button>
            <button
              type="button"
              onClick={() => setSwipeAxis((a) => (a === 'horizontal' ? 'vertical' : 'horizontal'))}
              className="w-8 h-8 rounded-full hover:bg-[#EEF3E8] flex items-center justify-center text-[#5C6856] hover:text-[#1C2418] transition cursor-pointer"
              title="Toggle horizontal or vertical swipe"
              aria-label="Toggle swipe direction"
            >
              {swipeAxis === 'horizontal' ? (
                <ArrowLeftRight className="w-3.5 h-3.5" />
              ) : (
                <ArrowUpDown className="w-3.5 h-3.5" />
              )}
            </button>
            {currentPage === 0 && (
              <button
                type="button"
                onClick={() => setIsListMode((v) => !v)}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer ${
                  isListMode
                    ? 'bg-[#EEF3E8] text-[#4F6D3A]'
                    : 'text-[#5C6856] hover:text-[#1C2418]'
                }`}
                title="Toggle circle or list view"
                aria-label="Toggle list view"
              >
                <List className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </header>

        <InstallBanner />

        {/* Swipeable Multi-View Stage */}
        <main
          className="relative flex-1 overflow-hidden touch-pan-y"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <div
            className={`flex w-full h-full ${swipeAxis === 'horizontal' ? 'flex-row' : 'flex-col'} ${
              !isDragging ? 'fg-track-smooth' : ''
            }`}
            style={{ transform: trackTransform }}
          >
            <CircleRootsView
              userDisplayName={identity.displayName}
              userAvatarUrl={identity.avatarUrl}
              friends={friends}
              isListMode={isListMode}
              isBlooming={isBlooming}
              onSelectFriend={(f) => {
                setEditingFriend(f);
                setModalOpen(true);
              }}
              onAddFriend={() => {
                setEditingFriend(null);
                setModalOpen(true);
              }}
              onBookGift={(id) => {
                setSelectedGiftFriendId(id);
                goToPage(1);
              }}
              onOpenVault={() => goToPage(4)}
            />

            <SurpriseGiftsView
              friends={friends}
              selectedFriendId={selectedGiftFriendId}
              onSelectFriendId={setSelectedGiftFriendId}
              orders={orders}
              onBookOrder={handleBookOrder}
            />

            <CircleChatView
              friends={friends}
              activeFriendId={activeChatFriendId}
              onSelectFriendId={setActiveChatFriendId}
              messages={messages}
              onSendMessage={handleSendMessage}
              onToast={showToast}
            />

            <TimeCapsulesView
              friends={friends}
              capsules={capsules}
              onCreateCapsule={handleCreateCapsule}
              onToast={showToast}
            />

            <StorageVaultView
              identity={identity}
              primaryFriend={primaryFriend}
              onToggleVisibility={handleToggleVisibility}
              onExportVault={handleExportVault}
              onGenerateRecoveryLink={() => showToast('15-min recovery link copied')}
            />
          </div>

          {/* Vertical iOS Control Center Rail */}
          {swipeAxis === 'vertical' && (
            <div className="absolute right-2.5 top-1/2 -translate-y-1/2 z-30 fg-dock rounded-full py-2 px-1.5 flex flex-col items-center gap-2">
              {PWA_PAGES.map((p) => {
                const Icon = PAGE_ICONS[p.index];
                const active = p.index === currentPage;
                return (
                  <button
                    key={p.route}
                    type="button"
                    onClick={() => goToPage(p.index)}
                    title={p.title}
                    className={`w-9 h-9 rounded-full flex items-center justify-center transition cursor-pointer ${
                      active
                        ? 'bg-[#4F6D3A] text-white scale-105 shadow-md'
                        : 'text-[#5C6856] hover:text-[#1C2418]'
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          )}

          <FriendModal
            friend={editingFriend}
            isOpen={modalOpen}
            onClose={() => setModalOpen(false)}
            onSave={handleSaveFriend}
            onDelete={handleDeleteFriend}
            onBookGift={(id) => {
              setModalOpen(false);
              setSelectedGiftFriendId(id);
              goToPage(1);
            }}
            onOpenChat={(id) => {
              setModalOpen(false);
              setActiveChatFriendId(id);
              goToPage(2);
            }}
          />
        </main>

        {/* Floating White & Olive Bottom Dock */}
        {swipeAxis === 'horizontal' && (
          <nav
            className={`px-4 pt-1.5 pb-4 z-20 ${isBlooming ? 'fg-chrome-reveal' : ''}`}
            style={isBlooming ? { animationDelay: '1080ms' } : undefined}
            aria-label="Primary views"
          >
            <div
              role="tablist"
              aria-label="Friend Grove views"
              className="fg-dock rounded-full p-1.5 flex items-center justify-between gap-1"
            >
              {PWA_PAGES.map((p) => {
                const Icon = PAGE_ICONS[p.index];
                const active = p.index === currentPage;
                return (
                  <button
                    key={p.route}
                    role="tab"
                    aria-selected={active}
                    type="button"
                    onClick={() => goToPage(p.index)}
                    className={`flex-1 min-h-[42px] py-2 rounded-full text-[11px] flex items-center justify-center gap-1.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F6D3A] ${
                      active
                        ? 'bg-[#4F6D3A] text-white font-semibold shadow-[0_3px_10px_rgba(79,109,58,0.3)]'
                        : 'text-[#5C6856] hover:text-[#1C2418]'
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                    {active && <span>{p.shortLabel}</span>}
                  </button>
                );
              })}
            </div>
          </nav>
        )}

        {/* Toast */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="absolute top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#1C2418] text-white font-semibold text-xs shadow-xl whitespace-nowrap"
          >
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
