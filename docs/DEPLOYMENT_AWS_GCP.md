# Friend Grove — Turnkey AWS & GCP Deployment Guide

This guide allows any developer to deploy **Friend Grove PWA** to **AWS** or **GCP** **without changing any application source code**. All storage drivers (PostgreSQL + S3/GCS) and runtime behaviors are controlled strictly through environment variables.

---

## 1. Choose Your Cloud Topology

| Topology | Frontend PWA | Node.js API + WebSockets | PostgreSQL Database | Encrypted Media Bucket |
| :--- | :--- | :--- | :--- | :--- |
| **A. Fastest Launch (Keep NeonDB)** | Vercel or AWS Amplify | AWS App Runner / ECS or GCP Cloud Run | **Existing NeonDB** (`DATABASE_URL` as-is) | **AWS S3** or **GCP Cloud Storage** |
| **B. 100% AWS Production** | AWS Amplify or S3 + CloudFront | AWS ECS Fargate (with ALB) or AWS App Runner | AWS RDS PostgreSQL 16 (or Aurora) | **AWS S3** (private bucket, SigV4) |
| **C. 100% GCP Production** | Firebase Hosting or Cloud Run | **GCP Cloud Run** (with session affinity) | **GCP Cloud SQL** PostgreSQL 16 | **GCP Cloud Storage** (HMAC S3-compat) |
| **D. Single VM (EC2 / Compute Engine)** | Nginx (`docker compose`) | Node API (`docker compose`) | NeonDB / RDS / Cloud SQL (or Docker PG) | **AWS S3** or **GCP Cloud Storage** |

> **WebSockets Note:** Friend Grove uses WebSockets (`/ws`) for live online dots and instant delivery/read ticks. On **AWS**, **ECS Fargate + Application Load Balancer (ALB)**, **Elastic Beanstalk**, or **EC2 + Nginx** natively support long-lived WebSockets (AWS App Runner supports HTTP/1.1 cleanly and also works with REST polling fallback). On **GCP**, **Cloud Run** natively supports WebSockets up to 60 minutes per connection when `--timeout=3600` and `--session-affinity` are enabled.

---

## 2. Step-by-Step Deployment on AWS

### Step 2.1 — Create the Private AWS S3 Bucket (Encrypted Media)

All photos, videos, and voice notes are encrypted client-side (`AES-256-GCM`) before upload and stored as opaque `.enc` files under `encrypted/*`.

1. Open **AWS Console → S3 → Create bucket**:
   - **Bucket name:** e.g. `friend-grove-prod-media`
   - **AWS Region:** e.g. `ap-south-1` (Mumbai — lowest latency for India)
   - **Block all public access:** **Enabled (Keep Checked)** — the bucket must stay 100% private.
   - **Default encryption:** SSE-S3 (AES-256) or SSE-KMS (adds defense-in-depth at rest on top of client-side E2EE).
2. *(Required if using `S3_DIRECT_PRESIGN=true` so browsers upload encrypted media directly to S3 with zero backend bandwidth cost)* Open **Bucket → Permissions → Cross-origin resource sharing (CORS)** and paste:
   ```json
   [
     {
       "AllowedHeaders": ["Content-Type"],
       "AllowedMethods": ["PUT", "GET", "HEAD"],
       "AllowedOrigins": [
         "https://your-pwa-domain.com",
         "https://friend-grove.vercel.app"
       ],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```
3. Create a least-privilege **IAM User / Policy** scoped strictly to `encrypted/*`:
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "FriendGroveEncryptedMediaOnly",
         "Effect": "Allow",
         "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
         "Resource": "arn:aws:s3:::friend-grove-prod-media/encrypted/*"
       }
     ]
   }
   ```
4. Generate Access Keys (`AKIA...` + secret) — or attach the policy to an IAM Role and pass `S3_SESSION_TOKEN` if using temporary STS credentials.

> **Zero-config AWS endpoint:** Leave `S3_ENDPOINT` blank on AWS. The server automatically resolves `https://s3.<S3_REGION>.amazonaws.com` and uses AWS virtual-hosted URLs (`<bucket>.s3.<region>.amazonaws.com`).

---

### Step 2.2 — PostgreSQL Database (Keep NeonDB or Switch to AWS RDS)

