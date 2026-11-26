import React, { useState } from 'react';
import { Download, RefreshCw, Share, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAUpdate } from '../hooks/usePWAUpdate';

export const InstallBanner: React.FC = () => {
  const { canPromptInstall, isIosSafari, promptInstall } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const { needRefresh, applyUpdate, dismissUpdate } = usePWAUpdate();
  const [dismissedInstall, setDismissedInstall] = useState(false);

  if (isOnline && !needRefresh && (dismissedInstall || (!canPromptInstall && !isIosSafari))) {
    return null;
  }

  return (
    <div className="px-4 pb-2 space-y-1.5 z-20">
      {!isOnline && (
        <div className="px-3.5 py-2 rounded-2xl bg-[#FDF5E6] border border-[#C68B2C]/35 text-[#8A5A10] text-[11px] font-medium flex items-center justify-center gap-2">
          <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Offline · Changes are saved on this device</span>
        </div>
      )}

      {needRefresh && (
        <div className="px-3.5 py-2 rounded-2xl fg-surface flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[#1C2418] font-medium">
            <RefreshCw className="w-3.5 h-3.5 text-[#4F6D3A]" aria-hidden="true" />
            <span>Update ready</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={applyUpdate}
              className="px-3 py-1 rounded-full bg-[#4F6D3A] text-white font-semibold text-[11px] cursor-pointer"
            >
              Reload
            </button>
            <button
              type="button"
              onClick={dismissUpdate}
              className="p-1 text-[#5C6856] hover:text-[#1C2418] cursor-pointer"
              aria-label="Dismiss update"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {!dismissedInstall && (canPromptInstall || isIosSafari) && (
        <div className="px-3.5 py-2 rounded-2xl fg-surface flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            {canPromptInstall ? (
              <Download className="w-3.5 h-3.5 text-[#4F6D3A] shrink-0" aria-hidden="true" />
            ) : (
              <Share className="w-3.5 h-3.5 text-[#4F6D3A] shrink-0" aria-hidden="true" />
            )}
            <span className="text-[#1C2418] truncate text-[11px] font-medium">
              {canPromptInstall ? 'Install Friend Grove app' : 'Tap Share → Add to Home Screen'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {canPromptInstall && (
              <button
                type="button"
                onClick={promptInstall}
                className="px-3 py-1 rounded-full bg-[#4F6D3A] text-white font-semibold text-[11px] cursor-pointer"
              >
                Install
              </button>
            )}
            <button
              type="button"
              onClick={() => setDismissedInstall(true)}
              className="p-1 text-[#5C6856] hover:text-[#1C2418] cursor-pointer"
              aria-label="Dismiss install banner"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
