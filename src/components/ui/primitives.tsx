import React from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'accent' | 'ghost' | 'destructive';
type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

/* Tactile Light Olive & White Buttons with Subtle 3D Lift */
const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-gradient-to-b from-[#5A7B42] to-[#466332] text-white hover:brightness-105 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.98] shadow-[0_3px_8px_rgba(70,99,50,0.28),0_8px_18px_-6px_rgba(70,99,50,0.38),inset_0_1px_0_rgba(255,255,255,0.28)]',
  secondary:
    'bg-white text-[#1C2418] border border-[rgba(34,48,26,0.14)] hover:bg-[#F3F6EE] hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.98] shadow-[0_2px_5px_rgba(28,36,24,0.06),0_6px_14px_-6px_rgba(28,36,24,0.12),inset_0_1px_0_rgba(255,255,255,0.95)]',
  accent:
    'bg-gradient-to-b from-[#D49A3A] to-[#B87D20] text-white hover:brightness-105 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.98] shadow-[0_3px_8px_rgba(184,125,32,0.25),0_8px_16px_-6px_rgba(184,125,32,0.34),inset_0_1px_0_rgba(255,255,255,0.3)]',
  ghost:
    'bg-transparent text-[#5C6856] hover:text-[#1C2418] hover:bg-[#4F6D3A]/8 active:scale-[0.97]',
  destructive:
    'bg-[#FDF2F0] border border-[#C84B3C]/25 text-[#B43B2D] hover:bg-[#FCE6E2] active:scale-[0.97]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[36px] px-3.5 py-1.5 text-xs rounded-full',
  md: 'min-h-[44px] px-4 py-2.5 text-xs rounded-full',
  lg: 'min-h-[48px] px-6 py-3 text-sm rounded-full',
  icon: 'w-10 h-10 rounded-full p-0',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}) => (
  <button
    type={type}
    className={`inline-flex items-center justify-center gap-2 font-semibold tracking-[-0.01em] transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F6D3A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAFBF8] disabled:opacity-45 disabled:pointer-events-none ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
    {...props}
  />
);

export const Badge: React.FC<
  React.HTMLAttributes<HTMLSpanElement> & { tone?: 'olive' | 'honey' | 'neutral' }
> = ({ tone = 'neutral', className = '', ...props }) => {
  const tones = {
    olive: 'bg-[#EEF3E8] border-[#4F6D3A]/25 text-[#3B552A]',
    honey: 'bg-[#FDF5E6] border-[#C68B2C]/30 text-[#9A6714]',
    neutral: 'bg-white border-[rgba(34,48,26,0.12)] text-[#5C6856] shadow-[0_2px_6px_rgba(28,36,24,0.06)]',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-medium tracking-tight ${tones[tone]} ${className}`}
      {...props}
    />
  );
};