- **Option 1 — Keep Existing NeonDB (Fastest):** Copy your existing `DATABASE_URL` directly into AWS secrets/env vars. Zero migration needed.
- **Option 2 — Move to AWS RDS PostgreSQL 16:**
  1. Create an **AWS RDS PostgreSQL 16** instance in the same region (`ap-south-1`) with SSL enabled.
  2. Set `DATABASE_URL`:
     ```text
     postgresql://<db_user>:<db_pass>@<rds-endpoint>.ap-south-1.rds.amazonaws.com:5432/friendgrove?sslmode=require
     ```
  3. **Schema auto-applies on startup:** The first time the Node.js server starts, `server/sql/schema.sql` creates all 11 tables and indexes automatically (`CREATE TABLE IF NOT EXISTS`).
  4. *(Optional)* To copy existing data from NeonDB to AWS RDS:
     ```bash
     pg_dump "$NEON_DATABASE_URL" --no-owner --no-acl -Fc -f friendgrove.dump
     pg_restore --dbname="$RDS_DATABASE_URL" --no-owner --no-acl --clean --if-exists friendgrove.dump
     ```

---

### Step 2.3 — Deploy the Backend Container (`server/Dockerfile`) on AWS

Build and push `server/Dockerfile` to **AWS ECR**, then deploy to **AWS ECS Fargate (with ALB for WebSockets)** or **AWS App Runner**:

```bash
# 1. Build & push server container to AWS ECR
aws ecr create-repository --repository-name friend-grove-api --region ap-south-1
aws ecr get-login-password --region ap-south-1 | docker login --username AWS --password-stdin <ACCOUNT_ID>.dkr.ecr.ap-south-1.amazonaws.com
docker build -t friend-grove-api ./server
docker tag friend-grove-api:latest <ACCOUNT_ID>.dkr.ecr.ap-south-1.amazonaws.com/friend-grove-api:latest
docker push <ACCOUNT_ID>.dkr.ecr.ap-south-1.amazonaws.com/friend-grove-api:latest
```

Configure these environment variables on your ECS Task Definition / App Runner Service (store secrets in **AWS Secrets Manager**):

```env
NODE_ENV=production
HOST=0.0.0.0
PORT=8080
CORS_ORIGINS=https://app.yourdomain.com
COOKIE_SAME_SITE=none
APP_SECRET=<64-hex-char-random-secret>
DATABASE_URL=postgresql://...rds.amazonaws.com:5432/friendgrove?sslmode=require
PG_POOL_MAX=15
MEDIA_STORAGE_DRIVER=s3
S3_REGION=ap-south-1
S3_BUCKET=friend-grove-prod-media
S3_ACCESS_KEY_ID=AKIA...
S3_SECRET_ACCESS_KEY=...
S3_DIRECT_PRESIGN=true
MAX_VIDEO_UPLOAD_MB=200
MAX_IMAGE_UPLOAD_MB=15
MAX_AUDIO_UPLOAD_MB=15
```

Configure your **ALB Target Group / ECS Health Check**:
- **Liveness Path:** `GET /api/health` (expected `200`)
- **Readiness Path:** `GET /api/ready` (verifies live PostgreSQL `SELECT 1`, expected `200`)
- **Port:** `8080`
- **ALB Idle Timeout:** `120`–`300` seconds (keeps WebSockets healthy).

---

### Step 2.4 — Deploy the Frontend PWA on AWS (Amplify, S3+CloudFront, or Vercel)

- **Option 1 — AWS Amplify Hosting (Simplest CI/CD from GitHub):**
  1. Connect the `PWA-Friend-Grove` GitHub repository in AWS Amplify.
  2. Set Environment Variable: `VITE_API_BASE_URL=https://api.yourdomain.com`.
  3. Build command: `npm ci && npm run build`, output directory: `dist`.
  4. Add SPA Rewrite rule: `</^[^.]+$|\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|webp|bin|mp4|glb|webmanifest)$)([^.]+$)/>` → `/index.html` (`200`).
  5. Set custom header on `/sw.js`: `Cache-Control: no-cache, no-store, must-revalidate`.
- **Option 2 — Vercel (Already configured via `vercel.json`):**
  1. Import repo in Vercel, set `VITE_API_BASE_URL=https://api.yourdomain.com`, click **Deploy**.
  2. `vercel.json` automatically configures SPA rewrites and PWA service-worker headers.
