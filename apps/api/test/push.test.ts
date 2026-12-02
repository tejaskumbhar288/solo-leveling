// Web Push crypto (RFC 8291 aes128gcm, RFC 8292 VAPID).
//
// A push payload carries the Hunter's own reminders, so these tests do the subscriber's
// half for real: generate a subscription key pair, encrypt, then DECRYPT with the
// private half and check the text comes back. Anything less would be testing that the
// code runs, not that it is right.
import { describe, expect, it } from 'vitest';
import {
  b64url, encryptPayload, generateVapidKeys, sendPush, vapidHeader,
} from '../src/lib/push';
import type { PushSubscription } from '../src/lib/push';

const utf8 = (s: string) => new TextEncoder().encode(s);

async function subscriber(): Promise<{ sub: PushSubscription; privateKey: CryptoKey }> {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'],
  ) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return {
    sub: {
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
      keys: {
        p256dh: b64url.encode(raw),
        auth: b64url.encode(crypto.getRandomValues(new Uint8Array(16))),
      },
    },
    privateKey: pair.privateKey,
  };
}

/** The receiving half of RFC 8291, written from the spec rather than from push.ts. */
async function decrypt(body: Uint8Array, sub: PushSubscription, privateKey: CryptoKey): Promise<string> {
  const salt = body.slice(0, 16);
  const idLen = body[20]!;
  const serverPublic = body.slice(21, 21 + idLen);
  const sealed = body.slice(21 + idLen);

  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    {
      name: 'ECDH',
      public: await crypto.subtle.importKey(
        'raw', serverPublic as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, [],
      ),
    },
    privateKey,
    256,
  ));

  const hkdf = async (s: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) => {
    const k = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: s as BufferSource, info: info as BufferSource }, k, len * 8,
    ));
  };
  const join = (...parts: Uint8Array[]) => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  };

  const clientPublic = b64url.decode(sub.keys.p256dh);
  const prk = await hkdf(
    b64url.decode(sub.keys.auth), shared,
    join(utf8('WebPush: info\0'), clientPublic, serverPublic), 32,
  );
  const cek = await hkdf(salt, prk, utf8('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, prk, utf8('Content-Encoding: nonce\0'), 12);

  const key = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: nonce as BufferSource }, key, sealed as BufferSource,
  ));
  // Strip the 0x02 record delimiter.
  return new TextDecoder().decode(plain.slice(0, -1));
}

describe('aes128gcm payload encryption', () => {
  it('the subscriber can read what the server sent', async () => {
    const { sub, privateKey } = await subscriber();
    const text = JSON.stringify({ title: 'Write your plan', body: 'The window opens in 30 minutes.' });

    const { body, headers } = await encryptPayload(sub, text);
    expect(headers['content-encoding']).toBe('aes128gcm');
    expect(Number(headers['content-length'])).toBe(body.length);

    expect(await decrypt(body, sub, privateKey)).toBe(text);
  });

  it('another subscriber cannot read it', async () => {
    const a = await subscriber();
    const b = await subscriber();
    const { body } = await encryptPayload(a.sub, 'the Hunter’s own reminder');
    await expect(decrypt(body, a.sub, b.privateKey)).rejects.toThrow();
  });

  it('two messages with the same text are different ciphertexts', async () => {
    const { sub } = await subscriber();
    const one = await encryptPayload(sub, 'same text');
    const two = await encryptPayload(sub, 'same text');
    expect(b64url.encode(one.body)).not.toBe(b64url.encode(two.body));
  });

  it('a long reminder survives the round trip', async () => {
    const { sub, privateKey } = await subscriber();
    const text = 'x'.repeat(2000);
    const { body } = await encryptPayload(sub, text);
    expect(await decrypt(body, sub, privateKey)).toBe(text);
  });
});

describe('the VAPID header', () => {
  it('is a verifiable ES256 JWT for the push service origin', async () => {
    const keys = await generateVapidKeys('mailto:hunter@example.com');
    const header = await vapidHeader(keys, 'https://fcm.googleapis.com/fcm/send/abc', Date.parse('2026-12-02T10:15:00Z'));

    const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header) ?? [];
    expect(k).toBe(keys.publicKey);

    const [h, p, sig] = (t ?? '').split('.');
    expect(JSON.parse(new TextDecoder().decode(b64url.decode(h!)))).toEqual({ typ: 'JWT', alg: 'ES256' });
    const claims = JSON.parse(new TextDecoder().decode(b64url.decode(p!))) as { aud: string; exp: number; sub: string };
    expect(claims.aud).toBe('https://fcm.googleapis.com');
    expect(claims.sub).toBe('mailto:hunter@example.com');
    // Inside the spec's 24-hour cap.
    expect(claims.exp - Date.parse('2026-12-02T10:15:00Z') / 1000).toBeLessThanOrEqual(24 * 60 * 60);

    // The push service verifies this with the key in `k`; so does the test.
    const pub = b64url.decode(keys.publicKey);
    const verifyKey = await crypto.subtle.importKey(
      'jwk',
      { kty: 'EC', crv: 'P-256', x: b64url.encode(pub.slice(1, 33)), y: b64url.encode(pub.slice(33, 65)), ext: true },
      { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'],
    );
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' }, verifyKey,
      b64url.decode(sig!) as BufferSource, utf8(`${h}.${p}`) as BufferSource,
    );
    expect(ok).toBe(true);
  });

  it('is scoped to one push service: a header for one origin names only that origin', async () => {
    const keys = await generateVapidKeys('mailto:hunter@example.com');
    const a = await vapidHeader(keys, 'https://fcm.googleapis.com/fcm/send/abc', 0);
    const b = await vapidHeader(keys, 'https://updates.push.services.mozilla.com/wpush/v2/xyz', 0);
    expect(a).not.toBe(b);
  });
});

describe('sendPush', () => {
  it('posts the encrypted body with the VAPID header and a TTL', async () => {
    const { sub } = await subscriber();
    const keys = await generateVapidKeys('mailto:hunter@example.com');
    let seen: { url: string; init: RequestInit } | null = null;

    const result = await sendPush(sub, 'hello', keys, Date.now(), 3600, (async (url, init) => {
      seen = { url: String(url), init: init as RequestInit };
      return new Response(null, { status: 201 });
    }) as typeof fetch);

    expect(result.ok).toBe(true);
    expect(result.gone).toBe(false);
    const call = seen as unknown as { url: string; init: RequestInit };
    expect(call.url).toBe(sub.endpoint);
    const headers = call.init.headers as Record<string, string>;
    expect(headers.authorization).toMatch(/^vapid t=/);
    expect(headers.ttl).toBe('3600');
    expect(headers['content-encoding']).toBe('aes128gcm');
  });

  it('reports a dead subscription rather than throwing', async () => {
    const { sub } = await subscriber();
    const keys = await generateVapidKeys('mailto:hunter@example.com');
    for (const status of [404, 410]) {
      const r = await sendPush(sub, 'hello', keys, Date.now(), 3600,
        (async () => new Response(null, { status })) as typeof fetch);
      expect(r.gone).toBe(true);
      expect(r.ok).toBe(false);
    }
  });
});
