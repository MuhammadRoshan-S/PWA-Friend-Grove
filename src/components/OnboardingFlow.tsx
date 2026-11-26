import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Calendar, Camera, User } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { Badge, Button } from './ui/primitives';

export interface OnboardingProfileResult {
  displayName: string;
  dateOfBirth: string;
  age: number;
  avatarUrl?: string;
}

interface OnboardingFlowProps {
  initialName?: string;
  initialDob?: string;
  initialAvatar?: string;
  onBack: () => void;
  onComplete: (profile: OnboardingProfileResult) => void;
}

function calculateAge(dobStr: string): number | null {
  if (!dobStr) return null;
  const dob = new Date(`${dobStr}T00:00:00`);
  if (Number.isNaN(dob.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const m = today.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age--;
  return age >= 0 && age < 130 ? age : null;
}

export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({
  initialName = '',
  initialDob = '',
  initialAvatar,
  onBack,
  onComplete,
}) => {
  const [step, setStep] = useState<'details' | 'photo'>('details');
  const [exiting, setExiting] = useState(false);
  const [name, setName] = useState(initialName === 'You' ? '' : initialName);
  const [dob, setDob] = useState(initialDob);
  const [manualAge, setManualAge] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(initialAvatar);

  const computedAge = calculateAge(dob);
  const resolvedAge = computedAge ?? (manualAge ? Number(manualAge) : 0);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setAvatarUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleEnterGrove = () => {
    if (exiting) return;
    setExiting(true);
    window.setTimeout(() => {
      onComplete({
        displayName: name.trim() || 'You',
        dateOfBirth: dob,
        age: resolvedAge,
        avatarUrl,
      });
    }, 180);
  };

  if (step === 'details') {
    return (
      <section
        aria-label="Tell us about you"
        className="absolute inset-0 z-50 fg-ground flex flex-col justify-between px-6 py-8 overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="icon" onClick={onBack} aria-label="Back to welcome">
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <Badge tone="neutral">Step 1 of 2</Badge>
          <div className="w-10" />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setStep('photo');
          }}
          className="fg-enter space-y-6 my-auto py-4"
        >
          <div>
            <p className="fg-eyebrow text-[#4F6D3A]">Your profile</p>
            <h1 className="fg-heading text-[#1C2418] mt-1.5">
              Who is at the center of this grove?
            </h1>
            <p className="text-sm text-[#5C6856] mt-2 leading-relaxed">
              Stored privately on your device so your friends see your name and birthday.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="onboard-name"
                className="text-xs font-semibold text-[#3C4837] flex items-center gap-1.5"
              >
                <User className="w-3.5 h-3.5 text-[#4F6D3A]" aria-hidden="true" />
                <span>Your name</span>
              </label>
              <input
                id="onboard-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Roshan"
                required
                autoFocus
                className="w-full min-h-[48px] mt-1.5 px-4 py-3 rounded-2xl bg-white border border-[rgba(34,48,26,0.16)] text-[15px] text-[#1C2418] placeholder:text-[#8E9A88] shadow-xs focus:outline-none focus:border-[#4F6D3A] focus:ring-2 focus:ring-[#4F6D3A]/15"
              />
            </div>

            <div className="grid grid-cols-5 gap-3">
              <div className="col-span-3">
                <label
                  htmlFor="onboard-dob"
                  className="text-xs font-semibold text-[#3C4837] flex items-center gap-1.5"
                >
                  <Calendar className="w-3.5 h-3.5 text-[#C68B2C]" aria-hidden="true" />
                  <span>Date of birth</span>
                </label>
                <input
                  id="onboard-dob"
                  type="date"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  required
                  className="w-full min-h-[48px] mt-1.5 px-3.5 py-3 rounded-2xl bg-white border border-[rgba(34,48,26,0.16)] text-sm text-[#1C2418] shadow-xs focus:outline-none focus:border-[#4F6D3A]"
                />
              </div>

              <div className="col-span-2">
                <label htmlFor="onboard-age" className="text-xs font-semibold text-[#3C4837]">
                  Age
                </label>
                <input
                  id="onboard-age"
                  type="number"
                  min={10}
                  max={120}
                  value={computedAge !== null ? String(computedAge) : manualAge}
                  onChange={(e) => setManualAge(e.target.value)}
                  readOnly={computedAge !== null}
                  placeholder="Auto"
                  className="w-full min-h-[48px] mt-1.5 px-3.5 py-3 rounded-2xl bg-[#F3F6EE] border border-[rgba(34,48,26,0.14)] text-sm fg-num text-[#1C2418] placeholder:text-[#8E9A88] focus:outline-none focus:border-[#4F6D3A]"
                />
              </div>
            </div>
          </div>

          <Button type="submit" variant="primary" size="lg" className="w-full group">
            <span>Continue</span>
            <ArrowRight
              className="w-4 h-4 transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </Button>
        </form>

        <p className="text-[11px] text-[#7D8877] text-center">
          No email, phone number, or password required
        </p>
      </section>
    );
  }

  return (
    <section
      aria-label="Add your profile photo"
      className="absolute inset-0 z-50 fg-ground flex flex-col justify-between px-6 py-8 overflow-hidden"
    >
      <div
        className={`flex items-center justify-between transition-opacity duration-200 ${
          exiting ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setStep('details')}
          aria-label="Back to profile details"
        >
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <Badge tone="neutral">Step 2 of 2</Badge>
        <div className="w-10" />
      </div>

      <div
        className={`text-center transition-all duration-200 ${
          exiting ? 'opacity-0 -translate-y-2' : 'opacity-100 translate-y-0'
        }`}
      >
        <p className="fg-eyebrow text-[#4F6D3A]">Profile photo</p>
        <h1 className="fg-heading text-[#1C2418] mt-1">
          Add your photo, {name.trim() || 'friend'}
        </h1>
      </div>

      {/* Shared-Element Center Medallion */}
      <div className="flex-1 flex items-center justify-center">
        <label className="relative cursor-pointer group">
          <div className="w-[152px] h-[152px] rounded-full p-1.5 bg-white fg-3d-orb border border-[#4F6D3A]/25">
            <div className="w-full h-full rounded-full overflow-hidden bg-[#EEF3E8] flex items-center justify-center">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={name || 'Your photo'}
                  className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                />
              ) : (
                <BrandLogo className="w-full h-full" animate={false} />
              )}
            </div>
          </div>
          <span
            className={`absolute bottom-1 right-1 w-10 h-10 rounded-full bg-[#4F6D3A] text-white fg-3d-icon flex items-center justify-center transition-opacity duration-150 ${
              exiting ? 'opacity-0' : 'opacity-100'
            }`}
          >
            <Camera className="w-4 h-4" aria-hidden="true" />
          </span>
          <input type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} />
        </label>
      </div>

      <div
        className={`w-full max-w-[300px] mx-auto space-y-2.5 transition-all duration-200 ${
          exiting ? 'opacity-0 translate-y-2' : 'opacity-100 translate-y-0'
        }`}
      >
        <Button variant="primary" size="lg" onClick={handleEnterGrove} className="w-full group">
          <span>{avatarUrl ? 'Continue' : 'Skip & continue'}</span>
          <ArrowRight
            className="w-4 h-4 transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </Button>
        {avatarUrl ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setAvatarUrl(undefined)}
            className="w-full"
          >
            Remove photo
          </Button>
        ) : (
          <p className="text-[11px] text-[#7D8877] text-center">
            Tap the circle above to pick a photo, or skip for now
          </p>
        )}
      </div>
    </section>
  );
};
