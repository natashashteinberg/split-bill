// Pure logic for the send screen, the bank and the history. No DOM. All amounts are integer minor units.
import { decimals, formatMinor } from './money.js';
import { computeBill } from './split.js';
import { roundUnitMinor } from './resultModel.js';
import { historyFor } from './ledger.js';

export const KIND_LABELS = {
  meal: 'ארוחה', expense: 'הוצאה', repay: 'החזר', close: 'סגירה', convert: 'המרה',
};

// "12.12"
export function shortDate(date) {
  const d = new Date(date);
  return `${d.getDate()}.${d.getMonth() + 1}`;
}

const timeOf = (date) => {
  const t = new Date(date).getTime();
  return Number.isFinite(t) ? t : 0;
};

// What a sent message was about: what she owes if she owes, else her total. Always > 0, so it is truthy.
export function sentKey(row) {
  return Math.max(1, row.debtMinor > 0 ? row.debtMinor : row.totalMinor);
}

// One row per diner for the send screen.
// debts = paymentDebts(meal, bill). kind: 'owes' | 'own' (paid for herself) | 'none' (owes nothing).
// sent: 'sent' | 'unsent' | 'changed' (sent, but the amount is different now).
export function sendRows(meal, bill, debts, names, meId) {
  const transfers = debts?.transfers ?? [];
  return meal.dinerIds.map((id) => {
    const owes = transfers
      .filter((t) => t.from === id && t.minor > 0)
      .map((t) => ({ to: t.to, toName: names[t.to] ?? t.to, minor: t.minor }));
    const debtMinor = owes.reduce((s, o) => s + o.minor, 0);
    const kind = owes.length ? 'owes' : (meal.payment?.mode === 'own' ? 'own' : 'none');
    const row = {
      id,
      name: names[id] ?? id,
      isMe: !!meId && id === meId,
      totalMinor: bill.per[id]?.totalMinor ?? 0,
      owes,
      debtMinor,
      owesTo: owes.map((o) => o.toName).join(' ו'),
      kind,
    };
    row.key = sentKey(row);
    const stored = meal.sentTo?.[id];
    row.sent = !stored ? 'unsent' : (typeof stored === 'number' && stored !== row.key ? 'changed' : 'sent');
    return row;
  });
}

// Her open debt from -> to in one currency (0 when none).
export function prevDebt(balancesList, from, to, currency) {
  const b = balancesList.find((x) => x.debtor === from && x.creditor === to && x.currency === currency);
  return b ? b.minor : 0;
}

// Signed prior balance between the pair in one currency: > 0 means `from` owes `to`, < 0 means `to` owes `from`.
export function prevNet(balancesList, from, to, currency) {
  const b = balancesList.find((x) => x.currency === currency
    && ((x.debtor === from && x.creditor === to) || (x.debtor === to && x.creditor === from)));
  if (!b) return 0;
  return b.debtor === from ? b.minor : -b.minor;
}

// Splits the balances into what I owe and what is owed to me.
export function myView(balancesList, meId) {
  const iOwe = [];
  const owedToMe = [];
  if (!meId) return { iOwe, owedToMe };
  for (const b of balancesList) {
    if (b.debtor === meId) iOwe.push({ other: b.creditor, currency: b.currency, minor: b.minor, balance: b });
    else if (b.creditor === meId) owedToMe.push({ other: b.debtor, currency: b.currency, minor: b.minor, balance: b });
  }
  return { iOwe, owedToMe };
}

// Lines of one pair's detail: every entry between the two in the balance's currency,
// oldest first, with the running debt (positive = the debtor owes the creditor).
export function pairHistory(balance, entries, { meals = [], expenses = [] } = {}) {
  const { debtor, creditor, currency } = balance;
  let running = 0;
  return historyFor(debtor, entries)
    .filter((e) => e.currency === currency
      && ((e.from === debtor && e.to === creditor) || (e.from === creditor && e.to === debtor)))
    .map((e) => {
      const signedMinor = e.from === debtor ? e.minor : -e.minor;
      running += signedMinor;
      let title = '';
      if (e.kind === 'meal' || e.kind === 'close') {
        const m = meals.find((x) => x.id === e.sourceId);
        title = m ? (m.restaurant || 'ארוחה') : '';
      } else if (e.kind === 'expense') {
        title = expenses.find((x) => x.id === e.sourceId)?.title ?? '';
      } else {
        title = e.note ?? '';
      }
      return {
        id: e.id,
        date: e.date,
        kind: e.kind,
        kindLabel: KIND_LABELS[e.kind] ?? e.kind,
        title,
        sourceId: e.sourceId ?? null,
        signedMinor,
        runningMinor: running,
      };
    });
}

// Hebrew messages for a new-expense form. Empty object = valid.
// form: {title, minor (null when the amount text is invalid), payerId, forIds}
export function expenseErrors(form) {
  const errors = {};
  if (!String(form.title ?? '').trim()) errors.title = 'נא למלא מה היה';
  if (!Number.isInteger(form.minor) || form.minor <= 0) errors.amount = 'נא למלא סכום תקין';
  if (!form.payerId) errors.payer = 'נא לבחור מי שילמה';
  if (!form.forIds || form.forIds.length === 0) errors.forIds = 'נא לבחור בשביל מי';
  return errors;
}

