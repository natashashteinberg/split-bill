// Debt ledger ("bank"). All amounts are integer minor units.
// Entry.minor > 0 increases the debt from -> to; < 0 reduces it.
import { allocate, decimals } from './money.js';
import { computeBill } from './split.js';
import { paymentDebts } from './settle.js';

// Derives the full entry list from saved meals, expenses and manual entries.
export function deriveEntries({ meals = [], expenses = [], entries = [], roundUnits = {} }) {
  const out = [];

  for (const meal of meals) {
    if (meal.status !== 'saved') continue;
    const unit = (roundUnits[meal.currency] ?? 1) * 10 ** decimals(meal.currency);
    const bill = computeBill(meal, unit);
    const { transfers } = paymentDebts(meal, bill);
    for (const t of transfers) {
      if (!t.minor) continue;
      out.push({
        id: `${meal.id}:${t.from}:${t.to}`,
        date: meal.date,
        kind: 'meal',
        sourceId: meal.id,
        from: t.from,
        to: t.to,
        currency: meal.currency,
        minor: t.minor,
      });
    }
    for (const c of meal.oldDebtClosures ?? []) {
      if (!c.minor) continue;
      out.push({
        id: `${meal.id}:close:${c.from}:${c.to}:${c.currency}`,
        date: meal.date,
        kind: 'close',
        sourceId: meal.id,
        from: c.from,
        to: c.to,
        currency: c.currency,
        minor: -c.minor,
      });
    }
  }

  for (const exp of expenses) {
    if (!exp.forIds?.length) continue;
    const shares = allocate(exp.minor, exp.forIds.map(() => 1));
    exp.forIds.forEach((forId, i) => {
      if (forId === exp.payerId || !shares[i]) return;
      out.push({
        id: `${exp.id}:${forId}:${exp.payerId}`,
        date: exp.date,
        kind: 'expense',
        sourceId: exp.id,
        from: forId,
        to: exp.payerId,
        currency: exp.currency,
        minor: shares[i],
      });
    });
  }

  for (const e of entries) out.push(e);
  return out;
}

// Net per unordered pair and currency. Result: {debtor, creditor, currency, minor > 0}.
export function balances(entries) {
  const nets = new Map(); // key -> {lo, hi, currency, net}; net > 0 means lo owes hi
  for (const e of entries) {
    if (!e.minor || e.from === e.to) continue;
    const swap = e.from > e.to;
    const lo = swap ? e.to : e.from;
    const hi = swap ? e.from : e.to;
    const key = `${e.currency}|${lo}|${hi}`;
    const cur = nets.get(key) ?? { lo, hi, currency: e.currency, net: 0 };
    cur.net += swap ? -e.minor : e.minor;
    nets.set(key, cur);
  }
  const list = [];
  for (const { lo, hi, currency, net } of nets.values()) {
    if (net === 0) continue;
    list.push(
      net > 0
        ? { debtor: lo, creditor: hi, currency, minor: net }
        : { debtor: hi, creditor: lo, currency, minor: -net },
    );
  }
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return list.sort(
    (a, b) => cmp(a.currency, b.currency) || cmp(a.debtor, b.debtor) || cmp(a.creditor, b.creditor),
  );
}

export function historyFor(friendId, entries) {
  return entries
    .filter((e) => e.from === friendId || e.to === friendId)
    .map((e, i) => ({ e, i }))
    .sort((a, b) => (a.e.date < b.e.date ? -1 : a.e.date > b.e.date ? 1 : a.i - b.i))
    .map((x) => x.e);
}

// Suggests how much of each open debt between two diners can be settled inside this meal,
// capped by the creditor's own share of the bill.
// unit (minor units, optional): when the meal rounds up, each closure is rounded DOWN to a multiple of it so that
// every amount paid at the table stays round; the foreign amount is converted back from the rounded one.
export function suggestClosures(meal, bill, balancesList, conv, unit = 0) {
  const inMeal = new Set(meal.dinerIds);
  const remaining = {};
  for (const id of meal.dinerIds) remaining[id] = bill.per[id].totalMinor;
  const closures = [];
  for (const bal of balancesList) {
    if (!inMeal.has(bal.debtor) || !inMeal.has(bal.creditor)) continue;
    const debtInMeal =
      bal.currency === meal.currency ? bal.minor : conv(bal.minor, bal.currency, meal.currency);
    let x = Math.min(debtInMeal, remaining[bal.creditor]);
    if (unit > 1) x = Math.floor(x / unit) * unit;
    if (x <= 0) continue;
    closures.push({
      from: bal.debtor,
      to: bal.creditor,
      currency: bal.currency,
      mealMinor: x,
      minor: x === debtInMeal ? bal.minor : conv(x, meal.currency, bal.currency),
    });
    remaining[bal.creditor] -= x;
  }
  return closures;
}

// What each diner pays at the table in 'own' mode after old debts are closed.
export function applyClosuresToOwn(meal, bill) {
  const pay = {};
  for (const id of meal.dinerIds) pay[id] = bill.per[id].totalMinor;
  for (const c of meal.oldDebtClosures ?? []) {
    pay[c.from] = (pay[c.from] ?? 0) + c.mealMinor;
    pay[c.to] = (pay[c.to] ?? 0) - c.mealMinor;
  }
  return pay;
}

// `from` is the debtor who pays back `minor`.
export function repayEntry({ from, to, minor, currency, method, rate }) {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    date: now,
    updatedAt: now,
    kind: 'repay',
    from,
    to,
    currency,
    minor: -minor,
    method,
    rate: rate ?? null,
    note: '',
  };
}

// Converts a balance to another currency. rate = units of toCurrency per 1 unit of balance.currency.
export function convertEntries(balance, toCurrency, rate) {
  const newMinor = Math.round(
    (balance.minor / 10 ** decimals(balance.currency)) * rate * 10 ** decimals(toCurrency),
  );
  const now = Date.now();
  const base = {
    date: now,
    updatedAt: now,
    kind: 'convert',
    from: balance.debtor,
    to: balance.creditor,
    method: null,
    rate,
    note: '',
  };
  return [
    { ...base, id: crypto.randomUUID(), currency: balance.currency, minor: -balance.minor },
    { ...base, id: crypto.randomUUID(), currency: toCurrency, minor: newMinor },
  ];
}
