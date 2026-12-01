import React from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'accent' | 'ghost' | 'destructive';
type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-gradient-to-r from-[#D6B15E] via-[#E5C678] to-[#C89C3E] text-[#141007] hover:brightness-105 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.98] shadow-[0_6px_20px_-4px_rgba(214,177,94,0.38)]',
  secondary:
    'bg-[#222828] text-[#F4F1EA] border border-[rgba(244,241,234,0.14)] hover:bg-[#2A3232] hover:border-[rgba(214,177,94,0.35)] hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.98]',
  accent:
    'bg-gradient-to-b from-[#D6B15E] to-[#B98E34] text-[#141007] hover:brightness-105 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.98] shadow-[0_4px_14px_rgba(214,177,94,0.32)]',
  ghost:
    'bg-transparent text-[#A0ABA6] hover:text-[#F4F1EA] hover:bg-white/[0.06] active:scale-[0.97]',
  destructive:
    'bg-[#E06D5E]/15 border border-[#E06D5E]/35 text-[#F5A89E] hover:bg-[#E06D5E]/25 active:scale-[0.97]',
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
    className={`inline-flex items-center justify-center gap-2 font-semibold tracking-[-0.01em] transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D6B15E] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161A1A] disabled:opacity-45 disabled:pointer-events-none ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
    {...props}
  />
);

export const Badge: React.FC<
  React.HTMLAttributes<HTMLSpanElement> & { tone?: 'olive' | 'honey' | 'sage' | 'neutral' }
> = ({ tone = 'neutral', className = '', ...props }) => {
  const tones = {
    olive: 'bg-[#52B07A]/15 border-[#52B07A]/35 text-[#88D8A8]',
    sage: 'bg-[#52B07A]/15 border-[#52B07A]/35 text-[#88D8A8]',
    honey: 'bg-[#D6B15E]/15 border-[#D6B15E]/40 text-[#ECCE82]',
    neutral: 'bg-white/[0.06] border-white/12 text-[#A0ABA6]',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-medium tracking-tight ${tones[tone]} ${className}`}
      {...props}
    />
  );
};
