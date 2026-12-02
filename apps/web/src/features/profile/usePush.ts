// Turning Web Push on from this browser.
//
// The subscription belongs to the browser, not to the account: the Hunter has to allow
// it once per device. Nothing here asks for permission on load — a permission prompt
// the user did not ask for is the fastest way to lose the permission for good.
import { useEffect, useState } from 'react';
import { enqueue } from '../../offline/outbox';

export type PushState =
  | 'unsupported'   // no service worker or no Push API (iOS before 16.4, or not installed)
  | 'denied'        // the browser is refusing; only the user can undo this
  | 'off'
  | 'on'
  | 'working';

const b64urlToBytes = (text: string): Uint8Array => {
  const padded = text.replaceAll('-', '+').replaceAll('_', '/')
    + '='.repeat((4 - (text.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
};

const bytesToB64url = (buf: ArrayBuffer | null): string => {
  if (!buf) return '';
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
};

const supported = () =>
  typeof navigator !== 'undefined'
  && 'serviceWorker' in navigator
  && typeof PushManager !== 'undefined'
  && typeof Notification !== 'undefined';

export function usePush(vapidPublicKey: string | undefined) {
  const [state, setState] = useState<PushState>('working');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      if (!supported()) { if (alive) setState('unsupported'); return; }
      if (Notification.permission === 'denied') { if (alive) setState('denied'); return; }
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (alive) setState(sub ? 'on' : 'off');
    })();
    return () => { alive = false; };
  }, []);

  const enable = async () => {
    setError(null);
    if (!vapidPublicKey) {
      setError('Push is not configured on the server yet (no VAPID key).');
      return;
    }
    setState('working');
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'off');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: b64urlToBytes(vapidPublicKey) as BufferSource,
      });
      await enqueue('subscribePush', {
        body: {
          endpoint: sub.endpoint,
          keys: {
            p256dh: bytesToB64url(sub.getKey('p256dh')),
            auth: bytesToB64url(sub.getKey('auth')),
          },
        },
      });
      setState('on');
    } catch (e) {
      setState('off');
      setError(e instanceof Error ? e.message : 'The browser refused the subscription.');
    }
  };

  const disable = async () => {
    setState('working');
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    // Unsubscribing here is enough: the server drops the row the first time the push
    // service answers 404 or 410 for it.
    await sub?.unsubscribe();
    setState('off');
  };

  return { state, error, enable, disable };
}
