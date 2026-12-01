// Fails the build if anything that is actually a server secret is in the files served
// to the browser. It checks VALUES, not names: `assertNoServerSecrets` legitimately
// compiles a list of banned names into the bundle, and a name is not a leak.
//
// What it refuses:
//   1. A Supabase service-role key. Both keys are JWTs, so the payload decides:
//      the anon key carries role "anon", the service-role key carries "service_role".
//   2. A PEM private key of any kind (VAPID, backup, R2).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;

const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    // Source maps are not served to users and are uploaded to Sentry separately.
    else if (!p.endsWith('.map')) files.push(p);
  }
};
walk(dist);

const JWT = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;
const PEM = /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/;

const problems = [];

for (const file of files) {
  const text = readFileSync(file, 'utf8');

  if (PEM.test(text)) problems.push(`${file}: contains a PEM private key`);

  for (const token of text.match(JWT) ?? []) {
    const payload = token.split('.')[1];
    let claims;
    try {
      claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
      continue; // not a JWT after all
    }
    if (claims.role && claims.role !== 'anon') {
      problems.push(`${file}: a JWT with role "${claims.role}" is in a served file`);
    }
  }
}

if (problems.length) {
  for (const p of problems) console.error(`FAIL ${p}`);
  console.error('\nA server secret must never reach the browser (Stage 5 section 11).');
  process.exit(1);
}
console.log(`ok: scanned ${files.length} served files; no service-role key and no private key`);
