import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// API the dev/preview server proxies to; override to run a second copy side by side.
const API = process.env.GLUCOPAL_API || 'http://localhost:4000';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'sw-push.js'],
      manifest: {
        name: 'GlucoPal',
        short_name: 'GlucoPal',
        description: 'Your personal diabetes habit companion',
        theme_color: '#0E9F8E',
        background_color: '#F4FAF9',
        display: 'standalone',
        start_url: '/today',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' },
        ],
      },
      workbox: {
        importScripts: ['sw-push.js'],
        navigateFallbackDenylist: [/^\/api/],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Vision AI assets are large and loaded on demand from the local server, not precached.
        globIgnores: ['models/**', 'tesseract/**'],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: { proxy: { '/api': API } },
  preview: { proxy: { '/api': API } },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.js'],
    globals: true,
  },
});