- **Option 3 — Single AWS EC2 Instance with Docker Compose:**
  ```bash
  # On EC2 (Ubuntu + Docker + Caddy/Nginx TLS in front of port 3000)
  cp server/.env.example server/.env   # fill DATABASE_URL + S3_* + APP_SECRET
  docker compose up -d --build
  ```
  The root `Dockerfile` automatically proxies `/api/`, `/v1/`, and `/ws` from Nginx to the backend container with a `210m` upload limit when `API_UPSTREAM=http://server:8080` is set.

---

## 3. Step-by-Step Deployment on GCP

### Step 3.1 — Create Private Google Cloud Storage Bucket + HMAC Keys

Friend Grove's SigV4 adapter connects directly to **Google Cloud Storage** via GCP's official S3 Interoperability API with zero code changes:

1. Create a private bucket in `asia-south1` (Mumbai) with **Public Access Prevention = Enforced**:
   ```bash
   gcloud storage buckets create gs://friend-grove-prod-media \
     --location=asia-south1 \
     --uniform-bucket-level-access \
     --public-access-prevention
   ```
2. Apply CORS JSON (`cors.json`) if enabling `S3_DIRECT_PRESIGN=true`:
   ```json
   [
     {
       "origin": ["https://your-pwa-domain.com"],
       "method": ["PUT", "GET", "HEAD"],
       "responseHeader": ["Content-Type", "ETag"],
       "maxAgeSeconds": 3600
     }
   ]
   ```
   ```bash
   gcloud storage buckets update gs://friend-grove-prod-media --cors-file=cors.json
   ```
3. Go to **GCP Console → Cloud Storage → Settings → Interoperability**, create a Service Account with **Storage Object User** (`roles/storage.objectUser`) on `friend-grove-prod-media`, and generate an **HMAC Key** (`GOOG...` Access Key + Secret).

### Step 3.2 — PostgreSQL on GCP (Keep NeonDB or Use Cloud SQL)

- **Keep NeonDB:** Pass your existing `DATABASE_URL` directly into Cloud Run.
- **GCP Cloud SQL PostgreSQL 16:**
  - Connect via **Cloud SQL Auth Proxy** (built into Cloud Run via `--add-cloudsql-instances`) or private VPC IP.
  - Note: If using Cloud SQL Auth Proxy over localhost TCP without nested TLS, append `?sslmode=disable` — `server/src/store/pgStore.ts` honors `sslmode=disable` cleanly.

### Step 3.3 — Deploy Backend to GCP Cloud Run

```bash
gcloud run deploy friend-grove-api \
  --source ./server \
  --region asia-south1 \
  --port 8080 \
  --timeout 3600 \
  --session-affinity \
  --allow-unauthenticated \
  --set-env-vars "NODE_ENV=production,HOST=0.0.0.0,CORS_ORIGINS=https://your-pwa-domain.com,COOKIE_SAME_SITE=none,MEDIA_STORAGE_DRIVER=s3,S3_ENDPOINT=https://storage.googleapis.com,S3_REGION=auto,S3_BUCKET=friend-grove-prod-media,S3_FORCE_PATH_STYLE=true,S3_DIRECT_PRESIGN=true" \
  --set-secrets "APP_SECRET=fg-app-secret:latest,DATABASE_URL=fg-database-url:latest,S3_ACCESS_KEY_ID=fg-gcs-hmac-id:latest,S3_SECRET_ACCESS_KEY=fg-gcs-hmac-secret:latest"
```

Deploy the frontend `dist/` bundle to **Firebase Hosting**, **Cloud Run** (using root `Dockerfile` with `--build-arg VITE_API_BASE_URL=https://friend-grove-api-xxxx.a.run.app`), or **Vercel**.

---

## 4. Complete Environment Variables Reference

### Frontend (`.env` / Build-Time)
| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `VITE_API_BASE_URL` | No | `""` (same-origin) | Full HTTPS URL of deployed backend API (e.g. `https://api.friendgrove.in`). Leave empty when proxied behind same-origin Nginx/Vite. |

