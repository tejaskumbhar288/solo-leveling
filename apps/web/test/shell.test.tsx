// The shell: tab bar, design tokens and the secret guard.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { activeTab, TABS } from '../src/app/TabBar';
import { assertNoServerSecrets } from '../src/lib/env';

const tokens = readFileSync(resolve(process.cwd(), 'src/tokens.css'), 'utf8');
const tabbarCss = readFileSync(resolve(process.cwd(), 'src/app/TabBar.css'), 'utf8');

describe('tab bar (Stage 4 component board)', () => {
  it('has the five approved tabs, in order, with the approved labels', () => {
    expect(TABS.map((t) => t.label)).toEqual(['STATUS', 'QUESTS', 'DISCIPLINE', 'REPORTS', 'PROFILE']);
  });

  it('every route belongs to exactly one tab', () => {
    expect(activeTab('/')).toBe('status');
    expect(activeTab('/attributes/INT')).toBe('status');
    expect(activeTab('/quests')).toBe('quests');
    expect(activeTab('/quests/log/STR')).toBe('quests');
    expect(activeTab('/discipline')).toBe('discipline');
    expect(activeTab('/discipline/session/2026-12-01/trade')).toBe('discipline');
    expect(activeTab('/discipline/progression')).toBe('discipline');
    expect(activeTab('/reports')).toBe('reports');
    expect(activeTab('/reports/weekly-review/2026-11-30')).toBe('reports');
    expect(activeTab('/profile')).toBe('profile');
  });

  it('is 84 px tall with five equal columns, as the board specifies', () => {
    expect(tabbarCss).toMatch(/height:\s*var\(--tabbar-h\)/);
    expect(tokens).toMatch(/--tabbar-h:\s*84px/);
    expect(tabbarCss).toMatch(/grid-template-columns:\s*repeat\(5, minmax\(0, 1fr\)\)/);
  });

  it('every tap target is at least 44 px (NFR-12)', () => {
    expect(tokens).toMatch(/--tap:\s*44px/);
    expect(tabbarCss).toMatch(/min-height:\s*52px/);
  });
});

describe('design tokens copied from the Stage 4 canvas', () => {
  const required: [string, string][] = [
    ['--bg', '#05070d'],
    ['--bg-bar', '#070b14'],
    ['--panel', '#0a1220'],
    ['--panel-2', '#0f1a2e'],
    ['--track', '#111c30'],
    ['--text', '#e6f1ff'],
    ['--text-bright', '#9bd8ff'],
    ['--text-soft', '#c9d6e8'],
    ['--text-muted', '#8fa3bf'],
    ['--accent', '#4db2ff'],
    ['--warn', '#ff9f43'],
    ['--warn-text', '#ffb877'],
  ];

  it.each(required)('%s is exactly %s, as on the boards', (name, value) => {
    expect(tokens).toMatch(new RegExp(`${name}:\\s*${value}\\s*;`, 'i'));
  });

  it('uses the three approved families', () => {
    expect(tokens).toMatch(/--font-display: Rajdhani/);
    expect(tokens).toMatch(/--font-body: Inter/);
    expect(tokens).toMatch(/--font-mono: 'JetBrains Mono'/);
  });

  it('honours prefers-reduced-motion, which swaps animations for a static window (NFR-12)', () => {
    expect(tokens).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });

  it('is dark only, as board 1 states', () => {
    expect(tokens).toMatch(/color-scheme: dark/);
    expect(tokens).not.toMatch(/prefers-color-scheme/);
  });
});

describe('secrets never reach the browser', () => {
  it('a service-role key in the environment fails the app at start-up', () => {
    expect(() => assertNoServerSecrets({ VITE_API_BASE: 'https://api.example.com/api' })).not.toThrow();
    // The guard grew with the stack: a database URL or the sign-in hash behind a
    // VITE_ prefix would ship to every visitor just as surely as a service-role key.
    for (const key of ['VITE_AUTH_PASSPHRASE_HASH', 'VITE_SUPABASE_JWT_SECRET', 'VITE_DATABASE_URL']) {
      expect(() => assertNoServerSecrets({ [key]: 'leak' })).toThrow();
    }
    expect(() => assertNoServerSecrets({ VITE_SUPABASE_SERVICE_ROLE_KEY: 'leak' }))
      .toThrow(/must never be exposed/);
    expect(() => assertNoServerSecrets({ VITE_TICK_SECRET: 'leak' })).toThrow();
    expect(() => assertNoServerSecrets({ VITE_VAPID_PRIVATE_KEY: 'leak' })).toThrow();
  });

  it('the checked-in example env marks every server-only value as server-only', () => {
    const example = readFileSync(resolve(process.cwd(), '../../.env.example'), 'utf8');
    const serverOnly = ['DATABASE_URL', 'JWT_SECRET', 'AUTH_PASSPHRASE_HASH', 'TICK_SECRET',
      'VAPID_PRIVATE_KEY', 'R2_SECRET_ACCESS_KEY', 'BACKUP_AGE_PUBLIC_KEY'];
    for (const key of serverOnly) {
      expect(example).toContain(key);
      expect(example).not.toContain(`VITE_${key}`);
    }
  });
});
