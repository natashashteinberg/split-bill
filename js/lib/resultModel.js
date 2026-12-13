// Pure logic for step 4 (result and payment). No DOM. All amounts are integer minor units.
import { computeBill } from './split.js';
import { paymentDebts } from './settle.js';
import { deriveEntries, balances, suggestClosures } from './ledger.js';
import { decimals, formatMinor } from './money.js';
import { convert } from './rates.js';

// Round-up unit in minor units. settings.roundUnits are in major units (HUF: 100).
export function roundUnitMinor(settings, currency) {
  const unit = settings?.roundUnits?.[currency] ?? 1;
  return Math.max(1, Math.round(unit * 10 ** decimals(currency)));
}

// The bill as shown: rounding applies only when the meal's "round up" switch is on.
export function billFor(meal, settings) {
  return computeBill(meal, meal.roundUp ? roundUnitMinor(settings, meal.currency) : 0);
}

// Total of the meal as the restaurant printed it (before rounding up).
export function billBeforeRounding(meal) {
  return computeBill({ ...meal, roundUp: false }, 0).totalMinor;
}

// Message when the typed bill total differs from ours, else null.
export function billDiffMessage(meal, billTotalMinor) {
  if (billTotalMinor == null) return null;
  const diff = Math.abs(billTotalMinor - billBeforeRounding(meal));
  if (diff === 0) return null;
  return `יש הפרש של ${formatMinor(diff, meal.currency)}, אולי שכחנו מנה?`;
}

// Debts for display: settled-on-the-spot transfers stay in the list, flagged.
export function displayDebts(meal, bill) {
  const { transfers, missingMinor } = paymentDebts({ ...meal, settledOnSpot: [] }, bill);
  const settled = meal.settledOnSpot ?? [];
  return {
    missingMinor,
    transfers: transfers.map((t) => ({
      ...t,
      settled: settled.some((s) => s.from === t.from && s.to === t.to),
    })),
  };
}

// Can the meal be finished? own: always. one: a payer who is a diner. many: payments cover the bill.
export function canFinish(meal, bill, debts = paymentDebts(meal, bill)) {
  const { mode, payers = [] } = meal.payment;
  if (mode === 'one') return !!payers[0] && meal.dinerIds.includes(payers[0].friendId);
  if (mode === 'many') return payers.length > 0 && debts.missingMinor === 0;
  return true;
}

// Text for "missing / extra" in many mode, or '' when balanced.
export function missingText(missingMinor, currency) {
  if (missingMinor > 0) return `חסר ${formatMinor(missingMinor, currency)}`;
  if (missingMinor < 0) return `עודף ${formatMinor(-missingMinor, currency)}`;
  return '';
}

// Converter for suggestClosures. NaN when a currency is missing from the rates.
export function makeConv(rates) {
  return (minor, from, to) => {
    if (from === to) return minor;
    if (!rates || !rates[from] || !rates[to]) return NaN;
    return convert(minor, from, to, rates);
  };
}

const sameClosure = (a, b) => a.from === b.from && a.to === b.to && a.currency === b.currency;

// All closures that could be suggested now (accepted ones included).
// Only saved meals count; the current meal is excluded. Debts in a currency without a rate are skipped.
export function allClosures({ meal, bill, meals = [], expenses = [], entries = [], roundUnits = {}, rates = null }) {
  const entriesAll = deriveEntries({
    meals: meals.filter((m) => m.status === 'saved' && m.id !== meal.id),
    expenses,
    entries,
    roundUnits,
  });
  const conv = makeConv(rates);
  const list = balances(entriesAll).filter(
    (b) => b.currency === meal.currency || Number.isFinite(conv(b.minor, b.currency, meal.currency)),
  );
  const unit = meal.roundUp ? roundUnitMinor({ roundUnits }, meal.currency) : 0;
  return suggestClosures(meal, bill, list, conv, unit).filter((c) => c.mealMinor > 0 && Number.isFinite(c.minor));
}

// Suggestions not yet accepted.
export function pendingClosures(all, accepted = []) {
  return all.filter((c) => !accepted.some((a) => sameClosure(a, c)));
}

// Accepted closures that are still valid against the current suggestions (same amounts).
export function validAccepted(all, accepted = []) {
  return accepted.filter((a) => all.some((c) => sameClosure(a, c) && c.mealMinor === a.mealMinor && c.minor === a.minor));
}

const keyOf = (c) => `${c.from}|${c.to}|${c.currency}`;

