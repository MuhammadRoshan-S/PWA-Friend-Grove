# Friend Grove — Promotional & PWA Download Website

The official **zero-backend promotional and PWA download website** for **Friend Grove**, crafted as a mobile-first, scroll-choreographed React + TypeScript application deployed statically with zero server infrastructure required.

- **Live Deployment (Vercel CI/CD):** `https://friend-grove-website.vercel.app`
- **Architecture:** 100% static frontend (no backend, no database, no user tracking)

---

## How the Website Works (7-Act Scroll Choreography)

| Act | Component | Interactive Experience |
| :--- | :--- | :--- |
| **Header** | `src/components/Navbar.tsx` | Transparent editorial navigation bar that docks with backdrop blur on scroll and gracefully slides away during immersive full-screen film playback. |
| **Act I — Launch Medallion** | `src/components/HeroMonolith.tsx` | Mobile-first full-viewport (`100svh`) opening with the 3D Forged Brass Launch Medallion, mouse-reactive subtle tilt, primary **Install Friend Grove** CTA, and smooth **Scroll to explore** cue. |
| **Act II — 3D iPhone Fly-In Cinema** | `src/components/ScrollCinemaReveal.tsx` | Pinned `320svh` scroll stage where a rigid 3D Desert Titanium iPhone 16 Pro smoothly flies forward with golden-emerald studio backlighting and a live `<canvas>` Ambilight aura, engulfing the mobile screen cleanly with zero shape deformation. Audio defaults ON after first gesture, controls start hidden (single tap toggles Play/Pause, Speaker, Scrubber & Continue), and swiping/scrolling away resets the film to `0:00` so every visit starts from the beginning. Desktop displays 6 synced chapter beats on the side rails plus an optional lightbox modal (`Modals.tsx`). |
| **Act III — 3D Studio Spaces** | `src/components/StudioArtifactShowcase.tsx` | Frosted editorial feature sidebar paired with a 3D studio pedestal showcasing all 5 Friend Grove spaces (*Inner Circle*, *Custom Groups* live bloom video, *Wish Tree*, *Golden Vine*, and *Time Capsule*) using crisp 1080p renders. |
| **Act IV — Sanctuary Manifesto** | `src/components/ManifestoBand.tsx` | Tonal bone-ivory visual breather with three sculptural stat cards (`8 + 64` Intentional Scale, `15` Days Ahead, `0` Plaintext Stored). |
| **Act V — Interactive Lab** | `src/components/InteractiveLabSection.tsx`, `GiftingSandbox.tsx`, `LanternTurntable.tsx` | Side-by-side interactive sandbox: (1) **All-India Gifting** selector for the 3 high-resolution gift presets (*Golden Truffle Box*, *Roses & Ferrero Combo*, *Celebration Cake Hamper*) with live 6-digit Indian PIN code validation & Phone Coordination toggle; (2) **3D Heritage Lantern Turntable** supporting drag/touch 360° spinning across all 6 app modes. |
| **Act VI — Privacy Ledger** | `src/components/PrivacyLedgerSection.tsx` | Clear zero-knowledge architecture breakdown (Hardware Passkeys, `ECDSA P-256` & `AES-256-GCM`, On-Device Vault, Server-Clock Relics) paired with the circular Forged Brass Medallion emblem (locked with explicit square CSS dimensions for iOS Safari & Android). |
| **Act VII — PWA Install Hub** | `src/components/PwaInstallSection.tsx` | Tabbed **iPhone (Safari)**, **Android (Chrome)**, and **Desktop** install instructions, live PWA link copy button, and native `beforeinstallprompt` install button (`src/hooks/usePwaInstall.ts`). |

---

## Technology Stack

