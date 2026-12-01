import React, { useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  Download,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import type { DeviceIdentity, Friend } from '../../types';

interface StorageVaultViewProps {
  identity: DeviceIdentity;
  primaryFriend: Friend | undefined;
  onToggleVisibility: () => void;
  onExportVault: () => void;
  onGenerateRecoveryLink: () => void;
}

function generateSingleUseRejoinCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return `RJN-${out}`;
}

export const StorageVaultView: React.FC<StorageVaultViewProps> = ({
  identity,
  primaryFriend,
  onToggleVisibility,
  onExportVault,
  onGenerateRecoveryLink,
}) => {
  const [rejoinCode, setRejoinCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const handleGenerateRejoinPass = () => {
    const code = generateSingleUseRejoinCode();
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

  return (
    <section
      aria-label="Settings and Sanctuary Passes"
      className="w-full h-full bg-[#131717] flex flex-col overflow-hidden"
    >
      <header className="flex items-center justify-between gap-2 px-4 pt-[max(0.875rem,env(safe-area-inset-top))] pb-3 border-b border-white/10">
        <div>
          <p className="text-[9.5px] font-mono uppercase tracking-[0.18em] text-[#D6B15E]">
            PRIVACY &amp; REJOIN PASSES
          </p>
          <h2 className="fg-serif text-xl font-semibold text-[#F4F1EA]">
            Settings &amp; Vault
          </h2>
        </div>

        <span className="px-2.5 py-1 rounded-full bg-[#1E3328] border border-[#52B07A]/45 text-[#9EE2BA] text-[10px] font-semibold flex items-center gap-1">
          <ShieldCheck className="w-3 h-3" aria-hidden="true" />
          <span>Local Vault</span>
        </span>
      </header>

      <div className="flex-1 overflow-y-auto px-4 pt-3.5 pb-44 space-y-3.5 no-scrollbar">
        {/* Trusted Primary Friend Recovery Card */}
        <div className="rounded-3xl bg-[#1A2020]/95 border border-[#D6B15E]/30 p-4 flex items-center justify-between shadow-[0_10px_28px_rgba(0,0,0,0.55)]">
          <div className="text-center">
            <div className="w-13 h-13 mx-auto rounded-full p-[2px] bg-gradient-to-b from-[#E5C472] to-[#7D5E20] overflow-hidden">
              {identity.avatarUrl ? (
                <img
                  src={identity.avatarUrl}
                  alt={identity.displayName}
                  className="w-full h-full rounded-full object-cover"
                />
              ) : (
                <div className="w-full h-full rounded-full bg-[#1E3A2F] text-[#FFE59C] font-bold text-xs flex items-center justify-center">
                  {(identity.displayName || 'You').slice(0, 2).toUpperCase()}
                </div>
              )}
            </div>
            <div className="text-[11px] mt-1.5 text-[#F4F1EA] font-semibold">
              {identity.displayName || 'You'}
            </div>
          </div>

          <div className="flex-1 mx-4 flex flex-col items-center">
            <div className="w-full h-[2px] bg-gradient-to-r from-[#52B07A] via-[#D6B15E] to-[#FFE08A] rounded-full" />
            <span className="text-[10px] text-[#9BA8A3] mt-1.5 text-center">
              Trusted Primary Friend
            </span>
          </div>

          <div className="text-center">
            <div className="w-13 h-13 mx-auto rounded-full p-[2px] bg-gradient-to-b from-[#E5C472] to-[#7D5E20] overflow-hidden">
              {primaryFriend ? (
                <img
                  src={primaryFriend.photo}
                  alt={primaryFriend.name}
                  className="w-full h-full rounded-full object-cover"
                />
              ) : (
                <div className="w-full h-full rounded-full bg-[#222B29] text-[#E5C472] flex items-center justify-center text-xs">
                  +
                </div>
              )}
            </div>
            <div className="text-[11px] mt-1.5 text-[#FFE59C] font-semibold">
              {primaryFriend?.name || 'Add friend'}
            </div>
          </div>
        </div>

        {/* Single-Use Rejoin Pass Display (PRD §3.6) */}
        {rejoinCode && (
          <div className="rounded-3xl bg-[#222015] border border-[#E5C472]/55 p-3.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-[9.5px] font-mono uppercase tracking-[0.14em] text-[#D6B15E]">
                SINGLE-USE REJOIN CODE · 15 MIN
              </div>
              <div className="font-mono text-base font-bold tracking-[0.14em] text-[#FFE59C] mt-0.5">
                {rejoinCode}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyCode}
              className="px-3 py-1.5 rounded-full bg-[#D6B15E]/20 border border-[#D6B15E]/55 text-[#FFE59C] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedCode ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        )}

        {/* Privacy & Sanctuary Preferences */}
        <div className="rounded-3xl bg-[#1A2020]/95 border border-white/10 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between py-1 border-b border-white/[0.08]">
            <span className="text-[#9BA8A3] flex items-center gap-2">
              <Smartphone className="w-3.5 h-3.5 text-[#E5C472]" aria-hidden="true" />
              Your circle data
            </span>
            <span className="text-[#F4F1EA] font-semibold">Private on device</span>
          </div>

          <div className="flex items-center justify-between py-1 border-b border-white/[0.08]">
            <span className="text-[#9BA8A3] flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-[#52B07A]" aria-hidden="true" />
              Photos, videos &amp; wishes
            </span>
            <span className="text-[#9EE2BA] font-semibold">End-to-end encrypted</span>
          </div>

          <div className="flex items-center justify-between py-1 border-b border-white/[0.08]">
            <span className="text-[#9BA8A3] flex items-center gap-2">
              <Bell className="w-3.5 h-3.5 text-[#F5B041]" aria-hidden="true" />
              Wish Tree birthday alert
            </span>
            <span className="text-[#F4F1EA] font-semibold">15 days before</span>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-[#9BA8A3] flex items-center gap-2">
              <EyeOff className="w-3.5 h-3.5 text-[#9BA8A3]" aria-hidden="true" />
              Mutual friend discovery
            </span>
            <button
              type="button"
              onClick={onToggleVisibility}
              className="min-h-[32px] px-3 py-1 rounded-full bg-[#242D2B] hover:bg-[#2F3A37] border border-[#D6B15E]/40 text-[#FFE59C] text-[11px] font-semibold transition cursor-pointer"
            >
              {identity.mutualVisibility === 'hidden' ? 'Hidden' : 'Mutuals only'}
            </button>
          </div>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleGenerateRejoinPass}
            className="min-h-[44px] px-3 rounded-full bg-gradient-to-r from-[#E5C472] to-[#C69B3D] text-[#141007] font-bold text-xs flex items-center justify-center gap-1.5 shadow-[0_4px_16px_rgba(214,177,94,0.35)] cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Rejoin Code</span>
          </button>
          <button
            type="button"
            onClick={onExportVault}
            className="min-h-[44px] px-3 rounded-full bg-[#212828] hover:bg-[#2A3333] border border-white/15 text-[#F4F1EA] font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#E5C472]" aria-hidden="true" />
            <span>Export Vault</span>
          </button>
        </div>
      </div>
    </section>
  );
};
