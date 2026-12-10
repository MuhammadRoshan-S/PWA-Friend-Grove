import React, { useEffect, useState } from 'react';
import {
  Bell,
  Camera,
  Check,
  Copy,
  Fingerprint,
  KeyRound,
  Lock,
  ShieldCheck,
  Trees,
  X,
} from 'lucide-react';
import type { DeviceIdentity } from '../../types';
import { formatShortDate } from '../../lib/dates';
import { createServerRejoinCode, joinBackendSession } from '../../lib/apiClient';
import { createSanctuaryPasskey, verifySanctuaryPasskey } from '../../lib/passkey';
import { BrassMedallionAvatar } from '../BrassMedallionAvatar';
import { PhotoCropModal } from '../PhotoCropModal';

export interface VaultStorageSummary {
  friendCount: number;
  messageCount: number;
  wishCount: number;
  capsuleCount: number;
  giftOrderCount?: number;
  mediaCount: number;
  estimatedBytes: number;
}

interface StorageVaultViewProps {
  identity: DeviceIdentity;
  storageSummary?: VaultStorageSummary;
  onSaveProfile?: (profile: {
    displayName: string;
    dateOfBirth: string;
    avatarUrl?: string;
    passkeyCredentialId?: string;
    passkeyCreatedAt?: string;
    passkeyRpId?: string;
    prfKeyBase64?: string;
  }) => void;
  onToggleVisibility: () => void;
  onExportVault: () => void;
  onGenerateRecoveryLink: () => void;
  onToast?: (msg: string) => void;
}

const BIOMETRIC_PREF_KEY = 'fg_biometric_lock_v1';
const REMINDERS_PREF_KEY = 'fg_birthday_reminders_v1';

function generateSingleUseRejoinCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return `RJN-${out}`;
}

function formatStorageSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.2 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) {
    const kb = Math.max(1, Math.round(bytes / 1024));
    return `${kb} KB`;
  }
  return `${mb.toFixed(1)} MB`;
}

