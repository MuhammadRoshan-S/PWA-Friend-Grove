# Friend Grove — Mobile-First Zero-Knowledge Private Sanctuary PWA & Cloud Backend

**Friend Grove** is an installable, mobile-first **Progressive Web App (PWA)** paired with a **Zero-Knowledge End-to-End Encrypted Node.js + TypeScript Backend**, built for intimate close friendships without public feeds, ads, emails, phone numbers, or cloud-readable user data.

Designed for **zero-code cloud portability**: currently running on **NeonDB (PostgreSQL)**, and ready out-of-the-box to deploy on **AWS** (S3 + RDS/Neon + App Runner/ECS/EC2) or **GCP** (Cloud Storage HMAC + Cloud SQL/Neon + Cloud Run) purely via environment variables.

---

## Core Privacy Guarantee (Zero-Knowledge Architecture)

1. **No Email, No Phone Number, No Password for User Accounts:**
   Users register purely with a device-generated **ECDSA `P-256` cryptographic identity** (`fg_...`) backed by optional **Google Passkey / Apple Keychain (WebAuthn)** biometric recovery. The `members` table has **no email column, no phone column, and no password column**.
2. **Client-Side `AES-256-GCM` End-to-End Encryption:**
   Private chat messages, photos, videos (up to 200 MB), voice notes, Wish Tree audio/video keepsakes, circle snapshots, and Time Capsules are **encrypted on the user's device via WebCrypto before leaving the browser**.
3. **Opaque Cloud Object Storage (AWS S3 / GCP GCS):**
   Media files uploaded to S3/GCS are stored strictly as opaque `.enc` ciphertext bytes (`application/octet-stream`) under `encrypted/{image,video,audio}/*.enc`. Even with full bucket and database access, no cloud admin or third party can view media or read encrypted messages.
4. **Self-Custody Device Transfer:**
   Moving to a new device uses a single-use, 15-minute `RJN-XXXXXX` code generated on the user's own device (stored server-side only as a SHA-256 hash).
5. **Physical Gifting Scope Note:**
   The optional **All-India Gifting** feature collects a recipient's delivery name, phone number, and optional street address/PIN *only* when a user actively books a physical gift courier (`gift_orders` table), completely separate from user accounts and encrypted chat/media.

---

## How the App Works (Features Overview)

| Feature | How It Works |
| :--- | :--- |
| **3D Inner Circle & 4 Custom Groups** | 8 forged 3D brass medallions along sculpted golden branches for your closest friends, plus 4 expandable outer custom circles (up to 16 friends each = 64 additional friends) with animated 3D bloom transitions. |
| **3D Medallion Coin-Flip** | Tap any friend's medallion for an interactive 3D WebGL brass coin flip displaying profile details, birthday countdown, quick chat, WhatsApp share, and **Send Gift** shortcut. |
| **Encrypted 1-on-1 Private Chat** | Real-time WebSocket private messaging with pairwise `AES-256-GCM` encryption, offline IndexedDB outbox (`queued` → `sent ✓` → `delivered ✓✓` → `read blue ✓✓`), **Brass-Sealed Whispers** (tap-to-reveal), **Golden Ember** reactions, and encrypted photo/video/voice attachments. |
| **15-Day 3D Wish Tree** | Friends whose birthdays arrive within 15 days bloom automatically on an interactive 360° 3D Wish Tree. Record encrypted voice, photo, or video wishes and schedule them to unlock strictly at **12:00 AM** on their birthday (enforced server-side via `scheduled_for <= NOW()`). |
| **All-India Curated Gifting** | 3 curated luxury presets (*Golden Truffle Box*, *Roses & Ferrero Combo*, *Celebration Cake Hamper*) with live 6-digit Indian PIN code serviceability lookup, optional full address entry or delivery-partner phone coordination, and live order status tracking. |
| **Golden Vine Timeline** | A dedicated scroll-reactive archive separating birthday wishes and voice keepsakes from everyday chat noise. |
| **360° Server-Clock Time Capsules** | Lock encrypted memories inside a rotatable 360° brass relic. Ciphertext is withheld by the server until `unlock_date <= NOW()` on the server clock. |
| **Self-Custody Sanctuary Vault** | Local-first IndexedDB storage for instant offline startup, encrypted cloud backup sync (optimistic locking + ETag `304`), Passkey sign-in/restore, and one-tap JSON vault export. |

---

## Complete Technology Stack

