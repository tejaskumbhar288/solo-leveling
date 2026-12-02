/// <reference lib="webworker" />
// The service worker: the offline shell, and the Web Push receiver.
//
// It caches the app shell and NEVER an API response — credited values come from the
// server and TanStack Query owns the offline copy (Stage 5 section 3). The only other
// job here is showing a reminder and opening the right screen when it is tapped.
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';

declare const self: ServiceWorkerGlobalScope;

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

registerRoute(
  ({ url }) => url.pathname.startsWith('/fonts/'),
  new CacheFirst({
    cacheName: 'fonts',
    plugins: [new ExpirationPlugin({ maxEntries: 8, maxAgeSeconds: 31_536_000 })],
  }),
);

// `registerType: 'prompt'` in the build: the app asks before swapping itself, so a
// reload never lands in the middle of a log being written.
self.addEventListener('message', (event: ExtendableMessageEvent) => {
  if ((event.data as { type?: string } | null)?.type === 'SKIP_WAITING') void self.skipWaiting();
});

interface ReminderPayload {
  kind?: string;
  day?: string;
  title?: string;
  body?: string;
}

/** Where each kind of message should land when it is tapped. */
const SCREEN: Record<string, string> = {
  plan: '/discipline',
  window: '/discipline',
  checklist: '/discipline',
  nudge: '/quests',
};

self.addEventListener('push', (event: PushEvent) => {
  let payload: ReminderPayload = {};
  try { payload = (event.data?.json() ?? {}) as ReminderPayload; } catch { /* no payload */ }

  const title = payload.title ?? 'The System has a message';
  event.waitUntil(self.registration.showNotification(title, {
    body: payload.body ?? 'Open the app to see it.',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    // One reminder of a kind replaces the last rather than stacking: four unread
    // nudges on a lock screen is nagging, which the System does not do.
    tag: payload.kind ?? 'system',
    data: { url: SCREEN[payload.kind ?? ''] ?? '/' },
  }));
});

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();
  const url = (event.notification.data as { url?: string } | null)?.url ?? '/';
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Reuse the window already open rather than stacking another copy of the app.
    for (const client of open) {
      if ('focus' in client) {
        await client.focus();
        await client.navigate(url).catch(() => undefined);
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