- **UI Framework:** React 19 + TypeScript 5.7
- **Build & Dev Server:** Vite 6.2 (`base: './'` for portable relative asset paths on any CDN/subpath)
- **Icons:** Lucide React (`0.475`)
- **Design System & Motion:** Pure custom CSS stylesheet (`src/styles/theme.css`) inspired by the editorial `taste-skill` aesthetic — matte obsidian (`#080B0B`), 18K brushed brass (`#D6B15E`), bone ivory (`#F4EFE4`), damped `requestAnimationFrame` scroll choreography, and `IntersectionObserver` scroll reveals (`src/hooks/useReveal.ts`) with full `prefers-reduced-motion` support
- **Media Assets (`public/assets/`):** Mastered `1080×1920` 60fps promo film (`video/friend-grove-promo.mp4` + `promo-poster.jpg`), 1080p studio 3D renders, 3D bloom video (`cluster-bloom.mp4`), 360° lantern sprite sheet, and 1024×1024 gift photography

---

## Project Structure

```text
friend grove website/
├── index.html                                    # Page shell, Google Fonts, favicon & metadata
├── package.json                                  # Scripts & dependencies
├── vite.config.ts                                # Vite config (relative base './', allowedHosts)
├── vercel.json                                   # Vercel Vite build & clean URL config
├── public/assets/
│   ├── video/
│   │   ├── friend-grove-promo.mp4                # Mastered 1080×1920 promo film
│   │   └── promo-poster.jpg                      # Film poster frame
│   └── img/                                      # 1080p 3D renders, medallions, lantern sprite, 1024px gift photos
└── src/
    ├── main.tsx                                  # React 19 root mount
    ├── App.tsx                                   # 7-Act composition & modal/immersive state
    ├── config/siteConfig.ts                      # Single source of truth for PWA URL, copy, chapters, gifts, PINs
    ├── hooks/
    │   ├── usePwaInstall.ts                      # Native beforeinstallprompt + clipboard link copy
    │   └── useReveal.ts                          # IntersectionObserver scroll reveal hook
    ├── styles/theme.css                          # Full responsive editorial & iOS-safe stylesheet
    └── components/
        ├── Navbar.tsx
        ├── HeroMonolith.tsx
        ├── ScrollCinemaReveal.tsx
        ├── StudioArtifactShowcase.tsx
        ├── ManifestoBand.tsx
        ├── InteractiveLabSection.tsx
        ├── GiftingSandbox.tsx
        ├── LanternTurntable.tsx
        ├── PrivacyLedgerSection.tsx
        ├── PwaInstallSection.tsx
        ├── Footer.tsx
        └── Modals.tsx                            # Cinema lightbox modal + Install instructions modal
```

---

## Quick Start & Maintenance

### Run Locally
```bash
npm install
npm run dev
```
Opens locally at `http://localhost:5174` (`allowedHosts: true` is preconfigured for Cloudflare Tunnel / LAN previews).

### Type-Check & Build Production Bundle
```bash
npm run typecheck
npm run build
npm run preview
```

### Updating the Live PWA Download Link & Content
Almost all content lives in **one file** inside the separate `Friend-Grove-Website` repository: **`src/config/siteConfig.ts`**.
- Change `SITE_CONFIG.pwaUrl` whenever the deployed Friend Grove PWA URL changes — every **Download App**, **Install Friend Grove**, **Open Friend Grove**, and **Copy Link** button updates automatically.
- Update film chapters (`FILM_CHAPTERS`), gift prices/items (`GIFT_PRESETS`), and install steps (`INSTALL_GUIDES`) in the same file.

---

## Deployment Options (Vercel, AWS, or GCP)

Because the website is 100% static (`dist/`), it deploys in under a minute on any cloud host:

1. **Vercel (Currently Active):** Connected to `MuhammadRoshan-S/Friend-Grove-Website` (`main`). Every `git push origin main` automatically runs `npm run build` and deploys `dist/` via `vercel.json`.
2. **AWS Amplify or AWS S3 + CloudFront:**
   - **Amplify:** Connect the GitHub repo → Build command `npm ci && npm run build` → Output directory `dist`.
   - **S3 + CloudFront:** Run `npm run build`, sync `dist/` to an S3 bucket fronted by CloudFront (`aws s3 sync dist/ s3://<website-bucket> --delete`), set default root object to `index.html`.
3. **GCP Firebase Hosting or Cloud Storage + Cloud CDN:**
   - Run `npm run build` and deploy `dist/` via `firebase deploy --only hosting` or `gcloud storage rsync -r dist/ gs://<website-bucket>`.
