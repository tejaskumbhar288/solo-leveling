// Web Push: VAPID (RFC 8292) and aes128gcm payload encryption (RFC 8291).
//
// Written against WebCrypto rather than a library because the API runs on a Deno edge
// runtime, and because a push payload carries the Hunter's own reminders: the fewer
// third parties between that text and their phone, the better.
//
// The shape of it:
//   1. A fresh ECDH P-256 key pair per message. Its public key travels in the header.
//   2. ECDH with the subscriber's p256dh key gives a shared secret.
//   3. HKDF with the subscriber's auth secret derives the content encryption key and
//      nonce (RFC 8291 section 3.4).
//   4. AES-128-GCM over the padded plaintext.
//   5. A VAPID JWT, signed ES256 with the server's own key, proves who is sending.

const b64url = {
  encode(bytes: Uint8Array): string {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  },
  decode(text: string): Uint8Array {
    const padded = text.replaceAll('-', '+').replaceAll('_', '/')
      + '='.repeat((4 - (text.length % 4)) % 4);
    const s = atob(padded);
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  },
};

export { b64url };

const utf8 = (s: string) => new TextEncoder().encode(s);

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

/** HKDF-SHA256 (RFC 5869), the one-step form the push spec uses. */
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

export interface PushSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface VapidKeys {
  /** Base64url of the uncompressed P-256 public point (65 bytes). */
  publicKey: string;
  /** Base64url of the raw 32-byte private scalar, or a JWK `d`. */
  privateKey: string;
  /** mailto: or https: identifying the sender, per RFC 8292. */
  subject: string;
}

/** A P-256 key pair in the base64url form the VAPID spec and the browser both use. */
export async function generateVapidKeys(subject: string): Promise<VapidKeys> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { publicKey: b64url.encode(pub), privateKey: jwk.d ?? '', subject };
}

async function vapidSigningKey(keys: VapidKeys): Promise<CryptoKey> {
  const pub = b64url.decode(keys.publicKey);
  if (pub.length !== 65 || pub[0] !== 4) {
    throw new Error('the VAPID public key must be an uncompressed P-256 point (65 bytes)');
  }
  return crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC', crv: 'P-256', ext: true,
      d: keys.privateKey,
      x: b64url.encode(pub.slice(1, 33)),
      y: b64url.encode(pub.slice(33, 65)),
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
}

/** The `Authorization: vapid` header for one push service origin. */
export async function vapidHeader(keys: VapidKeys, endpoint: string, nowMs: number): Promise<string> {
  const aud = new URL(endpoint).origin;
  const header = b64url.encode(utf8(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  // 12 hours: the spec caps it at 24, and a shorter life limits replay.
  const exp = Math.floor(nowMs / 1000) + 12 * 60 * 60;
  const body = b64url.encode(utf8(JSON.stringify({ aud, exp, sub: keys.subject })));
  const signed = `${header}.${body}`;
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    await vapidSigningKey(keys),
    utf8(signed) as BufferSource,
  );
  return `vapid t=${signed}.${b64url.encode(new Uint8Array(sig))}, k=${keys.publicKey}`;
}

export interface EncryptedPush {
  body: Uint8Array;
  headers: Record<string, string>;
}

/**
 * Encrypt a payload for one subscription (RFC 8291, aes128gcm).
 *
 * `salt` and `ephemeral` are injectable so a test can reproduce a known message; in
 * production both are fresh random values, which the encryption depends on.
 */
export async function encryptPayload(
  sub: PushSubscription,
  plaintext: string,
  opts: { salt?: Uint8Array; ephemeral?: CryptoKeyPair } = {},
): Promise<EncryptedPush> {
  const clientPublic = b64url.decode(sub.keys.p256dh);
  const auth = b64url.decode(sub.keys.auth);
  const salt = opts.salt ?? crypto.getRandomValues(new Uint8Array(16));

  const pair = opts.ephemeral ?? await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'],
  ) as CryptoKeyPair;
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));

  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    {
      name: 'ECDH',
      public: await crypto.subtle.importKey(
        'raw', clientPublic as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, [],
      ),
    },
    pair.privateKey,
    256,
  ));

  // RFC 8291 3.4: the "key info" binds the secret to both public keys, so a message
  // encrypted for one subscriber cannot be read by another.
  const prk = await hkdf(
    auth,
    shared,
    concat(utf8('WebPush: info\0'), clientPublic, serverPublic),
    32,
  );
  const cek = await hkdf(salt, prk, utf8('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, prk, utf8('Content-Encoding: nonce\0'), 12);

  const key = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, ['encrypt']);
  // The 0x02 delimiter marks the last (and only) record.
  const padded = concat(utf8(plaintext), new Uint8Array([2]));
  const sealed = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce as BufferSource }, key, padded as BufferSource,
  ));

  // aes128gcm header: salt | record size (4 bytes) | key id length | key id.
  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096);
  const body = concat(salt, recordSize, new Uint8Array([serverPublic.length]), serverPublic, sealed);

  return {
    body,
    headers: {
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      'content-length': String(body.length),
    },
  };
}

export interface SendResult {
  ok: boolean;
  status: number;
  /** 404 and 410 mean the subscription is dead and should be forgotten. */
  gone: boolean;
}

/**
 * Deliver one message. A dead subscription is reported, not thrown: a phone that has
 * been reset is an ordinary event, and the caller simply deletes the row.
 */
export async function sendPush(
  sub: PushSubscription, payload: string, keys: VapidKeys, nowMs: number,
  ttlSeconds = 3600,
  fetchImpl: typeof fetch = fetch,
): Promise<SendResult> {
  const { body, headers } = await encryptPayload(sub, payload);
  const res = await fetchImpl(sub.endpoint, {
    method: 'POST',
    headers: {
      ...headers,
      authorization: await vapidHeader(keys, sub.endpoint, nowMs),
      ttl: String(ttlSeconds),
      urgency: 'normal',
    },
    body: body as BodyInit,
  });
  return { ok: res.ok, status: res.status, gone: res.status === 404 || res.status === 410 };
}
