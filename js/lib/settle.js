// Payment modes, minimal transfers and waiter lines. All amounts are integer minor units.
import { formatMinor } from './money.js';
import { activeCovers } from './split.js';

// Greedy settlement: the largest debtor pays the largest creditor min(debt, credit).
// net[id] > 0 means the person is owed money; < 0 means she owes. Ties follow Object.keys order.
export function minTransfers(net) {
  const bal = { ...net };
  const keys = Object.keys(bal);
  const transfers = [];
  for (;;) {
    let debtor = null;
    let creditor = null;
    for (const k of keys) {
      if (bal[k] < 0 && (debtor === null || bal[k] < bal[debtor])) debtor = k;
      if (bal[k] > 0 && (creditor === null || bal[k] > bal[creditor])) creditor = k;
    }
    if (debtor === null || creditor === null) break;
    const minor = Math.min(-bal[debtor], bal[creditor]);
    transfers.push({ from: debtor, to: creditor, minor });
    bal[debtor] += minor;
    bal[creditor] -= minor;
  }
  return transfers;
}

function dropSettled(transfers, settledOnSpot = []) {
  return transfers.filter((t) => !settledOnSpot.some((s) => s.from === t.from && s.to === t.to));
}

export function paymentDebts(meal, bill) {
  const { mode, payers = [] } = meal.payment;
  let transfers = [];
  let missingMinor = 0;

  if (mode === 'one') {
    const payerId = payers[0]?.friendId;
    for (const id of meal.dinerIds) {
      if (id === payerId) continue;
      const minor = bill.per[id].totalMinor;
      if (minor > 0) transfers.push({ from: id, to: payerId, minor });
    }
  } else if (mode === 'many') {
    const paid = {};
    for (const id of meal.dinerIds) paid[id] = 0;
    let paidSum = 0;
    for (const p of payers) {
      paid[p.friendId] = (paid[p.friendId] ?? 0) + p.minor;
      paidSum += p.minor;
    }
    missingMinor = bill.totalMinor - paidSum;
    if (missingMinor !== 0) return { transfers: [], missingMinor };
    const net = {};
    for (const id of meal.dinerIds) net[id] = paid[id] - bill.per[id].totalMinor;
    for (const id of Object.keys(paid)) if (!(id in net)) net[id] = paid[id];
    transfers = minTransfers(net);
  }

  return { transfers: dropSettled(transfers, meal.settledOnSpot), missingMinor };
}

// Friend ids that appear in the waiter lines, in line order.
export function waiterIds(meal) {
  const { mode, payers = [] } = meal.payment;
  if (mode === 'one') return payers[0] ? [payers[0].friendId] : [];
  if (mode === 'many') return payers.map((p) => p.friendId);
  const covered = activeCovers(meal);
  return meal.dinerIds.filter((id) => !covered[id]);
}

// lang 'en' (abroad): "Card – Name: €1.00". lang 'he' (ILS): "Name: אשראי, 29.70 ₪".
export function waiterLines(meal, bill, names, payOverrides = {}, lang = 'en') {
  const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: meal.currency });
  const amount = (minor) => {
    const digits = fmt.resolvedOptions().maximumFractionDigits;
    return fmt.format(minor / 10 ** digits);
  };
  const line = (method, id, minor) => (lang === 'he'
    ? `\u2068${names[id] ?? id}\u2069: ${method === 'cash' ? 'מזומן' : 'אשראי'}, ${formatMinor(minor, meal.currency)}`
    : `${method === 'cash' ? 'Cash' : 'Card'} – \u2068${names[id] ?? id}\u2069: ${amount(minor)}`);
  const { mode, methods = {}, payers = [] } = meal.payment;

  if (mode === 'one') {
    const p = payers[0];
    return p ? [line(p.method, p.friendId, bill.totalMinor)] : [];
  }
  if (mode === 'many') return payers.map((p) => line(p.method, p.friendId, p.minor));
  // A diner someone else pays for has nothing to pay at the table.
  return meal.dinerIds.filter((id) => !bill.per[id]?.coveredBy).map((id) =>
    line(methods[id] ?? 'card', id, payOverrides[id] ?? bill.per[id].totalMinor),
  );
}
