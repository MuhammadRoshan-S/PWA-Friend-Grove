import React from 'react';
import { Bell, Download, EyeOff, KeyRound, Lock, ShieldCheck, Smartphone } from 'lucide-react';
import type { DeviceIdentity, Friend } from '../../types';
import { Badge, Button } from '../ui/primitives';

interface StorageVaultViewProps {
  identity: DeviceIdentity;
  primaryFriend: Friend | undefined;
  onToggleVisibility: () => void;
  onExportVault: () => void;
  onGenerateRecoveryLink: () => void;
}

export const StorageVaultView: React.FC<StorageVaultViewProps> = ({
  identity,
  primaryFriend,
  onToggleVisibility,
  onExportVault,
  onGenerateRecoveryLink,
}) => {
  return (
    <section className="w-full h-full shrink-0 overflow-y-auto px-4 py-1.5 space-y-4 pb-6 no-scrollbar">
      <div className="flex items-end justify-between">
        <div>
          <p className="fg-eyebrow text-[#4F6D3A]">Safety &amp; backup</p>
          <h2 className="fg-heading text-[#1C2418] mt-1">Settings</h2>
        </div>
        <Badge tone="olive">
          <ShieldCheck className="w-3 h-3" aria-hidden="true" />
          <span>Backed up</span>
        </Badge>
      </div>

      {/* Trusted Friend Recovery Card */}
      <div className="fg-surface rounded-3xl p-5 flex items-center justify-between">
        <div className="text-center">
          <div className="w-13 h-13 mx-auto rounded-full p-0.5 bg-white fg-3d-orb overflow-hidden">
            {identity.avatarUrl ? (
              <img
                src={identity.avatarUrl}
                alt={identity.displayName}
                className="w-full h-full rounded-full object-cover"
              />
            ) : (
              <div className="w-full h-full rounded-full bg-[#4F6D3A] text-white font-bold text-xs flex items-center justify-center">
                {(identity.displayName || 'You').slice(0, 2)}
              </div>
            )}
          </div>
          <div className="text-[11px] mt-1.5 text-[#1C2418] font-semibold">
            {identity.displayName || 'You'}
          </div>
        </div>

        <div className="flex-1 mx-4 flex flex-col items-center">
          <div className="w-full h-[2px] bg-gradient-to-r from-[#4F6D3A] via-[#8AA670] to-[#C68B2C] rounded-full" />
          <span className="text-[10px] text-[#5C6856] mt-1.5 text-center">
            Trusted recovery friend
          </span>
        </div>

        <div className="text-center">
          <div className="w-13 h-13 mx-auto rounded-full p-0.5 bg-white fg-3d-orb overflow-hidden">
            {primaryFriend ? (
              <img
                src={primaryFriend.photo}
                alt={primaryFriend.name}
                className="w-full h-full rounded-full object-cover"
              />
            ) : (
              <div className="w-full h-full rounded-full bg-[#EEF3E8] text-[#4F6D3A] flex items-center justify-center text-xs">
                +
              </div>
            )}
          </div>
          <div className="text-[11px] mt-1.5 text-[#4F6D3A] font-semibold">
            {primaryFriend?.name || 'Add friend'}
          </div>
        </div>
      </div>

      {/* Clean Consumer Preferences */}
      <div className="fg-surface rounded-3xl p-4 space-y-3 text-xs">
        <div className="flex items-center justify-between py-1 border-b border-[rgba(34,48,26,0.08)]">
          <span className="text-[#5C6856] flex items-center gap-2">
            <Smartphone className="w-3.5 h-3.5 text-[#4F6D3A]" aria-hidden="true" />
            Your circle data
          </span>
          <span className="text-[#1C2418] font-semibold">Private on device</span>
        </div>

        <div className="flex items-center justify-between py-1 border-b border-[rgba(34,48,26,0.08)]">
          <span className="text-[#5C6856] flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-[#4F6D3A]" aria-hidden="true" />
            Photos, videos &amp; voice
          </span>
          <span className="text-[#4F6D3A] font-semibold">End-to-end encrypted</span>
        </div>

        <div className="flex items-center justify-between py-1 border-b border-[rgba(34,48,26,0.08)]">
          <span className="text-[#5C6856] flex items-center gap-2">
            <Bell className="w-3.5 h-3.5 text-[#C68B2C]" aria-hidden="true" />
            Birthday reminders
          </span>
          <span className="text-[#1C2418] font-semibold">3 days before</span>
        </div>

        <div className="flex items-center justify-between pt-1">
          <span className="text-[#5C6856] flex items-center gap-2">
            <EyeOff className="w-3.5 h-3.5 text-[#5C6856]" aria-hidden="true" />
            Mutual friend discovery
          </span>
          <button
            type="button"
            onClick={onToggleVisibility}
            className="min-h-[32px] px-3 py-1 rounded-full bg-[#EEF3E8] hover:bg-[#E2ECDA] border border-[#4F6D3A]/25 text-[#3B552A] text-[11px] font-semibold transition cursor-pointer"
          >
            {identity.mutualVisibility === 'hidden' ? 'Hidden' : 'Mutuals only'}
          </button>
        </div>
      </div>

      {/* Actions */}
      <div className="grid grid-cols-2 gap-2.5">
        <Button variant="primary" size="md" onClick={onGenerateRecoveryLink}>
          <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Help {primaryFriend?.name || 'friend'}</span>
        </Button>
        <Button variant="secondary" size="md" onClick={onExportVault}>
          <Download className="w-3.5 h-3.5 text-[#4F6D3A]" aria-hidden="true" />
          <span>Download backup</span>
        </Button>
      </div>
    </section>
  );
};
