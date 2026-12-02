import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // injectManifest rather than generateSW: the worker has to handle `push` and
      // `notificationclick` itself, which a generated one cannot.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',          // never swap the app under the user mid-log
      // 'auto' injects a BLOCKING <script> for registerSW.js, which Lighthouse scored
      // as render-blocking on both the stylesheet and itself. Registering the worker is
      // not urgent; first paint is.
      injectRegister: 'script-defer',
      includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png', 'fonts/*.woff2'],
      manifest: {
        name: 'Solo Leveling RPG',
        short_name: 'System',
        description: 'Daily quests, attribute ranks and trading discipline.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#05070D',
        theme_color: '#05070D',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // API responses are NEVER precached: credited values come from the server, and
      // TanStack Query owns the offline copy (Stage 5 section 3).
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: true,
    manifest: true,   // scripts/check-budget.mjs walks it to size the first route
    rollupOptions: {
      output: {
        // Split by package, matching on a path segment so `react` cannot also swallow
        // `@tanstack/react-query` and create a circular chunk.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          const seg = (name: string) => id.includes(`/${name}/`) || id.includes(`/${name}@`);
          if (id.includes('/@supabase/')) return 'supabase';
          if (id.includes('/@tanstack/')) return 'tanstack';
          if (seg('react') || seg('react-dom') || seg('scheduler')) return 'react';
          if (seg('zod')) return 'zod';
          if (seg('dexie')) return 'dexie';
          return 'vendor';
        },
      },
    },
  },
  server: { port: 5173, strictPort: true },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./test/setup.ts'],
    include: ['test/**/*.test.{ts,tsx}'],
  },
});