// What a payment in another currency is worth in the balance's currency, before any limit.
// rate = units of the balance currency per 1 unit of the paid currency.
export function repayConverted(balance, paidMinor, payCurrency, rate) {
  if (payCurrency === balance.currency) return paidMinor;
  const paidMajor = paidMinor / 10 ** decimals(payCurrency);
  return Math.round(paidMajor * rate * 10 ** decimals(balance.currency));
}

// How far a converted payment may be from the full debt and still count as paying it all: one minor unit of
// the paid currency (in the balance currency), at least 1% of a balance minor unit, and the rounding of a
// rate shown with 5 significant digits (1e-4 of the debt).
export function repayTolerance(balance, payCurrency, rate) {
  if (payCurrency === balance.currency) return 0;
  const oneUnit = rate * 10 ** (decimals(balance.currency) - decimals(payCurrency));
  return Math.max(oneUnit, 0.01, balance.minor * 1e-4);
}

// Unrounded exchange rate for pre-filling a form: units of `to` per 1 unit of `from`.
// rates = {base: 'USD', rates: {USD: 1, ...}}. NaN when a currency is missing.
export function suggestedRate(rates, from, to) {
  const r = rates?.rates;
  if (!r || !r[from] || !r[to]) return NaN;
  return r[to] / r[from];
}

// The ledger amount of a repayment (in the balance's currency, never above the debt) and whether it closes the debt.
export function repayPlan(balance, paidMinor, payCurrency, rate) {
  const raw = repayConverted(balance, paidMinor, payCurrency, rate);
  if (Math.abs(raw - balance.minor) <= repayTolerance(balance, payCurrency, rate)) {
    return { entryMinor: balance.minor, closes: true };
  }
  const entryMinor = Math.max(0, Math.min(raw, balance.minor));
  return { entryMinor, closes: entryMinor >= balance.minor };
}

// The meals that count for debts: saved meals, plus the snapshot of a saved meal that is being edited
// (a draft carrying savedCopy). Other drafts do not count.
export function bankMeals(meals) {
  const out = [];
  for (const m of meals) {
    if (m.status === 'saved') out.push(m);
    else if (m.savedCopy) out.push({ ...m.savedCopy, id: m.id, status: 'saved' });
  }
  return out;
}

// Confirm text before opening a saved meal for edit, given the other drafts that would be replaced.
// null when none has content (an empty draft goes silently). A saved meal under edit is not deleted:
// it goes back to its saved version.
export function replaceDraftConfirm(others) {
  const withContent = others.filter((m) => m.dinerIds?.length || m.dishes?.length);
  if (!withContent.length) return null;
  return withContent.every((m) => m.savedCopy)
    ? 'העריכה הקודמת תבוטל והארוחה תחזור לגרסה השמורה'
    : 'הטיוטה הנוכחית תימחק';
}

// Saved meals and expenses, newest first. A meal being edited is listed from its snapshot (editing: true).
// Plain drafts are not listed.
export function historyList(meals, expenses, roundUnits = {}) {
  const items = [];
  for (const draftOrSaved of meals) {
    const m = bankMeals([draftOrSaved])[0];
    if (!m) continue;
    const unit = roundUnitMinor({ roundUnits }, m.currency);
    items.push({
      type: 'meal',
      id: m.id,
      date: m.date,
      title: m.restaurant || 'ארוחה',
      currency: m.currency,
      totalMinor: computeBill(m, m.roundUp ? unit : 0).totalMinor,
      count: m.dinerIds.length,
      editing: draftOrSaved.status !== 'saved',
    });
  }
  for (const x of expenses) {
    items.push({
      type: 'expense',
      id: x.id,
      date: x.date,
      title: x.title,
      currency: x.currency,
      totalMinor: x.minor,
      count: x.forIds?.length ?? 0,
    });
  }
  return items.sort((a, b) => timeOf(b.date) - timeOf(a.date));
}

// Plain-text summary of a meal for "share summary".
export function summaryText(meal, bill, debts, names) {
  const f = (m) => formatMinor(m, meal.currency);
  const lines = [meal.restaurant ? `${meal.restaurant}, ${shortDate(meal.date)}` : `ארוחה, ${shortDate(meal.date)}`];
  for (const id of meal.dinerIds) {
    const p = bill.per[id];
    lines.push(p.coveredBy
      ? `${names[id] ?? id}: ${f(p.ownMinor)}, משלמים עבורה ${p.coveredBy.map((x) => names[x] ?? x).join(' ו')}`
      : `${names[id] ?? id}: ${f(p.totalMinor)}`);
  }
  lines.push(`סה״כ: ${f(bill.totalMinor)}`);
  for (const t of debts?.transfers ?? []) {
    lines.push(`${names[t.from] ?? t.from} חייבת ל${names[t.to] ?? t.to}: ${f(t.minor)}`);
  }
  return lines.join('\n');
}

// Items of one diner for the message: [{name, sharedCount, shareMinor}].
export function messageItems(meal, bill, id) {
  return (bill.per[id]?.items ?? []).map((it) => ({
    name: meal.dishes.find((d) => d.id === it.dishId)?.name ?? '',
    sharedCount: it.sharedWith.length + 1,
    shareMinor: it.shareMinor,
  }));
}

// Confirm text for deleting a saved meal; hasDebts: the meal created debts in the bank.
export function deleteMealConfirm(hasDebts) {
  return hasDebts
    ? 'למחוק את הארוחה? החובות שנוצרו ממנה יירדו מהבנק. החזרים שכבר נרשמו נשארים.'
    : 'למחוק את הארוחה?';
}
