# Friend Grove — System Architecture & API Specification

## 1. Zero-Knowledge Privacy Model

Friend Grove is architected so the server acts strictly as an **authenticated encrypted relay and sync store**:

- **Passwordless Device Identity**: Each device generates an ECDSA `P-256` keypair via WebCrypto (`src/lib/crypto.ts`). No emails, phone numbers, or passwords are stored.
- **Client-Side AES-256-GCM Encryption**: Photos, videos, voice notes, circle snapshots, and Time Capsule payloads are encrypted on the user's phone *before* upload. Decryption keys never leave user devices.
- **Self-Custody Device Transfer**: Moving to a new phone uses a single-use, 15-minute `RJN-XXXXXX` code generated on the user's own device (stored server-side only as a SHA-256 hash). No third party or friend ever holds backup access to private data.
- **Server-Clock Time Capsules**: Sealed capsule ciphertext is withheld by `GET /api/capsules` until `unlock_date <= NOW()` on the server clock.

---

## 2. Repository Structure

```text
friend-grove-app/
├── src/                        # Mobile-first React 19 + TypeScript + Three.js PWA
│   ├── components/             # 3D Circle, Wish Tree, Lantern Hub, Modals
│   │   ├── ui/                 # Shared dark-studio UI primitives
│   │   └── views/              # Private Chat, Timeline, Time Capsules, Settings Vault
│   ├── data/                   # Geometry maps, starter catalog, animation tracks
│   ├── hooks/                  # PWA install, update, and online status hooks
│   └── lib/                    # IndexedDB vault, WebCrypto E2EE, API/WS client, WebGL pool
├── server/                     # Node.js 20 + TypeScript + Fastify Backend
│   ├── sql/schema.sql          # Production PostgreSQL DDL schema
│   ├── src/
│   │   ├── config.ts           # Zod-validated environment configuration
│   │   ├── lib/                # SHA-256 hashing, HMAC presign tokens, auth guard
│   │   ├── media/              # Pluggable MediaStorageAdapter: local disk, PG BYTEA, S3/GCS/R2 SigV4
│   │   ├── realtime/hub.ts     # WebSocket presence + live receipt broadcaster
│   │   ├── routes/             # health, auth, circle, invites, messages, wishes, capsules, media, ws
│   │   └── store/              # Dual DataStore: Zero-config JSON (dev) & PostgreSQL (Neon/AWS RDS/GCP Cloud SQL)
│   └── Dockerfile              # Production Node 20 container (Cloud Run / Render / Fly.io)
├── public/                     # PWA icons, manifest assets, 3D WebP/binary studio sprites
├── docs/ARCHITECTURE.md        # Architecture & API documentation
├── docker-compose.yml          # Full local Postgres + Node.js API + Nginx PWA stack
└── Dockerfile                  # Production Nginx PWA container
```

---

## 3. REST & WebSocket API Reference

| Method & Endpoint | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Health check, active storage driver (`json-file` or `postgres`), server clock, online count |
| `POST /api/auth/join` | Public | Passwordless ECDSA device join; sets `HttpOnly` `fg_session` cookie & returns Bearer token |
| `GET /api/auth/session` | Session | Returns authenticated member record & online member IDs |
| `POST /api/auth/logout` | Session | Revokes session hash and clears cookie |
| `GET /api/circle/me` | Session | Returns encrypted circle snapshot; supports `?metaOnly=1` and `If-None-Match` (`304`) |
| `PUT /api/circle/snapshot` | Session | Updates encrypted snapshot with `expectedUpdatedAt` optimistic locking (`409` on conflict) |
| `POST /api/invites` | Session | Generates `FGR-XXXXXX` circle invite code (only SHA-256 hash stored) |
| `POST /api/invites/rejoin` | Session | Generates single-use 15-min self-custody `RJN-XXXXXX` device-transfer code |
| `POST /api/invites/redeem` | Public | Redeems `FGR-XXXXXX` invite or single-use `RJN-XXXXXX` device transfer code |
| `GET /api/messages/:peerId` | Session | Lists encrypted thread messages + live peer online/last-seen status |
| `POST /api/messages` | Session | Sends encrypted message; auto-promotes to `delivered` (`✓✓`) if peer is online via WS |
| `PATCH /api/messages/:id/receipt` | Session | Recipient acknowledges `delivered` (`✓✓`) or `read` (blue `✓✓`) and notifies sender live |
| `PATCH /api/messages/:id/interact` | Session | Updates Brass-Sealed Whisper reveal state or Golden Ember reaction |
| `GET /api/capsules` | Session | Lists Time Capsules; withholds ciphertext while `unlockDate > serverTime` |
| `POST /api/capsules` | Session | Creates a server-clock locked encrypted Time Capsule |
| `POST /v1/media/presign` | Session | Issues signed short-lived upload URL for client-encrypted media (`AES-256-GCM`) |
| `PUT /v1/media/upload?token=` | Signed | Stores raw encrypted ciphertext bytes (`application/octet-stream`, 25 MB limit) |
| `GET /v1/media/blob/*` | Session | Downloads encrypted ciphertext blob |
| `GET /ws` | Session | Real-time WebSocket stream for presence dots, instant delivery, and read receipts |

---

## 4. Real-Time Delivery & Read Receipt Flow

1. **Sender Offline**: Frontend queues message locally in IndexedDB (`queued`, amber clock) and auto-flushes when the browser fires `online`.
2. **Sender Online, Recipient Offline**: `POST /api/messages` persists with `deliveryStatus: 'sent'` (single tick `✓`).
3. **Recipient Connects (`/ws`)**: `RealtimeHub` automatically flushes all pending `'sent'` messages for that member, upgrades them to `'delivered'` (double tick `✓✓`), and notifies the sender live.
4. **Recipient Reads Message**: Client sends `PATCH /api/messages/:id/receipt` (`{ status: 'read' }`) or WS `{ type: 'receipt:read', messageId }`; server upgrades to `'read'` and pushes the luminous blue double-tick update to the sender.

---

## 5. Cloud Portability (Neon Demo → AWS / GCP Production)

Both database persistence (`server/src/store/`) and encrypted media storage (`server/src/media/`) sit behind clean TypeScript interfaces controlled purely by `server/.env`:

| Target Environment | `DATABASE_URL` | `MEDIA_STORAGE_DRIVER` | Extra Env Vars |
| :--- | :--- | :--- | :--- |
| **Current Demo (Neon + PC Media)** | Neon PostgreSQL URL | `local` (or `postgres`) | `MEDIA_STORAGE_DIR=./data/media` |
| **AWS Production (ECS/EC2 + RDS + S3)** | AWS RDS PostgreSQL URL | `s3` | `S3_ENDPOINT=https://s3.<region>.amazonaws.com`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` |
| **GCP Production (Cloud Run + Cloud SQL + GCS)** | GCP Cloud SQL PostgreSQL URL | `s3` | `S3_ENDPOINT=https://storage.googleapis.com`, `S3_REGION=auto`, `S3_BUCKET`, GCS HMAC `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` |
| **Cloudflare R2** | Any PostgreSQL URL | `s3` | `S3_ENDPOINT=https://<acct>.r2.cloudflarestorage.com`, `S3_REGION=auto`, R2 keys |

No frontend or route code changes are required to switch between any of these providers.
