import React from 'react';
import { ArrowRight, Gift, Lock, Trees } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { Badge, Button } from './ui/primitives';

interface SplashScreenProps {
  onStart: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ onStart }) => {
  return (
    <section
      aria-label="Welcome to Friend Grove"
      className="absolute inset-0 z-50 fg-ground flex flex-col items-center justify-between px-6 py-10 text-center overflow-hidden"
    >
      <div className="fg-enter" style={{ animationDelay: '40ms' }}>
        <Badge tone="olive">
          <Lock className="w-3 h-3" aria-hidden="true" />
          <span>Private by design</span>
        </Badge>
      </div>

      {/* Hero Centerpiece */}
      <div className="flex flex-col items-center max-w-[300px]">
        <button
          type="button"
          onClick={onStart}
          className="fg-enter group relative rounded-full p-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F6D3A]"
          style={{ animationDelay: '90ms' }}
          aria-label="Open Friend Grove"
        >
          <div className="w-40 h-40 rounded-full p-1.5 bg-white fg-3d-orb border border-[#4F6D3A]/20">
            <div className="w-full h-full rounded-full overflow-hidden bg-[#1D241B]">
              <BrandLogo
                className="w-full h-full transition-transform duration-300 group-hover:scale-[1.03]"
                animate={false}
              />
            </div>
          </div>
        </button>

        <h1
          className="fg-enter fg-display text-[#1C2418] mt-6"
          style={{ animationDelay: '150ms' }}
        >
          Friend Grove
        </h1>

        <p
          className="fg-enter text-[15px] leading-[1.55] text-[#5C6856] mt-3 max-w-[30ch]"
          style={{ animationDelay: '210ms' }}
        >
          A quiet home for your closest friends—birthday reminders, private messages, and thoughtful surprise gifts.
        </p>

        <div
          className="fg-enter flex items-center justify-center gap-2 mt-5 flex-wrap"
          style={{ animationDelay: '270ms' }}
        >
          <Badge tone="neutral">
            <Trees className="w-3 h-3 text-[#4F6D3A]" aria-hidden="true" />
            <span>Close Circle</span>
          </Badge>
          <Badge tone="honey">
            <Gift className="w-3 h-3 text-[#C68B2C]" aria-hidden="true" />
            <span>Surprise Gifts</span>
          </Badge>
        </div>
      </div>

      {/* Primary CTA */}
      <div
        className="fg-enter w-full max-w-[300px] space-y-3"
        style={{ animationDelay: '330ms' }}
      >
        <Button variant="primary" size="lg" onClick={onStart} className="w-full group">
          <span>Get started</span>
          <ArrowRight
            className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </Button>
        <p className="text-[11px] text-[#7D8877]">
          No ads, no feeds, no passwords needed
        </p>
      </div>
    </section>
  );
};
