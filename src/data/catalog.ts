export function createIllustratedAvatar(
  bg1: string,
  bg2: string,
  skin: string,
  hair: string,
  shirt: string
): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs>
    <rect width="120" height="120" fill="url(#g)"/>
    <circle cx="60" cy="48" r="22" fill="${skin}"/>
    <path d="M36 46 C36 22, 84 22, 84 46 C78 34, 42 34, 36 46 Z" fill="${hair}"/>
    <circle cx="52" cy="47" r="2.3" fill="#1E293B"/>
    <circle cx="68" cy="47" r="2.3" fill="#1E293B"/>
    <path d="M53 56 Q60 62 67 56" fill="none" stroke="#7C2D12" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M24 120 C26 84, 94 84, 96 120 Z" fill="${shirt}"/>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
