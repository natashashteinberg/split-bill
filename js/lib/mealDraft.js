// Pure helpers of the meal wizard (draft creation, dish building, extras validation, currency list).
// No DOM and no database in here, so everything is unit-tested.
import { toMinor, decimals } from './money.js';
import { iconFor } from './icons.js';
import { validateMeal } from './split.js';
import { countryIndex, normalizeSearch, aliasCanonicalName } from './countries.js';

export { normalizeSearch };

export const TIP_PRESETS = [10, 12, 15, 18];

// A new empty draft (no id: db.meals.put assigns it).
export function createDraft(settings, now = Date.now()) {
  return {
    status: 'draft',
    step: 1,
    date: now,
    restaurant: '',
    currency: settings?.lastCurrency ?? 'EUR',
    dinerIds: [],
    dishes: [],
    tipPct: 10,
    serviceIncluded: false,
    serviceMinor: 0,
    extras: [],
    roundUp: false,
    billTotalMinor: null,
    payment: { mode: 'own', methods: {}, payers: [] },
    oldDebtClosures: [],
    settledOnSpot: [],
    sentTo: {},
    coveredBy: {},
  };
}

// 850 EUR -> "8,50"; 1200 JPY -> "1200". Used to fill form fields when editing.
export function minorToText(minor, currency) {
  const d = decimals(currency);
  const pow = 10 ** d;
  const whole = Math.trunc(minor / pow);
  if (d === 0) return String(whole);
  return `${whole},${String(minor % pow).padStart(d, '0')}`;
}

export function subtotalOf(dishes) {
  return dishes.reduce((sum, d) => sum + d.unitMinor * (d.qty ?? 1), 0);
}

// Empty means 1. Otherwise a whole number >= 1, or null.
export function parseQty(text) {
  const s = String(text ?? '').trim();
  if (s === '') return 1;
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && Number.isSafeInteger(n) ? n : null;
}

// Builds a dish from the form values. Returns {dish, errors}; errors has any of
// name / price / qty / eaters (Hebrew messages). The dish is only meant to be saved when errors is empty.
export function buildDish({ id, name, priceText, qtyText, eaterIds, icon }, meal) {
  const errors = {};
  const cleanName = String(name ?? '').trim();
  if (!cleanName) errors.name = 'צריך שם למנה';
  const qty = parseQty(qtyText);
  if (qty === null) errors.qty = 'כמות לא תקינה';
  const unit = toMinor(String(priceText ?? ''), meal.currency);
  const dish = {
    id: id ?? crypto.randomUUID(),
    name: cleanName,
    icon: icon || iconFor(cleanName),
    unitMinor: unit ?? 0,
    qty: qty ?? 1,
    eaterIds: [...(eaterIds ?? [])],
  };
  for (const key of validateMeal({ ...meal, dishes: [dish] })) {
    if (key.startsWith('dish-no-eaters:')) errors.eaters = 'צריך לבחור מי אכלה';
    if (key.startsWith('dish-bad-price:')) errors.price = 'מחיר לא תקין';
  }
  return { dish, errors };
}

// Ids of dishes that fail validation (no eaters or bad price).
export function badDishIds(meal) {
  const ids = new Set();
  for (const key of validateMeal(meal)) {
    const m = /^dish-(?:no-eaters|bad-price):(.+)$/.exec(key);
    if (m) ids.add(m[1]);
  }
  return ids;
}

export function canLeaveStep1(meal) {
  return !validateMeal(meal).includes('no-diners');
}

export function canLeaveStep2(meal) {
  return meal.dishes.length > 0 && validateMeal(meal).length === 0;
}

// Optional amount field: empty -> 0, otherwise toMinor. Returns minor or null when invalid.
export function amountFromText(text, currency) {
  const s = String(text ?? '').trim();
  if (s === '') return 0;
  return toMinor(s, currency);
}

// Tax / cover / discount fields -> extras array of the data model (zero amounts are left out).
// The discount must not be larger than the subtotal.
export function extrasFromTexts({ tax = '', cover = '', discount = '' }, currency, subtotalMinor) {
  const errors = {};
  const extras = [];
  for (const [kind, text] of [['tax', tax], ['cover', cover], ['discount', discount]]) {
    const minor = amountFromText(text, currency);
    if (minor === null) { errors[kind] = 'סכום לא תקין'; continue; }
    if (kind === 'discount' && minor > subtotalMinor) { errors[kind] = 'ההנחה גדולה מהסכום'; continue; }
    if (minor > 0) extras.push({ kind, minor });
  }
  return { extras, errors, ok: Object.keys(errors).length === 0 };
}

