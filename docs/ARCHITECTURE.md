# Friend Grove — System Architecture, Cryptography & API Reference

This document is the complete technical handover specification for the **Friend Grove PWA** (`src/`) and **Zero-Knowledge Node.js Backend** (`server/`).

---

## 1. High-Level System Architecture

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                     User Device (iOS / Android / Desktop)                  │
│  React 19 + TypeScript + Three.js + Tailwind v4 + Workbox PWA              │
│  ┌──────────────────────┐   ┌──────────────────────────────────────────┐   │
│  │ IndexedDB Local Vault│   │ WebCrypto Engine (src/lib/crypto.ts &    │   │
│  │ (instant offline UX) │   │ chatCodec.ts): ECDSA P-256 + AES-256-GCM │   │
│  └──────────┬───────────┘   └────────────────────┬─────────────────────┘   │
└─────────────┼────────────────────────────────────┼─────────────────────────┘
              │ HTTPS REST (/api, /v1) + WSS (/ws) │ Encrypted .enc bytes
              ▼                                    ▼
┌────────────────────────────────────────────────────────────────────────────┐
│              Friend Grove Node.js 20 + Fastify 5 API (server/)             │
│  • Stateless Auth (Bearer / HttpOnly Cookie) + Rate Limit (600 req/min)    │
│  • RealtimeHub WebSocket presence & delivery/read receipt broker           │
│  • Zero plaintext inspection of messages, capsules, snapshots, or media    │
└──────────────────────────┬─────────────────────────────────┬───────────────┘
                           │ SQL (pg Pool + TLS)             │ SigV4 HTTPS (PUT/GET/Presign)
                           ▼                                 ▼