// Decides which accepted closures survive a recomputation. Pure.
// - Closures saved on the snapshot of a meal being edited (meal.savedCopy, same meal currency) are historical
//   facts: they are never re-priced. They are only capped when the creditor's share of the new bill is now smaller
//   than the closure (the foreign amount shrinks in the same proportion), and dropped when the share is gone or a
//   side is no longer at the table.
// - Every other accepted closure must still match today's suggestions (`all`); foreign ones are kept
//   until the rates are known.
// Returns {kept, capped: [closure], dropped: [closure]}.
export function reconcileClosures({ accepted = [], all = [], meal, bill, ratesKnown = true }) {
  const snapshot = meal.savedCopy && meal.savedCopy.currency === meal.currency
    ? (meal.savedCopy.oldDebtClosures ?? []) : [];
  const history = accepted.filter((a) => snapshot.some((h) => keyOf(h) === keyOf(a)));
  const others = accepted.filter((a) => !history.includes(a));

  const kept = [];
  const capped = [];
  const dropped = [];
  const remaining = {};
  for (const id of meal.dinerIds) remaining[id] = bill.per[id]?.totalMinor ?? 0;

  for (const a of history) {
    const h = snapshot.find((x) => keyOf(x) === keyOf(a));
    const inMeal = meal.dinerIds.includes(h.from) && meal.dinerIds.includes(h.to);
    const room = inMeal ? remaining[h.to] : 0;
    if (room <= 0) { dropped.push(a); continue; }
    if (h.mealMinor <= room) {
      kept.push({ ...h });
      remaining[h.to] -= h.mealMinor;
    } else {
      const minor = h.currency === meal.currency ? room : Math.max(1, Math.round(h.minor * room / h.mealMinor));
      kept.push({ ...h, mealMinor: room, minor });
      if (a.mealMinor !== room || a.minor !== minor) capped.push(a); // already capped earlier: no new notice
      remaining[h.to] -= room;
    }
  }

  for (const a of others) {
    const foreignPending = a.currency !== meal.currency && !ratesKnown;
    if (foreignPending || validAccepted(all, [a]).length) kept.push(a);
    else dropped.push(a);
  }
  return { kept, capped, dropped };
}

// Banner text. own: close now? one: maybe she pays this time? Other modes: null.
export function closureText(closure, mode, names, mealCurrency) {
  const from = names[closure.from] ?? closure.from;
  const to = names[closure.to] ?? closure.to;
  if (mode === 'own') {
    const amount = formatMinor(closure.mealMinor, mealCurrency);
    const extra = closure.currency === mealCurrency ? '' : ` (${formatMinor(closure.minor, closure.currency)})`;
    return `${from} חייבת ל${to} ${amount}${extra} מהפעם הקודמת. לסגור עכשיו?`;
  }
  if (mode === 'one') return `אולי ${from} תשלם הפעם?`;
  return null;
}

// "שער מ-12.12 07:30" for live/cache rates, "שער שמור" for the bundled snapshot.
export function rateNote(rates) {
  if (!rates) return '';
  if (rates.source === 'snapshot') return 'שער שמור';
  const d = new Date(rates.fetchedAt);
  const two = (n) => String(n).padStart(2, '0');
  return `שער מ-${d.getDate()}.${d.getMonth() + 1} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

// "≈ 123.45 ₪", or null when the currency is ILS or the rate is missing.
export function ilsLine(minor, currency, rates) {
  if (currency === 'ILS' || !rates?.rates) return null;
  const ils = convert(minor, currency, 'ILS', rates.rates);
  if (!Number.isFinite(ils)) return null;
  const text = (ils / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `≈ ${text} ₪`;
}

// "New meal" link: a saved meal is kept and a fresh draft starts; a draft is discarded after a confirm;
// a saved meal being edited (it carries savedCopy) is restored from its snapshot, never deleted.
export function restartPlan(meal) {
  if (meal?.status === 'saved') return 'fresh';
  if (meal?.savedCopy) return 'cancel-edit';
  return 'discard';
}

// Waiter screen language: Hebrew in Israel (ILS), English elsewhere.
export function waiterLang(currency) {
  return currency === 'ILS' ? 'he' : 'en';
}

// Ids (in order, no duplicates) whose friend has no English name yet.
export function missingEnglishNames(ids, friendsById) {
  const out = [];
  for (const id of ids) {
    if (!String(friendsById[id]?.nameEn ?? '').trim() && !out.includes(id)) out.push(id);
  }
  return out;
}

// Optional Latin-only English name. Returns {ok, value}.
export function parseNameEn(text) {
  const v = String(text ?? '').trim();
  if (v === '') return { ok: true, value: '' };
  return /^\p{Script=Latin}[\p{Script=Latin} .'\u2019-]*$/u.test(v) ? { ok: true, value: v } : { ok: false, value: v };
}

// Marks a meal saved and persists it. The edit snapshot (savedCopy) is dropped only once the stored record
// is confirmed 'saved'; on any failure the meal goes back to a draft with its snapshot intact.
// persist(): saves the meal (never rejects); load(): resolves to the stored record (or null).
export async function finishMeal(meal, { persist, load }) {
  const snapshot = meal.savedCopy;
  meal.status = 'saved';
  delete meal.savedCopy;
  let stored = null;
  try {
    await persist();
    stored = await load();
  } catch { /* handled below */ }
  if (stored?.status !== 'saved') {
    meal.status = 'draft';
    if (snapshot !== undefined) meal.savedCopy = snapshot;
    return false;
  }
  return true;
}
