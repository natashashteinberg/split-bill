import { openDb } from '../db.js';
import { DEFAULT_HASH, getView, tabFor } from './tabs.js';
import { closeSheet } from './sheet.js';
import './friends.js';
import './meal.js';
import './bank.js';
import './history.js';

const ctx = { db: null };
let cleanup = null;

function currentHash() {
  const h = location.hash.split('/')[0];
  return tabFor(h) ? h : DEFAULT_HASH;
}

function show() {
  const hash = currentHash();
  const root = document.getElementById('view');
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;
  closeSheet();
  for (const a of document.querySelectorAll('.tab')) {
    const active = '#' + a.dataset.tab === hash;
    a.classList.toggle('active', active);
    if (active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.getElementById('view-title').textContent = tabFor(hash).title;
  document.getElementById('header-actions').replaceChildren();
  root.replaceChildren();
  cleanup = getView(hash)(root, ctx) ?? null;
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (!secure) return;
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

async function main() {
  ctx.db = await openDb();
  window.addEventListener('hashchange', show);
  show();
  registerServiceWorker();
}

main();