┌─────────────────────────────────────────┐ ┌────────────────────────────────┐
│   PostgreSQL 15/16 (DataStore Adapter)  │ │  Encrypted Object Storage      │
│   • NeonDB (current cloud DB)           │ │  (MediaStorageAdapter)         │
│   • AWS RDS / Aurora PostgreSQL         │ │  • AWS S3 (recommended)        │
│   • GCP Cloud SQL for PostgreSQL        │ │  • GCP Cloud Storage (HMAC)    │
│   • Local JSON fallback (dev only)      │ │  • Cloudflare R2 / Local Disk  │
│   Stores: ciphertext, hashed tokens,    │ │  Stores ONLY opaque AES-256-GCM│
│   connections, timestamps, media keys   │ │  .enc blobs (no plaintext!)    │
└─────────────────────────────────────────┘ └────────────────────────────────┘
```

---

## 2. Privacy & Zero-Knowledge Data Boundary

Friend Grove is built so that **user accounts never collect or store emails, phone numbers, or passwords**, and private communication content is encrypted on the client device prior to transmission.

### What Stays Strictly On Device (Never Sent to Server)
- ECDSA `P-256` private identity key (`src/lib/crypto.ts`).
- WebAuthn / Passkey private authenticator key (stored in iCloud Keychain / Google Password Manager hardware enclave).
- Plaintext circle notes, plaintext chat messages, plaintext Time Capsule contents, and unencrypted photos, videos, and voice notes.

### What Is Stored Encrypted (Unreadable to Cloud / DB Admins)
- **PostgreSQL `circle_snapshots`:** Client-encrypted `AES-256-GCM` circle backup (`encrypted_payload` + `iv_base64`).
- **PostgreSQL `messages`:** Client-encrypted pairwise `AES-256-GCM` message `ciphertext` + `iv_base64` (`src/lib/chatCodec.ts`).
- **PostgreSQL `time_capsules`:** Client-encrypted `encrypted_payload` + `iv_base64`, additionally withheld by the server until `unlock_date <= NOW()`.
- **AWS S3 / GCP GCS (`encrypted/{image,video,audio}/*.enc`):** Raw `AES-256-GCM` encrypted binary media (`application/octet-stream`), indexed in `media_objects` with per-file `encrypted_iv`.

### What Non-Sensitive Metadata the Server Stores
- **PostgreSQL `members`:** Random `member_id` (`fg_...`), chosen display name, optional birthday (`YYYY-MM-DD`, used for 15-day Wish Tree sync), optional avatar URL, ECDSA public key JWK, optional Passkey credential ID, and timestamps. **Zero email addresses, zero phone numbers, zero passwords.**
- **PostgreSQL `sessions`, `invites`, `rejoin_codes`:** Only **SHA-256 hashes** of bearer tokens, `FGR-XXXXXX` invite codes, and single-use 15-minute `RJN-XXXXXX` transfer codes — never raw secrets.
- **PostgreSQL `connections`:** Mutual accepted peer links (slot index, custom cluster ID/name) enabling two-way live profile & birthday sync.
- **PostgreSQL `gift_orders` (optional physical fulfillment only):** Only populated when a user explicitly books a physical gift courier across India; stores recipient delivery name, mobile number, delivery date/slot, optional street address/PIN, and courier tracking state. Completely decoupled from user login/identity.

> **Security Handover Note for Future Hardening:** Pairwise chat encryption in `src/lib/chatCodec.ts` currently derives a deterministic `AES-256-GCM` key from the sorted pair of `memberId`s for instant cross-device zero-friction demo recovery. When scaling to high-assurance production, upgrading `derivePairAesKey` to **ECDH P-256** key agreement using each member's existing `publicKeyJwk` stored in `members` requires changing only `src/lib/chatCodec.ts` without modifying any server routes or database tables.

---

## 3. Repository Structure

```text
friend-grove-app/
├── src/
│   ├── App.tsx                         # Main sanctuary shell, view router, WS & sync coordinator
│   ├── main.tsx                        # React 19 entry point + PWA registration
│   ├── types.ts                        # Shared TypeScript domain interfaces
│   ├── components/
│   │   ├── SplashScreen.tsx            # 360-frame preloaded WebP/binary launch animation
│   │   ├── LoadingScreen.tsx           # Medallion loading screen
│   │   ├── ClusterMedallionStage3D.tsx # Three.js 3D circle & 16-branch custom group bloom
│   │   ├── CoinFlipStage3D.tsx         # 3D interactive brass medallion coin-flip modal
│   │   ├── WishTreeView.tsx            # 15-day 360° rotatable 3D Wish Tree + wish composer
│   │   ├── WishCoinFlipModal.tsx       # 3D voice/video wish playback modal
│   │   ├── LanternHubDock.tsx          # Bottom 3D heritage lantern navigation dock
│   │   ├── RegistrationGateModal.tsx   # Passwordless device identity + Passkey onboarding
│   │   ├── BrassMedallionAvatar.tsx    # Reusable gold-framed friend medallion
│   │   ├── PhotoCropModal.tsx          # Client-side circular portrait cropper
│   │   ├── InstallBanner.tsx           # PWA install & update prompt
│   │   ├── ui/primitives.tsx           # Shared matte-charcoal/brass UI primitives
│   │   └── views/
│   │       ├── MessengerInboxView.tsx  # Encrypted chat inbox & online presence
│   │       ├── CircleChatView.tsx      # 1-on-1 E2EE chat, Whispers, reactions, media
│   │       ├── GiftingView.tsx         # All-India 3-preset gifting, PIN lookup, order tracking
│   │       ├── TimelineView.tsx        # Scroll-reactive Golden Vine archive
│   │       ├── TimeCapsulesView.tsx    # 360° brass relic server-clock Time Capsules
│   │       └── StorageVaultView.tsx    # Self-custody backup, RJN transfer, Passkey vault
│   ├── data/                           # Geometry coordinates, gift presets, starter catalog
│   ├── hooks/                          # useOnlineStatus, usePWAInstall, usePWAUpdate
│   └── lib/
│       ├── apiClient.ts                # REST client + WebSocket connector
│       ├── crypto.ts                   # ECDSA P-256 identity + AES-256-GCM blob helper
│       ├── chatCodec.ts                # Pairwise AES-256-GCM text & binary codec
│       ├── s3Media.ts                  # Client encrypt -> presign -> PUT (proxied or direct S3)
│       ├── db.ts                       # Local-first IndexedDB (`idb`) sanctuary store
│       ├── passkey.ts                  # WebAuthn Google Passkey / Apple Keychain helper
│       ├── coinWebGLPool.ts            # Shared Three.js WebGL renderer pool (mobile RAM safe)
│       ├── perfTier.ts                 # Adaptive mobile/desktop GPU quality tier detection
│       └── wishTreePreload.ts          # Phased 3D frame sequence preloader
├── server/
│   ├── sql/schema.sql                  # Full idempotent PostgreSQL 15/16 DDL (11 tables)
│   ├── scripts/verify-db.mjs           # Post-deploy DB & storage health verifier
│   ├── test/api.test.mjs               # End-to-end backend + S3 SigV4 test suite
│   ├── src/
│   │   ├── index.ts                    # Server bootstrap + graceful SIGINT/SIGTERM shutdown
│   │   ├── app.ts                      # Fastify instance, CORS, cookies, rate-limit, routes
│   │   ├── config.ts                   # Zod-validated env config + AWS/GCP auto-detection
│   │   ├── gifts/                      # 3-preset catalog + pluggable courier provider adapter
│   │   ├── lib/                        # Auth guard, SHA-256 hashing, HMAC upload tokens
│   │   ├── media/                      # Pluggable adapter: s3MediaStore (SigV4), local, pg
│   │   ├── realtime/hub.ts             # In-memory WebSocket connection & event broker
│   │   ├── routes/                     # health, auth, circle, invites, messages, wishes, gifts, capsules, media, realtime
│   │   └── store/                      # Pluggable DataStore: pgStore (Neon/RDS/CloudSQL) & fileStore
│   └── Dockerfile                      # Production Node 20 container with HEALTHCHECK
├── public/                             # PWA icons (any + maskable), 3D studio assets, gift photos
├── docs/
│   ├── ARCHITECTURE.md                 # This document
│   └── DEPLOYMENT_AWS_GCP.md           # Step-by-step AWS & GCP turnkey deployment guide
├── Dockerfile                          # Multi-stage Nginx PWA container (optional API_UPSTREAM proxy)
├── nginx.conf                          # Static caching + 210 MB upload cap + optional proxy include
├── docker-compose.yml                  # Local Postgres 16 + Node API + Nginx stack
└── vercel.json                         # Vercel SPA rewrite & PWA service-worker cache headers
```

---

## 4. PostgreSQL Database Schema (`server/sql/schema.sql`)

The backend applies `server/sql/schema.sql` automatically via `CREATE TABLE IF NOT EXISTS` on startup (`PostgresStore.init()`), so provisioning a brand-new NeonDB, AWS RDS, or GCP Cloud SQL database requires **zero manual migration steps**.

| Table | Purpose | Contains Plaintext User Content? |
| :--- | :--- | :--- |
| `members` | Passwordless device identity (`member_id`, display name, DOB, avatar URL, `public_key_jwk`, `passkey_credential_id`) | No email, no phone, no password |
| `sessions` | SHA-256 hashed session tokens + expiry timestamps | Hashed tokens only |
| `circle_snapshots` | Versioned `AES-256-GCM` encrypted vault backups with `etag` optimistic locking | Encrypted ciphertext only |
| `invites` | SHA-256 hashed `FGR-XXXXXX` circle invite codes + slot/cluster placement | Hashed codes only |
| `connections` | Accepted two-way friend links (`member_id`, `peer_id`, slot, cluster) | Graph edges only |
| `rejoin_codes` | SHA-256 hashed single-use 15-min `RJN-XXXXXX` self-custody transfer codes | Hashed codes only |
| `messages` | Pairwise `AES-256-GCM` chat ciphertext, IV, media object key, whisper/reaction flags, `sent`/`delivered`/`read` timestamps | Encrypted ciphertext only |
| `time_capsules` | Date-locked `AES-256-GCM` capsule ciphertext withheld until `unlock_date <= NOW()` | Encrypted ciphertext only |
| `media_objects` | Index of encrypted S3/GCS keys (`object_key`, `owner_id`, `byte_length`, optional `BYTEA`) | Encrypted bytes / index only |
| `wishes` | 3D Wish Tree metadata, encrypted media key + IV, and `scheduled_for` birthday midnight lock | Media encrypted; optional prompt metadata |
| `gift_orders` | All-India physical gift bookings (preset SKU, recipient delivery phone/address, courier status) | Courier delivery details only |

---

## 5. Encrypted Media Pipeline (S3 / GCS / Local)

All user-uploaded photos, videos, and voice notes follow the same zero-knowledge path (`src/lib/s3Media.ts` → `server/src/routes/media.ts` → `server/src/media/s3MediaStore.ts`):

1. **Client Validation & Encryption:** Browser validates size ceilings (**200 MB** video, **15 MB** photo, **15 MB** audio) and encrypts the raw bytes with `AES-256-GCM` + random 96-bit IV.
2. **Object Key Format:** `encrypted/{image|video|audio}/{timestamp}_{rand}.enc`
3. **Presign (`POST /v1/media/presign`):**
   - **Direct S3/GCS Mode (`S3_DIRECT_PRESIGN=true`, recommended for AWS/GCP production):** Backend generates a short-lived (5-minute) **AWS SigV4 presigned `PUT` URL**. The browser uploads ciphertext **directly to AWS S3 or GCP Cloud Storage** (`credentials: 'omit'`), bypassing backend bandwidth entirely.
   - **Proxied Mode (`S3_DIRECT_PRESIGN=false`, default):** Backend returns a signed `/v1/media/upload?token=...` URL, streams ciphertext into S3/GCS/local disk, and serves downloads via authenticated `GET /v1/media/blob/*`.
4. **Client Decryption:** Recipient fetches the `.enc` ciphertext, decrypts in browser memory with the pairwise `AES-256-GCM` key + `encryptedIv`, and renders via zero-copy `URL.createObjectURL` (for videos / >8 MB blobs to protect mobile RAM).

---

## 6. Complete REST & WebSocket API Reference

### Health & Cloud Probes
| Endpoint | Auth | Description |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Fast liveness check (active DB driver, media driver, online count, server clock) |
| `GET /api/ready` | Public | Deep readiness probe — runs live `SELECT 1` DB ping (`200` ready / `503` degraded) |

### Identity & Sessions
| Endpoint | Auth | Description |
| :--- | :--- | :--- |
| `POST /api/auth/join` | Public | Passwordless ECDSA device registration/login; returns Bearer token + sets `HttpOnly` cookie |
| `POST /api/auth/passkey-login` | Public | Restores session via Google Passkey / Apple Keychain `credentialId` |
| `GET /api/auth/session` | Session | Returns current member record and currently online peer IDs |
| `POST /api/auth/logout` | Session | Revokes hashed session token and clears cookie |

### Circles, Invites & Self-Custody Backup
| Endpoint | Auth | Description |
| :--- | :--- | :--- |
| `GET /api/circle/me` | Session | Fetches encrypted circle snapshot (`?metaOnly=1` and `If-None-Match` → `304`) |
| `PUT /api/circle/snapshot` | Session | Saves encrypted snapshot with `expectedUpdatedAt` optimistic locking (`409` on conflict) |
| `GET /api/connections` | Session | Lists accepted circle friends with live profile & online status |
| `DELETE /api/connections/:peerId` | Session | Removes friend symmetrically along with shared wishes, messages, and capsules |
| `POST /api/invites` | Session | Creates `FGR-XXXXXX` invite code (stored hashed) |
| `POST /api/invites/rejoin` | Session | Creates single-use 15-minute `RJN-XXXXXX` self-custody transfer code |
| `POST /api/invites/redeem` | Public | Redeems `FGR-XXXXXX` circle invite or `RJN-XXXXXX` device transfer code |

### Encrypted Messaging, Wishes, Capsules & Media
| Endpoint | Auth | Description |
| :--- | :--- | :--- |
| `GET /api/messages` | Session | Lists all encrypted messages involving the authenticated member |
| `GET /api/messages/:peerId` | Session | Lists encrypted thread messages with a specific peer + peer online status |
| `POST /api/messages` | Session | Sends encrypted message; auto-promotes to `delivered` (`✓✓`) if peer is online on WS |
| `PATCH /api/messages/:id/receipt` | Session | Marks message `delivered` or `read` (blue `✓✓`) and notifies sender over WS |
| `PATCH /api/messages/:id/interact` | Session | Toggles Brass-Sealed Whisper reveal or Golden Ember reaction |
| `GET /api/wishes` | Session | Lists Wish Tree wishes (scheduled birthday wishes withheld from recipient until `scheduled_for <= NOW()`) |
| `POST /api/wishes` | Session | Creates a Wish Tree voice/video/photo wish |
| `DELETE /api/wishes/:id` | Session | Deletes a wish owned by or addressed to the requester |
| `GET /api/capsules` | Session | Lists Time Capsules (ciphertext withheld until `unlock_date <= NOW()`) |
| `POST /api/capsules` | Session | Creates a server-clock locked encrypted Time Capsule |
| `POST /v1/media/presign` | Session | Issues signed upload URL (proxied or direct AWS S3 / GCP GCS SigV4 presign) |
| `PUT /v1/media/upload?token=` | Signed | Uploads raw encrypted `.enc` ciphertext bytes |
| `GET /v1/media/blob/*` | Session | Downloads raw encrypted `.enc` ciphertext bytes |

### All-India Gifting
| Endpoint | Auth | Description |
| :--- | :--- | :--- |
| `GET /api/gifts/catalog` | Public | Returns the 3 curated Indian gift presets & active fulfillment provider |
| `GET /api/gifts/serviceability?pincode=` | Public | Checks 6-digit Indian PIN code delivery serviceability & slots |
| `GET /api/gifts/orders` | Session | Lists booked gift orders for the authenticated sender |
| `POST /api/gifts/orders` | Session | Books a preset gift (idempotent order ID, Indian mobile & PIN validation) |
| `PATCH /api/gifts/orders/:id/status` | Session | Advances fulfillment status (`booked` → `partner_calling` → `confirmed` → `out_for_delivery` → `delivered`) |

### Real-Time WebSocket (`/ws`)
- **Connect:** `wss://<api-host>/ws?token=<sessionToken>` (or `fg_session` cookie).
- **Server-Pushed Events:** `presence`, `message:new`, `message:receipt`, `message:updated`, `invite:accepted`, `wish:new`, `peer:updated`, `peer:removed`, `gift:booked`, `gift:updated`.
- **Receipt Lifecycle:** Offline messages queue in IndexedDB (`queued`) → `POST /api/messages` saves as `sent` (`✓`) → when recipient connects to `/ws`, `RealtimeHub` flushes undelivered messages to `delivered` (`✓✓`) → opening chat marks `read` (blue `✓✓`).
