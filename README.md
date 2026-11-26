# Friend Grove — Production PWA

A mobile-first, installable **Progressive Web App (PWA)** for close friendships—built with **React 19, TypeScript, Vite, Tailwind CSS, IndexedDB, and WebCrypto E2EE**.

## Local Development
```bash
npm install
npm run dev
```

## Production Build
```bash
npm run build
npm run preview
```

## Deploy to AWS, GCP, Cloudflare Pages, or Vercel

### 1. AWS S3 + CloudFront (Static Hosting — Recommended)
```bash
npm run build
aws s3 sync dist/ s3://YOUR-BUCKET-NAME --delete
aws s3 cp dist/sw.js s3://YOUR-BUCKET-NAME/sw.js --cache-control "no-cache, no-store, must-revalidate"
```
Configure CloudFront custom error responses (`403` and `404` -> `/index.html` with `200`).

### 2. GCP Cloud Run or AWS App Runner (Docker)
The included `Dockerfile` and `nginx.conf` listen on port `8080` with SPA routing, gzip, and proper PWA service-worker cache headers:
```bash
gcloud run deploy friend-grove --source . --region asia-south1 --allow-unauthenticated
```

### 3. Vercel / Cloudflare Pages / Netlify
Connect your GitHub repository — `vercel.json` and `public/_redirects` are already configured with SPA rewrites and PWA cache headers.
