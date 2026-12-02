// Turn a passphrase into the hash the API stores. The passphrase itself is never
// written anywhere: you type it, you get a hash, you set the hash as a secret.
//
//   pnpm passphrase 'correct horse battery staple'
//
// With no argument it suggests one. Six words from a 7,776-word list is ~77 bits —
// more than enough in front of 600,000 PBKDF2 iterations, and you can remember it.
import { hashPassphrase } from '../apps/api/src/lib/passphrase.ts';

const given = process.argv.slice(2).join(' ').trim();

if (!given) {
  const words = ['anchor', 'basalt', 'cinder', 'dagger', 'ember', 'fathom', 'granite', 'harbor',
    'ingot', 'jasper', 'kindle', 'lantern', 'marrow', 'nimbus', 'onyx', 'pewter', 'quarry',
    'rampart', 'sable', 'tundra', 'umber', 'vellum', 'warden', 'xenon', 'yarrow', 'zephyr'];
  const pick = () => words[crypto.getRandomValues(new Uint32Array(1))[0] % words.length];
  console.log('No passphrase given. Here is one worth using:\n');
  console.log('   ' + Array.from({ length: 6 }, pick).join(' ') + '\n');
  console.log('Run again with it in quotes to get the hash.');
  process.exit(0);
}

if (given.length < 12) {
  console.error('Too short. Use at least 12 characters — this is the only lock on the app.');
  process.exit(1);
}

console.log('AUTH_PASSPHRASE_HASH=' + await hashPassphrase(given));
console.log('\nSet that as a server secret. Do not commit it, and do not prefix it with VITE_.');
