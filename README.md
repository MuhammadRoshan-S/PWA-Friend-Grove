# Friend Grove — Mobile-First Private Sanctuary PWA & Node.js Backend

A mobile-first, installable **Progressive Web App (PWA)** and **Node.js + TypeScript Zero-Knowledge E2EE Backend** designed for intimate close friendships — featuring an interactive 3D Circle, 3D Wish Tree voice keepsakes, scroll-reactive Timeline, 60 FPS 3D Time Capsules, dark-studio Private 1-on-1 Chat (with live delivery/read ticks, Brass-Sealed Whispers, and Golden Ember reactions), and a Self-Custody Sanctuary Vault.

---

## Tech Stack

- **Frontend PWA**: React 19, TypeScript, Vite 6, Tailwind CSS v4, Three.js, GSAP, IndexedDB (`idb`), WebCrypto (`ECDSA P-256` + `AES-256-GCM`), `vite-plugin-pwa`
- **Backend Server (`server/`)**: Node.js 20, TypeScript, Fastify 5, `@fastify/websocket`, Zod validation, PostgreSQL (`pg`) with zero-config JSON file fallback for instant local development
- **Design System**: Dark-studio matte charcoal (`#121616`), antique 18K brushed-brass (`#D6B15E`), deep forest-emerald (`#52B07A`), and unified `Plus Jakarta Sans` typography

---

## Quick Start

### 1. Run Full-Stack Locally (React PWA + Node.js Backend in One Command)
```bash
npm install
npm run install:server
npm run dev
```
This starts **both** the React PWA (`http://localhost:5173`) and the Node.js Fastify backend (`http://localhost:8080`, proxied automatically under `/api`, `/v1`, and `/ws`).

### 2. Run Frontend PWA Only (100% Local Offline / IndexedDB Mode)
```bash
npm run dev:web
```

### 3. Run Full Production Stack with PostgreSQL (Docker Compose)
```bash
docker compose up --build
```
- **PWA Frontend**: `http://localhost:3000`
- **Node.js API & WebSockets**: `http://localhost:8080/api/health`
- **PostgreSQL 16**: `localhost:5432` (schema auto-applied from `server/sql/schema.sql`)

---

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start **both** React PWA (`:5173`) + Node.js backend (`:8080`) together |
| `npm run dev:web` | Start Vite frontend dev server only (`:5173`) |
| `npm run dev:server` | Start Node.js Fastify backend only (`:8080`) |
| `npm run build` | Type-check and build production PWA bundle (`dist/`) |
| `npm run build:server` | Compile Node.js TypeScript backend (`server/dist/`) |
| `npm run build:all` | Build both frontend PWA and Node.js backend |
| `npm run typecheck:all` | Strict TypeScript verification across frontend and backend |

---

## Documentation & Deployment

- **Architecture, E2EE Security Model & Full API Spec**: [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- **PostgreSQL Production Schema**: [server/sql/schema.sql](./server/sql/schema.sql)
- **Frontend Deploy**: Ready for Vercel (`vercel.json`), Cloudflare Pages (`public/_redirects`), or Docker/Cloud Run (`Dockerfile` + `nginx.conf`)
- **Backend Deploy**: Ready for Google Cloud Run, Render, Fly.io, or AWS App Runner (`server/Dockerfile`)