### Backend (`server/.env` / Container Env)
| Variable | Required in Prod | Default | Description |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | Yes | `development` | Set to `production` to enforce CORS allowlist & `Secure` cookies |
| `HOST` | No | `0.0.0.0` | Bind address |
| `PORT` | No | `8080` | Listening port (automatically matches App Runner / Cloud Run `PORT`) |
| `CORS_ORIGINS` | Yes | `http://localhost:5173,...` | Comma-separated allowed PWA origins (exact scheme + host, no trailing slash) |
| `COOKIE_SAME_SITE` | No | `lax` | Use `none` when frontend and backend live on different domains |
| `APP_SECRET` | **Yes** | dev default | 32+ byte random secret for signing cookies & upload tokens |
| `DATABASE_URL` | **Yes** | `""` (JSON file) | PostgreSQL URL for NeonDB, AWS RDS, Aurora, or GCP Cloud SQL |
| `PG_POOL_MAX` | No | `10` | Maximum concurrent PostgreSQL pool connections |
| `MEDIA_STORAGE_DRIVER` | Yes | `auto` | `s3` (AWS S3 / GCS / R2), `local` (disk), `postgres` (BYTEA), or `auto` |
| `S3_BUCKET` | Yes (for `s3`) | `""` | Target private bucket name |
| `S3_REGION` | Yes (for `s3`) | `auto` | AWS region (e.g. `ap-south-1`), or `auto` for GCP GCS / Cloudflare R2 |
| `S3_ENDPOINT` | GCP/R2 only | auto-derived on AWS | Blank on AWS; `https://storage.googleapis.com` on GCP; R2 endpoint on Cloudflare |
| `S3_ACCESS_KEY_ID` | Yes (for `s3`) | `""` | AWS IAM Access Key ID or GCP HMAC Access ID |
| `S3_SECRET_ACCESS_KEY` | Yes (for `s3`) | `""` | AWS IAM Secret Access Key or GCP HMAC Secret |
| `S3_SESSION_TOKEN` | No | `""` | Optional temporary AWS STS security token (IAM roles / ECS) |
| `S3_FORCE_PATH_STYLE` | No | auto (`false` AWS / `true` GCS) | Override URL style explicitly if needed |
| `S3_DIRECT_PRESIGN` | No | `false` | Set `true` in production so browsers upload `.enc` files directly to S3/GCS |
| `MAX_VIDEO_UPLOAD_MB` | No | `200` | Maximum encrypted video size cap (MB) |
| `MAX_IMAGE_UPLOAD_MB` | No | `15` | Maximum encrypted photo size cap (MB) |
| `MAX_AUDIO_UPLOAD_MB` | No | `15` | Maximum encrypted audio size cap (MB) |
| `SESSION_TTL_DAYS` | No | `30` | Device session lifetime in days |
| `INVITE_TTL_HOURS` | No | `168` | Circle invite code expiry (default 7 days) |
| `REJOIN_TTL_MINUTES` | No | `15` | Single-use self-custody `RJN` transfer code lifetime |

---

## 5. Post-Deployment Verification Checklist

1. **Verify Health & Drivers:**
   ```bash
   curl https://api.yourdomain.com/api/health
   # Expect: {"status":"ok","storageDriver":"postgres","mediaDriver":"s3","directPresign":true,...}
   ```
2. **Verify Live PostgreSQL Readiness:**
   ```bash
   curl https://api.yourdomain.com/api/ready
   # Expect: {"status":"ready","dbOk":true,...}
   ```
3. **Run Local Pre-Deploy DB Verification Script (optional):**
   ```bash
   npm run build:server
   npm run db:verify
   ```
4. **Verify Encrypted S3/GCS Upload Roundtrip:**
   - Open PWA on two devices (or two browser profiles), connect via `FGR-XXXXXX` invite, send a photo or voice note, confirm the `.enc` object appears in your S3/GCS bucket under `encrypted/`, confirm raw file download from S3 is unreadable encrypted binary, and confirm the recipient decrypts & plays it seamlessly.
5. **Verify Live Gift Fulfillment Integration (Optional Future Step):**
   - Payment checkout and pan-India courier dispatch are cleanly isolated inside `server/src/gifts/provider.ts` (currently running in sandbox mode with realistic PIN serviceability and order tracking). To connect live FNP/IGP APIs and Razorpay webhooks in production, implement the `GiftFulfillmentProvider` interface inside `server/src/gifts/provider.ts`.
