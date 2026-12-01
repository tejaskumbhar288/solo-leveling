import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { assertNoServerSecrets } from './lib/env';
import './tokens.css';

const el = document.getElementById('root');
if (!el) throw new Error('#root is missing from index.html');

try {
  assertNoServerSecrets();
  createRoot(el).render(<StrictMode><App /></StrictMode>);
} catch (e) {
  // A missing or unsafe configuration must say so on the screen. Failing during module
  // init would otherwise leave a blank page with nothing in the console.
  el.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'slr-screen';
  box.innerHTML =
    '<p style="font-family:var(--font-mono);font-size:11px;letter-spacing:3px;color:#4DB2FF">[ SYSTEM ] NOT CONFIGURED</p>' +
    '<h1 style="font-family:var(--font-display);font-size:22px">THE SYSTEM CANNOT START</h1>';
  const p = document.createElement('p');
  p.style.cssText = 'font-size:13px;color:#C9D6E8;line-height:1.5';
  p.textContent = e instanceof Error ? e.message : String(e);
  box.appendChild(p);
  el.appendChild(box);
  throw e;
}
