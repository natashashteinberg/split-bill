// Money helpers. All amounts are integer minor units (cents, fils, yen...).
// Never use floats for stored or computed money.

const formatterCache = new Map();

function currencyFormatter(locale, currency) {
  const key = `${locale}|${currency}`;
  if (!formatterCache.has(key)) {
    formatterCache.set(key, new Intl.NumberFormat(locale, { style: 'currency', currency }));
  }
  return formatterCache.get(key);
}

// Number of digits after the decimal point for a currency (EUR 2, JPY 0).
export function decimals(currency) {
  return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
}

// Parses user text into integer minor units. Accepts "12,5" and "12.50".
// Returns null for empty, non-string, negative, non-numeric input, or more
// decimals than the currency allows (trailing zeros are fine).
export function toMinor(text, currency) {
  if (typeof text !== 'string') return null;
  const s = text.trim();
  const m = /^(\d+)(?:[.,](\d*))?$/.exec(s);
  if (!m) return null;
  const d = decimals(currency);
  const frac = (m[2] ?? '').replace(/0+$/, '');
  if (frac.length > d) return null;
  const whole = Number(m[1]);
  const fracPadded = Number((frac + '0'.repeat(d)).slice(0, d) || '0');
  const minor = whole * 10 ** d + fracPadded;
  return Number.isSafeInteger(minor) ? minor : null;
}

// Formats minor units for display, e.g. 3190 EUR -> "€31.90" (he-IL locale).
export function formatMinor(minor, currency) {
  const d = decimals(currency);
  return currencyFormatter('he-IL', currency).format(minor / 10 ** d);
}

// formatMinor without the RLM marks (U+200F) that he-IL adds. For text shown inside <bdi dir="ltr">:
// there the marks reorder the space, so "0.00 GEL" rendered as "0.00GEL".
export function ltrMoney(minor, currency) {
  return formatMinor(minor, currency).replace(/‏/g, '');
}

// Splits totalMinor across weights using the largest-remainder method.
// Ties go to the lower index. The result always sums exactly to totalMinor.
// If all weights are 0 (or the list sums to 0), the split is equal.
export function allocate(totalMinor, weights) {
  const n = weights.length;
  if (n === 0) return [];
  let w = weights;
  let sum = weights.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) {
    w = weights.map(() => 1);
    sum = n;
  }
  const quotas = w.map((x) => (totalMinor * x) / sum);
  const result = quotas.map((q) => Math.floor(q));
  const left = totalMinor - result.reduce((a, b) => a + b, 0);
  const order = result
    .map((_, i) => i)
    .sort((i, j) => (quotas[j] - result[j]) - (quotas[i] - result[i]) || i - j);
  for (let k = 0; k < left; k++) result[order[k]] += 1;
  return result;
}

// Rounds minor up to the next multiple of unitMinor (e.g. to whole shekels: unit 100).
export function ceilTo(minor, unitMinor) {
  const rem = minor % unitMinor;
  return rem === 0 ? minor : minor - rem + unitMinor;
}