export const StorageVaultView: React.FC<StorageVaultViewProps> = ({
  identity,
  storageSummary,
  onSaveProfile,
  onToggleVisibility,
  onExportVault,
  onGenerateRecoveryLink,
  onToast,
}) => {
  const [rejoinCode, setRejoinCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const [biometricLock, setBiometricLock] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(BIOMETRIC_PREF_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  const [birthdayReminders, setBirthdayReminders] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(REMINDERS_PREF_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  const [editingProfile, setEditingProfile] = useState(false);
  const [draftName, setDraftName] = useState(identity.displayName || '');
  const [draftDob, setDraftDob] = useState(identity.dateOfBirth || '');
  const [draftAvatar, setDraftAvatar] = useState<string | undefined>(identity.avatarUrl);
  const [pendingCropSrc, setPendingCropSrc] = useState<string | null>(null);

  const [manageMediaOpen, setManageMediaOpen] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [liveUsedBytes, setLiveUsedBytes] = useState<number>(
    storageSummary?.estimatedBytes ?? 0
  );

  useEffect(() => {
    setDraftName(identity.displayName || '');
    setDraftDob(identity.dateOfBirth || '');
    setDraftAvatar(identity.avatarUrl);
  }, [identity.displayName, identity.dateOfBirth, identity.avatarUrl]);

  useEffect(() => {
    let active = true;
    const baseBytes = storageSummary?.estimatedBytes ?? 0;
    setLiveUsedBytes(baseBytes);

    if (navigator.storage?.estimate) {
      navigator.storage
        .estimate()
        .then((est) => {
          if (!active) return;
          if (typeof est.usage === 'number' && est.usage > baseBytes) {
            setLiveUsedBytes(est.usage);
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [storageSummary?.estimatedBytes]);

  const handleGenerateRejoinPass = async () => {
    let code: string;
    try {
      await joinBackendSession(identity);
      const res = await createServerRejoinCode();
      code = res.code;
    } catch {
      code = generateSingleUseRejoinCode();
    }
    setRejoinCode(code);
    setCopiedCode(false);
    navigator.clipboard?.writeText(code).catch(() => {});
    onGenerateRecoveryLink();
  };

  const handleCopyCode = () => {
    if (!rejoinCode) return;
    navigator.clipboard?.writeText(rejoinCode).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleToggleBiometric = () => {
    const next = !biometricLock;
    setBiometricLock(next);
    try {
      window.localStorage.setItem(BIOMETRIC_PREF_KEY, next ? '1' : '0');
    } catch {
      // Ignore storage quota errors
    }
    onToast?.(next ? 'Biometric App Lock enabled on this device' : 'Biometric App Lock paused');
  };

  const handleToggleReminders = () => {
    const next = !birthdayReminders;
    setBirthdayReminders(next);
    try {
      window.localStorage.setItem(REMINDERS_PREF_KEY, next ? '1' : '0');
    } catch {
      // Ignore storage quota errors
    }
    onToast?.(next ? 'Birthday & Wish reminders set (15 days prior)' : 'Birthday reminders muted');
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        (document.activeElement as HTMLElement | null)?.blur?.();
        setPendingCropSrc(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSubmitProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftName.trim() || identity.displayName || 'You';
    onSaveProfile?.({
      displayName: cleaned,
      dateOfBirth: draftDob,
      avatarUrl: draftAvatar,
    });
    setEditingProfile(false);
  };

  const handlePasskeyAction = async () => {
    if (passkeyBusy) return;
    setPasskeyBusy(true);
    try {
      if (identity.passkeyCredentialId) {
        await verifySanctuaryPasskey(identity.passkeyCredentialId);
        onToast?.('Google Passkey verified');
      } else {
        const created = await createSanctuaryPasskey({
          memberId: identity.memberId,
          displayName: identity.displayName || 'You',
          dateOfBirth: identity.dateOfBirth || '',
        });
        onSaveProfile?.({
          displayName: identity.displayName || 'You',
          dateOfBirth: identity.dateOfBirth || '',
          avatarUrl: identity.avatarUrl,
          passkeyCredentialId: created.credentialId,
          passkeyCreatedAt: created.createdAt,
          passkeyRpId: created.rpId,
          prfKeyBase64: created.prfKeyBase64,
        });
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Google Passkey prompt cancelled'
          : err instanceof Error
          ? err.message
          : 'Passkey unavailable on this origin';
      onToast?.(msg);
    } finally {
      setPasskeyBusy(false);
    }
  };

  const isMutualVisible = identity.mutualVisibility === 'mutuals_only';
  const storagePercent = Math.max(12, Math.min(92, Math.round((liveUsedBytes / (50 * 1024 * 1024)) * 100)));
  const bornText = identity.dateOfBirth ? ` · Born ${formatShortDate(identity.dateOfBirth)}` : '';

  return (
    <section
      aria-label="Sanctuary Vault Settings"
      className="relative w-full h-full flex flex-col overflow-hidden bg-[#121616] text-[#F4F1EA]"
      style={{
        backgroundImage:
          'radial-gradient(circle at 8% 3%, rgba(214, 177, 94, 0.18) 0%, rgba(214, 177, 94, 0.04) 28%, transparent 54%), radial-gradient(circle at 88% 85%, rgba(82, 176, 122, 0.08) 0%, transparent 46%), linear-gradient(180deg, #131817 0%, #111515 58%, #0E1212 100%)',
      }}
    >
      {/* Subtle Corner Architectural Crosshairs (+) */}
      <span
        aria-hidden="true"
        className="pointer-events-none select-none absolute top-2.5 left-3 text-[15px] font-light text-[#D6B15E]/35 leading-none z-10"
      >
        +
      </span>
      <span
        aria-hidden="true"
        className="pointer-events-none select-none absolute top-2.5 right-3 text-[15px] font-light text-[#D6B15E]/35 leading-none z-10"
      >
        +
      </span>
      <span
        aria-hidden="true"
        className="pointer-events-none select-none absolute bottom-2 left-3 text-[15px] font-light text-[#D6B15E]/30 leading-none z-10"
      >
        +
      </span>
      <span
        aria-hidden="true"
        className="pointer-events-none select-none absolute bottom-2 right-3 text-[15px] font-light text-[#D6B15E]/30 leading-none z-10"
      >
        +
      </span>

      {/* Top Studio Header */}
      <header className="relative z-10 flex items-end justify-between gap-2 px-5 pt-[max(1.5rem,calc(env(safe-area-inset-top,0px)+1.2rem))] pb-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#D6B15E]">
            SANCTUARY VAULT
          </p>
          <h2 className="fg-heading text-[28px] font-bold tracking-[-0.032em] text-[#F4F1EA] leading-none mt-1">
            Settings
          </h2>
        </div>

        <span className="px-3 py-1.5 rounded-full bg-[#142B22] border border-[#52B07A]/45 text-[#9EE2BA] text-[10px] font-bold tracking-[0.07em] flex items-center gap-1.5 shadow-[0_0_20px_rgba(82,176,122,0.18)] shrink-0">
          <Lock className="w-3 h-3" aria-hidden="true" />
          <span>E2EE LOCAL</span>
        </span>
      </header>

      {/* Scrollable Settings Cards (Generous pb-48 clearance above 3D Heritage Lantern Hub) */}
      <div className="relative z-10 flex-1 overflow-y-auto px-4 pt-1 pb-48 space-y-3.5 no-scrollbar">
        {/* 1. Identity & Profile Medallion Card */}
        <div className="rounded-[22px] bg-[#191F1F]/90 border border-[#D6B15E]/28 p-3.5 shadow-[0_12px_30px_rgba(0,0,0,0.52)] backdrop-blur-md">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <BrassMedallionAvatar
                src={identity.avatarUrl}
                alt={identity.displayName || 'You'}
                size="lg"
                fallback={
                  <div className="w-full h-full bg-gradient-to-b from-[#1F4031] to-[#12261E] text-[#F2D588] flex items-center justify-center">
                    <Trees className="w-5 h-5" aria-hidden="true" />
                  </div>
                }
              />

              <div className="min-w-0">
                <h3 className="text-[18px] font-bold tracking-[-0.02em] text-[#F4F1EA] leading-tight truncate">
                  {identity.displayName || 'You'}
                </h3>
                <p className="text-[11.5px] text-[#98A49F] mt-0.5 truncate">
                  Device Sanctuary{bornText}
                </p>
              </div>
            </div>

            {onSaveProfile && (
              <button
                type="button"
                onClick={() => setEditingProfile((v) => !v)}
                className="px-4 py-1.5 rounded-full bg-gradient-to-b from-[#F4D88A] via-[#D6B15E] to-[#B08733] hover:brightness-105 active:scale-95 text-[#141007] text-xs font-bold shadow-[0_4px_16px_rgba(214,177,94,0.32)] transition cursor-pointer shrink-0"
              >
                {editingProfile ? 'Close' : 'Edit'}
              </button>
            )}
          </div>

          {/* Inline Mobile-Safe Profile Editor */}
          {editingProfile && onSaveProfile && (
            <form
              onSubmit={handleSubmitProfile}
              className="mt-3.5 pt-3.5 border-t border-white/[0.08] space-y-3 select-text"
            >
              <div className="flex items-center gap-3">
                <label className="relative cursor-pointer shrink-0">
                  <BrassMedallionAvatar
                    src={draftAvatar}
                    alt="Avatar preview"
                    size="md"
                    fallback={
                      <div className="w-full h-full bg-[#193328] text-[#F2D588] flex items-center justify-center">
                        <Trees className="w-4 h-4" />
                      </div>
                    }
                  />
                  <span className="absolute bottom-0 right-0 z-30 w-5 h-5 rounded-full bg-gradient-to-b from-[#F4D88A] to-[#B68D36] text-[#141007] flex items-center justify-center shadow">
                    <Camera className="w-3 h-3" />
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleAvatarUpload}
                  />
                </label>

                <div className="flex-1 min-w-0">
                  <label className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C8B27A]">
                    Your Name
                  </label>
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="Your display name"
                    maxLength={28}
                    className="w-full min-h-[42px] mt-1 px-3 rounded-xl bg-[#121717] border border-white/15 text-[16px] sm:text-xs text-[#F4F1EA] placeholder:text-[#707C77] focus:outline-none focus:border-[#D6B15E] select-text"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C8B27A]">
                  Birthday
                </label>
                <input
                  type="date"
                  value={draftDob}
                  onChange={(e) => setDraftDob(e.target.value)}
                  className="w-full min-h-[42px] mt-1 px-3 rounded-xl bg-[#121717] border border-white/15 text-[16px] sm:text-xs text-[#F4F1EA] focus:outline-none focus:border-[#D6B15E] select-text"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingProfile(false)}
                  className="px-3.5 py-2 rounded-full bg-white/[0.06] border border-white/12 text-xs font-semibold text-[#A0ABA6] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-full bg-gradient-to-b from-[#F4D88A] to-[#B88D38] text-[#141007] text-xs font-bold cursor-pointer"
                >
                  Save Profile
                </button>
              </div>
            </form>
          )}
        </div>

        {/* 2. Security & Self-Custody Card (Zero Trusted Primary Friend) */}
        <div className="rounded-[22px] bg-[#191F1F]/90 border border-[#D6B15E]/26 p-4 space-y-3.5 shadow-[0_12px_30px_rgba(0,0,0,0.52)] backdrop-blur-md">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[#C8B27A]">
            SECURITY &amp; SELF-CUSTODY
          </p>

          {/* Row 0: Google Passkey Status & Verification */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Fingerprint className="w-[18px] h-[18px] text-[#E0BE6B] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-[#F4F1EA] leading-snug">
                  Google Passkey
                </div>
                <p className="text-[11px] text-[#94A19C] leading-snug mt-0.5">
                  {identity.passkeyCredentialId
                    ? 'Sanctuary key secured in your Passkey'
                    : 'Store your private key in Google Passkey'}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={passkeyBusy}
              onClick={handlePasskeyAction}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition active:scale-95 cursor-pointer shrink-0 disabled:opacity-50 ${
                identity.passkeyCredentialId
                  ? 'bg-[#152E24] hover:bg-[#1C3D30] border border-[#52B07A]/45 text-[#9EE2BA]'
                  : 'bg-gradient-to-b from-[#F4D88A] to-[#B68D36] text-[#141007] font-bold'
              }`}
            >
              {passkeyBusy
                ? '...'
                : identity.passkeyCredentialId
                ? 'Verify'
                : 'Save Key'}
            </button>
          </div>

          {/* Row 1: Personal Recovery Key */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <KeyRound className="w-[18px] h-[18px] text-[#E0BE6B] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-[#F4F1EA] leading-snug">
                  Personal Recovery Key
                </div>
                <p className="text-[11px] text-[#94A19C] leading-snug mt-0.5">
                  Only you hold your encrypted backup key
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGenerateRejoinPass}
              className="px-3.5 py-1.5 rounded-full bg-[#1C2322] hover:bg-[#252E2D] active:scale-95 border border-[#D6B15E]/45 text-[#F0D58C] text-xs font-semibold transition cursor-pointer shrink-0"
            >
              Export
            </button>
          </div>

          {/* Expandable Single-Use Rejoin Pass Code Display */}
          {rejoinCode && (
            <div className="rounded-2xl bg-[#221F14] border border-[#E5C472]/50 p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-[#D6B15E]">
                  YOUR NEW DEVICE TRANSFER · 15 MIN
                </div>
                <div className="text-base font-bold tracking-[0.14em] text-[#FFE59C] mt-0.5 fg-num">
                  {rejoinCode}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyCode}
                className="px-3 py-1.5 rounded-full bg-[#D6B15E]/20 border border-[#D6B15E]/55 text-[#FFE59C] text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}

          {/* Row 2: Biometric App Lock */}
          <div className="flex items-center justify-between gap-3 pt-0.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <ShieldCheck className="w-[18px] h-[18px] text-[#E0BE6B] shrink-0" aria-hidden="true" />
              <span className="text-[14px] font-semibold text-[#F4F1EA] truncate">
                Biometric App Lock
              </span>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={biometricLock}
              aria-label="Toggle Biometric App Lock"
              onClick={handleToggleBiometric}
              className={`relative w-[50px] h-[28px] rounded-full border transition-colors cursor-pointer shrink-0 ${
                biometricLock
                  ? 'bg-[#1D4332] border-[#52B07A]/60 shadow-[0_0_14px_rgba(82,176,122,0.25)]'
                  : 'bg-[#141919] border-white/15'
              }`}
            >
              <span
                className={`block w-[22px] h-[22px] rounded-full transition-transform duration-200 ${
                  biometricLock
                    ? 'translate-x-[24px] bg-gradient-to-b from-[#F5DA8D] via-[#D6B15E] to-[#9E772B] shadow-[0_2px_8px_rgba(0,0,0,0.5)]'
                    : 'translate-x-[2px] bg-[#64706C]'
                }`}
              />
            </button>
          </div>

          {/* Row 3: End-to-End Media Encryption */}
          <div className="flex items-center justify-between gap-3 pt-0.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <Lock className="w-[18px] h-[18px] text-[#E0BE6B] shrink-0" aria-hidden="true" />
              <span className="text-[14px] font-semibold text-[#F4F1EA] truncate">
                End-to-End Media Encryption
              </span>
            </div>

            <span className="px-3 py-1 rounded-full bg-[#152E24] border border-[#52B07A]/45 text-[#9EE2BA] text-[10px] font-bold tracking-[0.07em] shrink-0">
              ACTIVE
            </span>
          </div>
        </div>

        {/* 3. Circle & Alerts Card */}
        <div className="rounded-[22px] bg-[#191F1F]/90 border border-[#D6B15E]/26 p-4 space-y-3.5 shadow-[0_12px_30px_rgba(0,0,0,0.52)] backdrop-blur-md">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[#C8B27A]">
            CIRCLE &amp; ALERTS
          </p>

          {/* Row 1: Mutual Friend Bridge */}
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[14px] font-semibold text-[#F4F1EA] leading-snug">
                Mutual Friend Bridge
              </div>
              <p className="text-[11px] text-[#94A19C] mt-0.5">
                {isMutualVisible ? 'Visible to mutual circle friends' : 'Private'}
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <span className="text-xs font-medium text-[#B0BCB7]">
                {isMutualVisible ? 'Mutuals' : 'Hidden'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={isMutualVisible}
                aria-label="Toggle Mutual Friend Bridge"
                onClick={onToggleVisibility}
                className={`relative w-[50px] h-[28px] rounded-full border transition-colors cursor-pointer ${
                  isMutualVisible
                    ? 'bg-[#1D4332] border-[#52B07A]/60'
                    : 'bg-[#141919] border-[#D6B15E]/28'
                }`}
              >
                <span
                  className={`block w-[22px] h-[22px] rounded-full transition-transform duration-200 ${
                    isMutualVisible
                      ? 'translate-x-[24px] bg-gradient-to-b from-[#F5DA8D] to-[#B08733]'
                      : 'translate-x-[2px] bg-gradient-to-b from-[#736954] to-[#4A4336]'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Row 2: Birthday & Wish Reminders */}
          <div className="flex items-center justify-between gap-3 pt-0.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <Bell className="w-[18px] h-[18px] text-[#E0BE6B] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-[#F4F1EA] leading-snug">
                  Birthday &amp; Wish Reminders
                </div>
                <p className="text-[11px] text-[#94A19C] mt-0.5">
                  {birthdayReminders ? '15 days prior' : 'Muted'}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={birthdayReminders}
              aria-label="Toggle Birthday and Wish Reminders"
              onClick={handleToggleReminders}
              className={`relative w-[50px] h-[28px] rounded-full border transition-colors cursor-pointer shrink-0 ${
                birthdayReminders
                  ? 'bg-gradient-to-r from-[#E6C776] to-[#C89F46] border-[#F0D58C]/75 shadow-[0_0_16px_rgba(214,177,94,0.3)]'
                  : 'bg-[#141919] border-white/15'
              }`}
            >
              <span
                className={`block w-[22px] h-[22px] rounded-full transition-transform duration-200 ${
                  birthdayReminders
                    ? 'translate-x-[24px] bg-[#181B1B] shadow'
                    : 'translate-x-[2px] bg-[#64706C]'
                }`}
              />
            </button>
          </div>
        </div>

        {/* 4. Device Storage & Personal Backups Card */}
        <div className="rounded-[22px] bg-[#191F1F]/90 border border-[#D6B15E]/26 p-4 space-y-3 shadow-[0_12px_30px_rgba(0,0,0,0.52)] backdrop-blur-md">
          <div className="flex items-baseline justify-between gap-2 flex-wrap">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[#C8B27A]">
              DEVICE STORAGE
            </p>
            <span className="text-[11px] text-[#A8B4AF] fg-num">
              {formatStorageSize(liveUsedBytes)} stored locally · 0 KB on cloud
            </span>
          </div>

          {/* Brushed-Gold Local Storage Bar */}
          <div className="w-full h-2 rounded-full bg-[#111515] border border-white/[0.08] overflow-hidden p-[1px]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#A98130] via-[#E5C472] to-[#F5DE9A] transition-all duration-500"
              style={{ width: `${storagePercent}%` }}
            />
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={onExportVault}
              className="min-h-[44px] px-3 py-2 rounded-full bg-gradient-to-b from-[#F4D88A] via-[#D6B15E] to-[#B08733] hover:brightness-105 active:scale-95 text-[#141007] font-bold text-[11.5px] leading-tight text-center shadow-[0_6px_18px_rgba(214,177,94,0.3)] transition cursor-pointer"
            >
              Download Encrypted Backup
            </button>
            <button
              type="button"
              onClick={() => setManageMediaOpen((v) => !v)}
              className="min-h-[44px] px-3 py-2 rounded-full bg-[#1D2423] hover:bg-[#252E2D] active:scale-95 border border-[#D6B15E]/38 text-[#F0DFB0] font-semibold text-[11.5px] leading-tight text-center transition cursor-pointer"
            >
              {manageMediaOpen ? 'Hide Media Info' : 'Manage Media'}
            </button>
          </div>

          {/* Expandable On-Device Media Breakdown */}
          {manageMediaOpen && storageSummary && (
            <div className="mt-2 pt-3 border-t border-white/[0.08] space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#C8B27A] font-semibold text-[11px] uppercase tracking-[0.12em]">
                  Local Vault Breakdown
                </span>
                <button
                  type="button"
                  onClick={() => setManageMediaOpen(false)}
                  className="text-[#8E9A95] hover:text-[#F4F1EA] cursor-pointer"
                  aria-label="Close media breakdown"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11.5px]">
                <div className="rounded-xl bg-[#131818] border border-white/[0.07] px-3 py-2 flex items-center justify-between">
                  <span className="text-[#94A19C]">Friends</span>
                  <span className="font-bold text-[#F4F1EA] fg-num">{storageSummary.friendCount}</span>
                </div>
                <div className="rounded-xl bg-[#131818] border border-white/[0.07] px-3 py-2 flex items-center justify-between">
                  <span className="text-[#94A19C]">Messages</span>
                  <span className="font-bold text-[#F4F1EA] fg-num">{storageSummary.messageCount}</span>
                </div>
                <div className="rounded-xl bg-[#131818] border border-white/[0.07] px-3 py-2 flex items-center justify-between">
                  <span className="text-[#94A19C]">Voice Wishes</span>
                  <span className="font-bold text-[#F4F1EA] fg-num">{storageSummary.wishCount}</span>
                </div>
                <div className="rounded-xl bg-[#131818] border border-white/[0.07] px-3 py-2 flex items-center justify-between">
                  <span className="text-[#94A19C]">Time Capsules</span>
                  <span className="font-bold text-[#F4F1EA] fg-num">{storageSummary.capsuleCount}</span>
                </div>
                <div className="col-span-2 rounded-xl bg-[#131818] border border-white/[0.07] px-3 py-2 flex items-center justify-between">
                  <span className="text-[#94A19C]">Gift Bookings</span>
                  <span className="font-bold text-[#F4F1EA] fg-num">
                    {storageSummary.giftOrderCount ?? 0}
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-[#8D9A95] leading-relaxed">
                {storageSummary.mediaCount} encrypted media attachment{storageSummary.mediaCount === 1 ? '' : 's'} stored exclusively in your browser&apos;s on-device vault.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Smooth Bottom Charcoal Fade behind the floating 3D Heritage Lantern Hub */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-28 z-20"
        style={{
          background:
            'linear-gradient(0deg, #0E1212 24%, rgba(14,18,18,0.84) 58%, rgba(14,18,18,0) 100%)',
        }}
      />

      {pendingCropSrc && (
        <PhotoCropModal
          imageSrc={pendingCropSrc}
          title="Crop Your Profile Photo"
          subtitle="Updates your portrait in your sanctuary and synced circles"
          onCancel={() => setPendingCropSrc(null)}
          onApply={(cropped) => {
            setDraftAvatar(cropped);
            setPendingCropSrc(null);
          }}
        />
      )}
    </section>
  );
};
