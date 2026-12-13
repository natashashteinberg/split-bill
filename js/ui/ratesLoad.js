// Loads exchange rates for the UI (live, cached, or the bundled snapshot). Never blocks a screen.
import { getRates } from '../lib/rates.js';
import { store } from '../lib/store.js';

let snapshotPromise = null;
function loadSnapshot() {
  if (!snapshotPromise) {
    snapshotPromise = fetch('data/rates-snapshot.json').then((r) => r.json()).catch(() => null);
  }
  return snapshotPromise;
}

// Resolves to {rates, fetchedAt, source} like getRates.
export async function loadRates() {
  const snapshot = await loadSnapshot();
  return getRates({ fetch: window.fetch.bind(window), store, now: Date.now, snapshot });
}
