import { decimals } from './money.js';

export const RATES_URL = 'https://open.er-api.com/v6/latest/USD';
const CACHE_KEY = 'rates_cache';
const FALLBACK_TTL_MS = 12 * 3600 * 1000;

async function fetchLive(fetchFn, now) {
  const res = await fetchFn(RATES_URL);
  if (!res.ok) throw new Error('rates http error');
  const json = await res.json();
  if (json.result !== 'success' || !json.rates) throw new Error('rates service error');
  const next = Number(json.time_next_update_unix) * 1000;
  return {
    base: 'USD',
    rates: json.rates,
    fetchedAt: now(),
    nextUpdateAt: Number.isFinite(next) ? next : now() + FALLBACK_TTL_MS,
    source: 'live',
  };
}

export async function getRates({ fetch: fetchFn, store, now, snapshot }) {
  const cached = store.get(CACHE_KEY, null);
  if (cached && now() < cached.nextUpdateAt) return { ...cached, source: 'cache' };
  try {
    const live = await fetchLive(fetchFn, now);
    store.set(CACHE_KEY, live);
    return live;
  } catch {
    if (cached) return { ...cached, source: 'cache' };
    return { ...snapshot, source: 'snapshot' };
  }
}

// Converts minor units of `from` into minor units of `to`, rounded to a whole minor unit.
export function convert(minor, from, to, rates) {
  if (from === to) return minor;
  const major = minor / 10 ** decimals(from);
  const out = (major / rates[from]) * rates[to];
  return Math.round(out * 10 ** decimals(to));
}