// Free tip percent: a number 0..100, comma allowed. Returns null when invalid.
export function parseTipPct(text) {
  const s = String(text ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return n >= 0 && n <= 100 ? n : null;
}

// ---------- currencies ----------

export const CURRENCY_LABELS = {
  EUR: 'יורו',
  USD: 'דולר',
  ILS: 'שקל',
  GBP: 'לירה שטרלינג',
  HUF: 'פורינט',
  JPY: 'ין',
  CZK: 'כתר צ׳כי',
  PLN: 'זלוטי',
  THB: 'באט',
  TRY: 'לירה טורקית',
  GEL: 'לארי',
};
const COMMON = Object.keys(CURRENCY_LABELS);

// Hebrew currency name from Intl for the non-common codes; '' when unavailable.
let heCurrencyNames;
function intlLabel(code) {
  try {
    heCurrencyNames ??= new Intl.DisplayNames('he', { type: 'currency' });
    const name = heCurrencyNames.of(code);
    return name && name !== code ? name : '';
  } catch { return ''; }
}

// Common currencies first (in the order above), the rest alphabetically.
// Each item: {code, label, countries[]} (country names from countries.js, for search).
export function buildCurrencyList(codes) {
  const set = new Set(codes);
  const rest = [...set].filter((c) => !COMMON.includes(c)).sort();
  const index = countryIndex();
  return [...COMMON, ...rest].map((code) => ({
    code,
    label: CURRENCY_LABELS[code] ?? intlLabel(code),
    countries: index.get(code) ?? [],
  }));
}

const isDirect = (c, q) => c.code.toLowerCase().includes(q) || normalizeSearch(c.label).includes(q);

// Best country match of an item: {name, rank} or null. Rank: 0 exact name, 1 alias (exact or prefix;
// shown as the region's real Hebrew name), 2 name starting with the query, 3 substring.
function countryMatch(item, q) {
  let best = null;
  for (const name of item.countries ?? []) {
    const n = normalizeSearch(name);
    if (!n.includes(q)) continue;
    const canon = aliasCanonicalName(name);
    const rank = n === q ? (canon ? 1 : 0) : canon ? (n.startsWith(q) ? 1 : 3) : n.startsWith(q) ? 2 : 3;
    if (!best || rank < best.rank) best = { name: canon ?? name, rank };
  }
  return best;
}

// The country name to show for a match, or null when the query is empty, matched the code or label,
// or matched no country.
export function matchedCountry(item, query) {
  const q = normalizeSearch(query);
  if (!q || isDirect(item, q)) return null;
  return countryMatch(item, q)?.name ?? null;
}

// Search matches the code, the label or a country name. Code/label matches come first (list order),
// then country matches ordered by match quality (stable, so list order breaks ties).
export function filterCurrencies(list, query) {
  const q = normalizeSearch(query);
  if (!q) return list;
  const direct = [];
  const byCountry = [];
  for (const c of list) {
    if (isDirect(c, q)) direct.push(c);
    else {
      const m = countryMatch(c, q);
      if (m) byCountry.push({ c, rank: m.rank });
    }
  }
  byCountry.sort((x, y) => x.rank - y.rank);
  return [...direct, ...byCountry.map((x) => x.c)];
}

// Step 3 validation of the stored values (tip, service, extras against the current subtotal).
// Returns {tip?, service?, discount?, extras?}; empty object means valid.
export function step3Errors(meal) {
  const errors = {};
  const sub = subtotalOf(meal.dishes);
  if (meal.serviceIncluded) {
    if (!Number.isInteger(meal.serviceMinor) || meal.serviceMinor < 0) errors.service = 'סכום לא תקין';
  } else if (typeof meal.tipPct !== 'number' || !(meal.tipPct >= 0 && meal.tipPct <= 100)) {
    errors.tip = 'אחוז לא תקין';
  }
  for (const e of meal.extras ?? []) {
    if (!Number.isInteger(e.minor) || e.minor < 0) errors.extras = 'סכום לא תקין';
    else if (e.kind === 'discount' && e.minor > sub) errors.discount = 'ההנחה גדולה מהסכום';
  }
  return errors;
}

export function canLeaveStep3(meal) {
  return Object.keys(step3Errors(meal)).length === 0;
}

// Changes the meal's currency after amounts were typed. The typed numbers stay the same
// (25 EUR becomes 25 ILS), so integer minor units are rescaled when the decimals differ.
// Old-debt closures and on-the-spot settlements depend on the currency, so they are cleared.
// Returns {ok:true, meal} (a new object) or {ok:false, error} when an amount has more decimals
// than the new currency allows.
export function changeCurrency(meal, code) {
  if (code === meal.currency) return { ok: true, meal };
  const from = decimals(meal.currency);
  const to = decimals(code);
  let lost = false;
  const scale = (minor) => {
    if (minor == null) return minor;
    if (to >= from) return minor * 10 ** (to - from);
    const f = 10 ** (from - to);
    if (minor % f !== 0) lost = true;
    return Math.round(minor / f);
  };
  const next = {
    ...meal,
    currency: code,
    dishes: meal.dishes.map((d) => ({ ...d, unitMinor: scale(d.unitMinor) })),
    serviceMinor: scale(meal.serviceMinor ?? 0),
    extras: (meal.extras ?? []).map((e) => ({ ...e, minor: scale(e.minor) })),
    billTotalMinor: scale(meal.billTotalMinor ?? null),
    payment: { ...meal.payment, payers: (meal.payment?.payers ?? []).map((p) => ({ ...p, minor: scale(p.minor) })) },
    oldDebtClosures: [],
    settledOnSpot: [],
  };
  if (lost) return { ok: false, error: `ב-${code} אין חלקי מטבע, ויש מחירים עם אגורות. צריך קודם לתקן אותם למספר שלם.` };
  return { ok: true, meal: next };
}