### Frontend PWA (`src/`, `public/`)
- **Core Framework:** React 19, TypeScript 5.7, Vite 6
- **Styling & Motion:** Tailwind CSS v4 (`@tailwindcss/vite`), GSAP 3.15, Lucide React icons, custom dark-studio brass/emerald design tokens (`.superdesign/design_iterations/theme_1.css`)
- **3D Graphics:** Three.js 0.187 with shared WebGL context pooling (`src/lib/coinWebGLPool.ts`), 360° preloaded binary frame sequences (`public/assets/seq/c00..c11.bin`), and studio WebP sprites
- **PWA & Offline Storage:** `vite-plugin-pwa` (Workbox `generateSW`, auto-update service worker, install prompts, iOS & Android adaptive/maskable icons), IndexedDB via `idb` 8
- **Client Cryptography & Auth:** Browser WebCrypto API (`ECDSA P-256` identity keys, `AES-256-GCM` E2EE encryption), WebAuthn Passkeys (`src/lib/passkey.ts`)

### Backend Server (`server/`)
- **Runtime & Framework:** Node.js 20+ (ESM), TypeScript 5.7, Fastify 5.2
- **Plugins:** `@fastify/websocket` (real-time presence & delivery/read receipts), `@fastify/cors`, `@fastify/cookie`, `@fastify/rate-limit` (600 req/min)
- **Validation:** Zod 3.24 strict request/environment schema validation
- **Database:** PostgreSQL (`pg` 8.14) — runs seamlessly on **NeonDB**, **AWS RDS / Aurora**, or **GCP Cloud SQL** (schema auto-applied from `server/sql/schema.sql`), with zero-config local JSON fallback (`server/data/vault-store.json`) when `DATABASE_URL` is omitted
- **Object Storage:** Native zero-dependency **AWS Signature Version 4 (SigV4)** S3-compatible adapter (`server/src/media/s3MediaStore.ts`) supporting **AWS S3** (including STS/IAM session tokens & direct browser presigned uploads), **GCP Cloud Storage** (HMAC S3 interoperability), **Cloudflare R2**, local disk, or PostgreSQL `BYTEA`
- **Testing:** Built-in `node:test` integration test suite (`server/test/api.test.mjs`)

### Deployment & Containers
- **Frontend:** `Dockerfile` (multi-stage Node 20 → Nginx 1.27 Alpine with optional `API_UPSTREAM` proxy & 210 MB upload cap), `vercel.json`, `public/_redirects` (Cloudflare Pages / Netlify)
- **Backend:** `server/Dockerfile` (multi-stage Node 20 Alpine with native `HEALTHCHECK` on `/api/health`)
- **Local Full Stack:** `docker-compose.yml` (PostgreSQL 16 + Node API + Nginx PWA)

---

## Quick Start

### 1. Full-Stack Local Development (Frontend + Backend)
```bash
npm install
npm run install:server
npm run dev
```
Starts both the React PWA (`http://localhost:5173`) and Node.js Fastify backend (`http://localhost:8080`, proxied transparently under `/api`, `/v1`, and `/ws`).

### 2. Frontend Only (100% Offline / IndexedDB Mode)
```bash
npm run dev:web
```

### 3. Production Docker Stack (PostgreSQL 16 + API + Nginx PWA)
```bash
docker compose up --build
```
- **PWA App:** `http://localhost:3000`
- **API Health / Readiness:** `http://localhost:8080/api/health` and `http://localhost:8080/api/ready`

---

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Run React PWA (`:5173`) + Fastify backend (`:8080`) together |
| `npm run dev:web` | Run Vite frontend dev server only |
| `npm run dev:server` | Run Fastify backend in watch mode (`tsx watch`) |
| `npm run build` | Type-check and build production PWA bundle (`dist/`) |
| `npm run build:server` | Compile backend TypeScript to `server/dist/` |
| `npm run build:all` | Build both frontend PWA and Node.js backend |
| `npm run typecheck:all` | Strict TypeScript checks across frontend and backend |
| `npm run test:server` | Run backend automated API & S3 SigV4 test suite |
| `npm run db:verify` | Verify live PostgreSQL connection, schema initialization, and active media driver |

---

## Handover Documentation

- **System Architecture, E2EE Cryptography, Schema & Full API Reference:** [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- **Step-by-Step AWS & GCP Deployment Guide (NeonDB / RDS / Cloud SQL + S3 / GCS):** [docs/DEPLOYMENT_AWS_GCP.md](./docs/DEPLOYMENT_AWS_GCP.md)
- **Friend Grove Promotional Website Documentation (Vercel):** [docs/WEBSITE.md](./docs/WEBSITE.md)
- **PostgreSQL Production Schema:** [server/sql/schema.sql](./server/sql/schema.sql)
- **Environment Templates:** [.env.example](./.env.example) and [server/.env.example](./server/.env.example)
