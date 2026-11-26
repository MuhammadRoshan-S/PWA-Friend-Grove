import React, { useState } from 'react';
import { ErdtreeLogo } from './ErdtreeLogo';

interface BrandLogoProps {
  className?: string;
  animate?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ className = 'w-40 h-40', animate = true }) => {
  const [customFailed, setCustomFailed] = useState(false);

  if (!customFailed) {
    return (
      <img
        src="/logo.png"
        alt="Friend Grove Logo"
        onError={() => setCustomFailed(true)}
        className={`${className} rounded-full object-cover ${animate ? 'fg-logo-aura' : ''}`}
      />
    );
  }

  return <ErdtreeLogo className={className} animate={animate} />;
};
