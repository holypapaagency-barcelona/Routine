import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import basicSsl from '@vitejs/plugin-basic-ssl';

// HTTPS=1 -> self-signed cert, needed for PWA install / notifications on a phone over LAN.
// BASE=/repo/ for hosting under a sub-path (e.g. GitHub Pages).
const base = process.env.BASE ?? '/';
const useHttps = process.env.HTTPS === '1';

export default defineConfig({
  base,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Routine VdM — планувальник рутин',
        short_name: 'Routine VdM',
        description: 'Розклад, рутини, нагадування та графіки прогресу',
        lang: 'uk',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#f8fafc',
        theme_color: '#4f46e5',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { importScripts: ['notify-sw.js'], globPatterns: ['**/*.{js,css,html,svg,png,ico}'], navigateFallback: `${base}index.html` },
      devOptions: { enabled: false },
    }),
    ...(useHttps ? [basicSsl()] : []),
  ],
  server: { host: true },
  preview: { host: true },
});
