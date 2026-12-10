import React, { useEffect, useState } from 'react';
import { Calendar, Camera, Fingerprint, KeyRound, ShieldCheck, Trees } from 'lucide-react';
import type {
  ChatMessage,
  ClusterGroup,
  DeviceIdentity,
  Friend,
  GiftOrder,
  TimeCapsule,
  VoiceWish,
} from '../types';
import { BrassMedallionAvatar } from './BrassMedallionAvatar';
import { PhotoCropModal } from './PhotoCropModal';
import {
  createSanctuaryPasskey,
  decryptVaultSnapshot,
  deriveVaultAesKey,
  getPasskeyCapability,
  signInWithSanctuaryPasskey,
} from '../lib/passkey';
import {
  fetchEncryptedCircleSnapshot,
  loginWithPasskeyOnBackend,
} from '../lib/apiClient';

export interface CompletedRegistrationPayload {
  displayName: string;
  dateOfBirth: string;
  avatarUrl?: string;
  passkeyCredentialId?: string;
  passkeyCreatedAt?: string;
  passkeyRpId?: string;
  prfKeyBase64?: string;
}

export interface RestoredSanctuaryVault {
  identity: DeviceIdentity;
  friends?: Friend[];
  clusters?: ClusterGroup[];
  messages?: ChatMessage[];
  capsules?: TimeCapsule[];
  wishes?: VoiceWish[];
  giftOrders?: GiftOrder[];
  prfKeyBase64?: string;
  restoredFromCloud: boolean;
}

interface RegistrationGateModalProps {
  identity: DeviceIdentity;
  pendingInviteFrom?: string;
  pendingInviteCircle?: string;
  onComplete: (payload: CompletedRegistrationPayload) => void;
  onRestoreFromPasskey: (vault: RestoredSanctuaryVault) => void;
}

/**
 * Mandatory, non-dismissible dark-studio registration & Passkey unlock gate shown once
 * the opening medallion video finishes for unregistered browsers/reinstalled PWAs.
 * Supports:
 * 1) One-tap "Unlock with Saved Passkey" (Google Passkey / Apple iCloud Keychain) to
 *    restore Name + DOB + full encrypted cloud vault after deleting the PWA.
 * 2) Fresh registration saving Name + DOB + syncing a new Passkey to Google/Apple.
 */
