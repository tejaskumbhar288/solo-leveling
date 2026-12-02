// A real HTTP server on the real database, so the web app can be driven against it.
import { serve } from '@hono/node-server';
import { SignJWT } from 'jose';
import { createApp } from '../src/app.ts';
import { createDb } from '../src/lib/db-node.ts';

const CONN = process.env.SLR_CONN;
const JWT_SECRET = 'test-secret-at-least-32-bytes-long-ok';
const db = createDb(CONN);
const app = createApp({
  db, jwtSecret: JWT_SECRET, allowedEmail: 'hunter@example.com',
  audience: 'authenticated', tickSecret: 'tick-secret',
  now: () => Date.parse(process.env.SLR_NOW ?? '2026-12-01T10:15:00Z'),
});

// CORS, so the Vite dev origin can call it.
const withCors = async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }
  const res = await app.fetch(req);
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(cors)) h.set(k, v);
  return new Response(res.body, { status: res.status, headers: h });
};
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization,content-type,idempotency-key',
  'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
};

const token = await new SignJWT({ email: 'hunter@example.com', role: 'authenticated' })
  .setProtectedHeader({ alg: 'HS256' })
  .setSubject('00000000-0000-4000-8000-000000000001')
  .setAudience('authenticated').setIssuedAt().setExpirationTime('6h')
  .sign(new TextEncoder().encode(JWT_SECRET));

console.log('TOKEN=' + token);
serve({ fetch: withCors, port: 8787 }, (i) => console.log('listening on ' + i.port));
