// Where the client actually sends its requests.
//
// This exists because of a real outage. `VITE_API_BASE` was set to `/api`, and the two
// places that build URLs disagreed about what that string meant: sign-in appended
// `/v1/session` and reached `/api/v1/session`, while every query appended BASE_PATH and
// reached `/api/api/v1/status`. So you could sign in, land on the Status screen, and see
// "The System cannot reach the server" — a 404 wearing a network error's clothes.
//
// Both call sites now go through BASE_PATH, and these tests hold them to it.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BASE_PATH } from '@slr/contracts';
import { describe, expect, it } from 'vitest';

const src = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');

describe('every request is built from the same two pieces', () => {
  it('sign-in and the query client agree on the prefix', () => {
    const auth = src('src/app/auth.tsx');
    const api = src('src/lib/api.ts');
    // The literal that matters: origin, then the contract's base path. Nothing else.
    expect(auth).toContain('${env.apiBase}${BASE_PATH}/session');
    expect(api.match(/\$\{env\.apiBase\}\$\{BASE_PATH\}\$\{path\}/g)).toHaveLength(2);
    // Nobody hand-writes a version segment; it comes from the contract.
    expect(auth).not.toMatch(/apiBase\}\/v\d/);
    expect(api).not.toMatch(/apiBase\}\/v\d/);
  });

  it('the base path is the one the server mounts on', () => {
    expect(BASE_PATH).toBe('/api/v1');
  });
});

describe('a mis-set VITE_API_BASE corrects itself rather than 404ing', () => {
  // The normalisation runs once at module scope, which is why this reads the source:
  // importing it twice with different values is not possible.
  const env = src('src/lib/env.ts');
  const strip = (v: string) => v.replace(/\/api(\/v\d+)?\/?$/, '');

  it('still normalises, and warns rather than throwing', () => {
    expect(env).toContain("replace(/\\/api(\\/v\\d+)?\\/?$/, '')");
    expect(env).toContain('console.warn');
    // A throw here is a white screen on a value the user fixes in a dashboard.
    expect(env).not.toMatch(/throw new Error\(\s*`VITE_API_BASE/);
  });

  it('strips the path off the exact values that broke it, and leaves origins alone', () => {
    expect(strip('/api')).toBe('');
    expect(strip('/api/')).toBe('');
    expect(strip('/api/v1')).toBe('');
    expect(strip('https://x.vercel.app/api')).toBe('https://x.vercel.app');
    expect(strip('https://x.vercel.app/api/v1/')).toBe('https://x.vercel.app');
    for (const ok of ['', 'http://localhost:8787', 'https://x.vercel.app']) {
      expect(strip(ok)).toBe(ok);
    }
  });

  it('empty means same origin, which is how the deployed app runs', () => {
    expect(env).toContain("?? ''");
    expect(env).not.toContain('copy .env.example to .env.local');
  });
});
