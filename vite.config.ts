import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

/** Ensure index.html, sw.js, and manifest are never HTTP-cached across rebuilds or tunnels */
function noCacheAppShellPlugin(): Plugin {
  const applyNoCache = (
    req: { url?: string },
    res: { setHeader: (name: string, value: string) => void },
    next: () => void
  ) => {
    const cleanPath = (req.url || '/').split('?')[0];
    if (
      cleanPath === '/' ||
      cleanPath === '/index.html' ||
      cleanPath === '/sw.js' ||
      cleanPath === '/registerSW.js' ||
      cleanPath === '/manifest.webmanifest'
    ) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  };

  return {
    name: 'fg-no-cache-shell',
    configureServer(server) {
      server.middlewares.use(applyNoCache);
    },
    configurePreviewServer(server) {
      server.middlewares.use(applyNoCache);
    },
  };
}

export default defineConfig({
  server: {
    host: true,
    port: 5173,
    allowedHosts: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8080', changeOrigin: true },
      '/v1': { target: 'http://127.0.0.1:8080', changeOrigin: true },
      '/ws': { target: 'http://127.0.0.1:8080', ws: true, changeOrigin: true },
    },
  },
  preview: {
    host: true,
    port: 5173,
    allowedHosts: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8080', changeOrigin: true },
      '/v1': { target: 'http://127.0.0.1:8080', changeOrigin: true },
      '/ws': { target: 'http://127.0.0.1:8080', ws: true, changeOrigin: true },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'vendor-three';
          if (id.includes('node_modules/gsap')) return 'vendor-gsap';
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/lucide-react')) return 'vendor-icons';
        },
      },
    },
  },
  plugins: [
    noCacheAppShellPlugin(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: [
        'logo.png',
        'icons/favicon-32.png',
        'icons/icon-192.png',
        'icons/icon-192-maskable.png',
        'icons/icon-512.png',
        'icons/icon-512-maskable.png',
        'icons/apple-touch-icon.png',
        'assets/loading-medallion.webp',
        'assets/poster-frame0.jpg',
        'assets/wreath-studio-1080p.jpg',
        'assets/center-medallion-studio.webp',
        'assets/messenger-icon-3d.webp',
        'assets/profile-medallion-ring-3d.webp',
        'assets/coin-flip-sprite.webp',
        'assets/lantern-spin-sprite.webp',
        'assets/wish-tree-studio.webp',
        'assets/timeline-vine-segment.webp',
        'assets/timeline-vine-lit.webp',
        'assets/timeline-coin-frame.webp',
        'assets/time-capsule-relic.webp',
        'assets/time-capsule-360-q0.webp',
        'assets/time-capsule-360-q1.webp',
        'assets/time-capsule-360-q2.webp',
        'assets/time-capsule-360-q3.webp',
        'assets/cluster-bloom-start.jpg',
        'assets/cluster-studio-1080p.jpg',
        'assets/gifts/gift-truffle-box.jpg',
        'assets/gifts/gift-roses-ferrero.jpg',
        'assets/gifts/gift-cake-hamper.jpg',
      ],
      manifest: {
        name: 'Friend Grove',
        short_name: 'Friend Grove',
        description:
          'Private close-friends sanctuary with 3D Circle Roots, Wish Tree voice keepsakes, encrypted private chat, and Time Capsules.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait-primary',
        theme_color: '#161A1A',
        background_color: '#161A1A',
        categories: ['social', 'lifestyle'],
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-192-maskable.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/v1\//, /^\/ws/],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: /^\/(?:api|v1|ws)(?:\/|$)/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /\/assets\/(?:seq\/c\d+|wish-tree-360)\.bin/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'fg-pure360-seq-v2',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
          {
            urlPattern: /\.(?:png|jpg|jpeg|webp|svg|glb)(?:\?.*)?$/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'fg-images',
              expiration: { maxEntries: 90, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
    }),
  ],
});