export const RegistrationGateModal: React.FC<RegistrationGateModalProps> = ({
  identity,
  pendingInviteFrom,
  pendingInviteCircle,
  onComplete,
  onRestoreFromPasskey,
}) => {
  const cleanedInitial =
    identity.displayName && identity.displayName.trim().toLowerCase() !== 'you'
      ? identity.displayName.trim()
      : '';

  const [name, setName] = useState(cleanedInitial);
  const [dob, setDob] = useState(identity.dateOfBirth || '');
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(identity.avatarUrl);
  const [pendingCropSrc, setPendingCropSrc] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [allowDeviceFallback, setAllowDeviceFallback] = useState(false);

  const passkeyCap = getPasskeyCapability();
  const todayIso = new Date().toISOString().slice(0, 10);
  const trimmedName = name.trim();
  const isFormValid =
    trimmedName.length >= 2 &&
    trimmedName.toLowerCase() !== 'you' &&
    Boolean(dob && dob <= todayIso);

  // Detect devices without an enrolled platform biometric authenticator (e.g. desktop PCs without Windows Hello)
  // so users can immediately choose the local device key fallback instead of hitting a dead OS prompt.
  useEffect(() => {
    if (!passkeyCap.supported) return;
    const pkc = window.PublicKeyCredential;
    if (typeof pkc?.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') return;
    let active = true;
    pkc
      .isUserVerifyingPlatformAuthenticatorAvailable()
      .then((available) => {
        if (active && !available) {
          setAllowDeviceFallback(true);
        }
      })
      .catch(() => {
        if (active) setAllowDeviceFallback(true);
      });
    return () => {
      active = false;
    };
  }, [passkeyCap.supported]);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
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

  const handleUnlockExistingPasskey = async () => {
    if (submitting || restoring) return;
    setErrorMsg(null);
    setRestoring(true);
    // Dismiss mobile keyboard cleanly BEFORE invoking OS Passkey sheet (prevents Android half-black viewport freeze!)
    (document.activeElement as HTMLElement | null)?.blur?.();
    await new Promise((r) => window.setTimeout(r, 80));

    try {
      const signedIn = await signInWithSanctuaryPasskey();
      let restoredName = signedIn.displayName;
      let restoredDob = signedIn.dateOfBirth;
      let restoredMemberId = signedIn.memberId || identity.memberId;
      let restoredPubKey = identity.publicKeyJwk;
      let restoredVisibility = identity.mutualVisibility;
      let restoredCreatedAt = identity.createdAt;
      let restoredAvatar = avatarUrl;
      let restoredFriends: Friend[] | undefined;
      let restoredClusters: ClusterGroup[] | undefined;
      let restoredMessages: ChatMessage[] | undefined;
      let restoredCapsules: TimeCapsule[] | undefined;
      let restoredWishes: VoiceWish[] | undefined;
      let restoredGiftOrders: GiftOrder[] | undefined;
      let restoredFromCloud = false;

      // Attempt zero-knowledge encrypted snapshot restore from the Node.js backend
      try {
        const loginRes = await loginWithPasskeyOnBackend({
          credentialId: signedIn.credentialId,
          memberId: signedIn.memberId,
        });
        restoredMemberId = loginRes.member.memberId;
        restoredName = restoredName || loginRes.member.displayName;
        restoredDob = restoredDob || loginRes.member.dateOfBirth;
        restoredAvatar = loginRes.member.avatarUrl || restoredAvatar;
        restoredPubKey = loginRes.member.publicKeyJwk || restoredPubKey;
        restoredVisibility = loginRes.member.mutualVisibility || restoredVisibility;
        restoredCreatedAt = loginRes.member.createdAt || restoredCreatedAt;

        const snap = await fetchEncryptedCircleSnapshot();
        if (snap.exists && snap.encryptedPayload && snap.ivBase64) {
          const tryDecryptWithKey = async (prf?: string) => {
            const key = await deriveVaultAesKey({
              credentialId: signedIn.credentialId,
              memberId: restoredMemberId,
              prfKeyBase64: prf,
            });
            return decryptVaultSnapshot<{
              identity?: Partial<DeviceIdentity>;
              friends?: Friend[];
              clusters?: ClusterGroup[];
              messages?: ChatMessage[];
              capsules?: TimeCapsule[];
              wishes?: VoiceWish[];
              giftOrders?: GiftOrder[];
            }>(snap.encryptedPayload!, snap.ivBase64!, key);
          };

          let decrypted;
          try {
            decrypted = await tryDecryptWithKey(signedIn.prfKeyBase64);
          } catch {
            if (signedIn.prfKeyBase64) {
              decrypted = await tryDecryptWithKey(undefined);
            }
          }

          if (decrypted) {
            restoredName = decrypted.identity?.displayName || restoredName;
            restoredDob = decrypted.identity?.dateOfBirth || restoredDob;
            restoredAvatar = decrypted.identity?.avatarUrl || restoredAvatar;
            restoredFriends = decrypted.friends;
            restoredClusters = decrypted.clusters;
            restoredMessages = decrypted.messages;
            restoredCapsules = decrypted.capsules;
            restoredWishes = decrypted.wishes;
            restoredGiftOrders = decrypted.giftOrders;
            restoredFromCloud = true;
          }
        }
      } catch {
        // Backend offline or no cloud snapshot yet — fall back cleanly to Passkey userHandle!
      }

      if (restoredName && restoredDob) {
        (document.activeElement as HTMLElement | null)?.blur?.();
        onRestoreFromPasskey({
          identity: {
            memberId: restoredMemberId,
            displayName: restoredName,
            dateOfBirth: restoredDob,
            avatarUrl: restoredAvatar,
            publicKeyJwk: restoredPubKey,
            passkeyCredentialId: signedIn.credentialId,
            passkeyCreatedAt: new Date().toISOString(),
            passkeyRpId: signedIn.rpId,
            createdAt: restoredCreatedAt,
            mutualVisibility: restoredVisibility,
            hasStarted: true,
          },
          friends: restoredFriends,
          clusters: restoredClusters,
          messages: restoredMessages,
          capsules: restoredCapsules,
          wishes: restoredWishes,
          giftOrders: restoredGiftOrders,
          prfKeyBase64: signedIn.prfKeyBase64,
          restoredFromCloud,
        });
        return;
      }

      // Passkey verified, but it was created before userHandle packing & no server snapshot found
      if (restoredName) setName(restoredName);
      if (restoredDob) setDob(restoredDob);
      setErrorMsg(
        'Passkey verified, but this older passkey did not store your Name/DOB yet. Enter them below once to update your Passkey.'
      );
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'No saved Passkey selected for this domain (or prompt was cancelled). Note: Passkeys only match the exact same tunnel/domain URL.'
          : err instanceof Error
          ? err.message
          : 'Could not unlock with Passkey.';
      setErrorMsg(msg);
    } finally {
      setRestoring(false);
    }
  };

  const handleRegisterWithPasskey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid || submitting || restoring) {
      if (trimmedName.length < 2 || trimmedName.toLowerCase() === 'you') {
        setErrorMsg('Please enter your real name (at least 2 letters).');
      } else if (!dob) {
        setErrorMsg('Please select your date of birth to continue.');
      }
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    // Dismiss mobile keyboard cleanly BEFORE invoking OS Passkey sheet (prevents Android half-black viewport freeze!)
    (document.activeElement as HTMLElement | null)?.blur?.();
    await new Promise((r) => window.setTimeout(r, 80));

    try {
      const pkc = window.PublicKeyCredential;
      if (typeof pkc?.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
        const hasPlatformAuth = await pkc
          .isUserVerifyingPlatformAuthenticatorAvailable()
          .catch(() => false);
        if (!hasPlatformAuth) {
          throw new Error(
            'No biometric Passkey authenticator is set up on this device.'
          );
        }
      }

      const passkey = await createSanctuaryPasskey({
        memberId: identity.memberId,
        displayName: trimmedName,
        dateOfBirth: dob,
      });

      (document.activeElement as HTMLElement | null)?.blur?.();
      onComplete({
        displayName: trimmedName,
        dateOfBirth: dob,
        avatarUrl,
        passkeyCredentialId: passkey.credentialId,
        passkeyCreatedAt: passkey.createdAt,
        passkeyRpId: passkey.rpId,
        prfKeyBase64: passkey.prfKeyBase64,
      });
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Passkey prompt was cancelled or unavailable on this device. Retry Passkey above or continue with a local device key below.'
          : err instanceof Error
          ? `${err.message} You can continue with a local device key below.`
          : 'Could not save Passkey on this device. You can continue with a local device key below.';
      setErrorMsg(msg);
      setAllowDeviceFallback(true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeviceOnlyFallback = () => {
    if (!isFormValid || submitting || restoring) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    onComplete({
      displayName: trimmedName,
      dateOfBirth: dob,
      avatarUrl,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="fg-register-gate-title"
      style={{
        paddingBottom:
          'calc(max(2rem, env(safe-area-inset-bottom, 0px) + 1.5rem) + var(--fg-kb-inset, 0px))',
      }}
      className="absolute inset-0 z-[80] bg-[#0B0F0F]/88 backdrop-blur-md flex items-start justify-center px-4 pt-[max(1.5rem,calc(env(safe-area-inset-top,0px)+1rem))] overflow-y-auto overscroll-contain no-scrollbar fg-enter"
    >
      <form
        onSubmit={handleRegisterWithPasskey}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className="w-full max-w-[388px] rounded-[28px] bg-[#161C1B]/96 border border-[#D6B15E]/38 px-5 pt-5 pb-5 space-y-3.5 shadow-[0_26px_70px_rgba(0,0,0,0.92)] select-text"
        style={{
          backgroundImage:
            'radial-gradient(circle at 12% 4%, rgba(214, 177, 94, 0.14) 0%, transparent 48%), linear-gradient(180deg, rgba(24, 30, 29, 0.98) 0%, rgba(18, 23, 22, 0.98) 100%)',
        }}
      >
        {/* Top 3D Brass Medallion Avatar + Optional Photo Upload */}
        <div className="flex flex-col items-center text-center">
          <label className="relative cursor-pointer group">
            <BrassMedallionAvatar
              src={avatarUrl}
              alt={trimmedName || 'Your Sanctuary'}
              size="lg"
              fallback={
                <div className="w-full h-full bg-gradient-to-b from-[#1F4031] to-[#11241C] text-[#F2D588] flex items-center justify-center">
                  <Trees className="w-6 h-6" aria-hidden="true" />
                </div>
              }
            />
            <span className="absolute bottom-0.5 right-0.5 z-30 w-6 h-6 rounded-full bg-gradient-to-b from-[#F4D88A] to-[#B68D36] text-[#141007] flex items-center justify-center shadow-[0_3px_10px_rgba(0,0,0,0.75)] group-hover:scale-105 transition">
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <input type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} />
          </label>

          <p className="mt-2.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#D6B15E]">
            SANCTUARY ACCESS
          </p>
          <h2
            id="fg-register-gate-title"
            className="fg-heading text-[23px] font-bold tracking-[-0.03em] text-[#F4F1EA] leading-tight mt-1"
          >
            Claim Your Grove
          </h2>
          <p className="text-[11.5px] text-[#98A49F] leading-relaxed mt-1 max-w-[305px]">
            {pendingInviteFrom
              ? `${pendingInviteFrom} invited you to their ${pendingInviteCircle || 'Inner Circle'}. Complete registration below to join automatically.`
              : 'Already saved a Passkey? Unlock instantly below — or register your name and date of birth to create your sanctuary.'}
          </p>
        </div>

        {pendingInviteFrom && (
          <div className="rounded-2xl bg-[#252012] border border-[#E5C472]/55 px-3.5 py-2 text-center text-[11.5px] font-semibold text-[#FFE59C]">
            Invite ready · You&apos;ll automatically connect with {pendingInviteFrom}
          </div>
        )}

        {/* One-Tap Returning User Restore via Google Passkey / Apple iCloud Keychain */}
        {passkeyCap.supported && (
          <button
            type="button"
            disabled={submitting || restoring}
            onClick={handleUnlockExistingPasskey}
            className="w-full min-h-[44px] px-4 rounded-2xl bg-[#152E24] hover:bg-[#1C3D30] active:scale-[0.98] border border-[#52B07A]/55 text-[#C8F5DC] font-semibold text-[12.5px] flex items-center justify-center gap-2 shadow-[0_4px_18px_rgba(82,176,122,0.18)] transition cursor-pointer disabled:opacity-50"
          >
            <KeyRound className="w-4 h-4 text-[#7AE0A6] shrink-0" aria-hidden="true" />
            <span>
              {restoring
                ? 'Unlocking with Saved Passkey...'
                : 'Already Registered? Unlock with Passkey'}
            </span>
          </button>
        )}

        <div className="flex items-center gap-2.5">
          <span className="h-[1px] flex-1 bg-white/10" />
          <span className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-[#7D8A85]">
            OR REGISTER NEW
          </span>
          <span className="h-[1px] flex-1 bg-white/10" />
        </div>

        {/* Mandatory Name & Date of Birth Inputs (16px mobile-safe) */}
        <div className="space-y-2.5">
          <div>
            <label
              htmlFor="fg-reg-name"
              className="block text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#D6B15E]"
            >
              Your Name <span className="text-[#E59B8E]">*</span>
            </label>
            <input
              id="fg-reg-name"
              type="text"
              required
              minLength={2}
              maxLength={28}
              autoComplete="name"
              enterKeyHint="next"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="Enter your name"
              className="w-full min-h-[44px] mt-1 px-3.5 py-2 rounded-2xl bg-[#111616] border border-[#D6B15E]/28 text-[16px] sm:text-sm text-[#F4F1EA] placeholder:text-[#6E7B76] focus:outline-none focus:border-[#E5C472] select-text"
            />
          </div>

          <div>
            <label
              htmlFor="fg-reg-dob"
              className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#D6B15E]"
            >
              <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                Date of Birth <span className="text-[#E59B8E]">*</span>
              </span>
            </label>
            <input
              id="fg-reg-dob"
              type="date"
              required
              max={todayIso}
              value={dob}
              onChange={(e) => {
                setDob(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              className="w-full min-h-[44px] mt-1 px-3.5 py-2 rounded-2xl bg-[#111616] border border-[#D6B15E]/28 text-[16px] sm:text-sm text-[#F4F1EA] focus:outline-none focus:border-[#E5C472] select-text"
            />
          </div>
        </div>

        {/* Google / Apple Passkey Info Note */}
        <div className="rounded-2xl bg-[#13261F]/75 border border-[#52B07A]/30 px-3 py-2.5 flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#52B07A] shrink-0" aria-hidden="true" />
          <p className="text-[11px] text-[#9BC4B0] leading-snug">
            {passkeyCap.supported
              ? 'Saves your identity & encrypted vault key to Google Passkey (Android) or Apple iCloud Keychain (iOS).'
              : passkeyCap.reason}
          </p>
        </div>

        {/* Inline Error Notice */}
        {errorMsg && (
          <div className="rounded-2xl bg-[#2A1D16] border border-[#E5B85C]/45 px-3.5 py-2.5 text-[11.5px] text-[#F5D99B] leading-snug">
            {errorMsg}
          </div>
        )}

        {/* Primary Action: Save & Store Key in Google/Apple Passkey */}
        <div className="space-y-1.5 pt-0.5">
          <button
            type="submit"
            disabled={!isFormValid || submitting || restoring}
            className="w-full min-h-[46px] px-4 rounded-full bg-gradient-to-b from-[#F4D88A] via-[#D6B15E] to-[#AA8230] hover:brightness-105 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed text-[#141007] font-bold text-[13.5px] flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(214,177,94,0.35)] transition cursor-pointer"
          >
            <Fingerprint className="w-4 h-4 stroke-[2.3]" aria-hidden="true" />
            <span>
              {submitting ? 'Saving to Passkey...' : 'Save & Store in Google Passkey'}
            </span>
          </button>

          {(!passkeyCap.supported || allowDeviceFallback) && (
            <button
              type="button"
              disabled={!isFormValid || submitting || restoring}
              onClick={handleDeviceOnlyFallback}
              className="w-full py-2 rounded-full text-[11px] font-medium text-[#98A49F] hover:text-[#E5C472] disabled:opacity-40 transition cursor-pointer"
            >
              Continue with local device key (skip Passkey for now)
            </button>
          )}
        </div>
      </form>

      {pendingCropSrc && (
        <PhotoCropModal
          imageSrc={pendingCropSrc}
          title="Crop Your Profile Photo"
          subtitle="This cropped photo will automatically show in your friends' circles"
          onCancel={() => setPendingCropSrc(null)}
          onApply={(cropped) => {
            setAvatarUrl(cropped);
            setPendingCropSrc(null);
          }}
        />
      )}
    </div>
  );
};
