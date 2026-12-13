// Send screen: one row per diner with a WhatsApp link, plus "share summary".
// mountSend(root, {db, mealId, meal?, persist?, only?, title?, onNewMeal?, onDone?}) -> cleanup
//   meal/persist: the wizard's live meal and its save function (so a send is not overwritten by the wizard).
//   only: a friend id; shows just that diner (used from the diner card).
// Rule: a send only updates the row in place; nothing is rebuilt.
import { el } from './dom.js';
import { showToast } from './dinerCard.js';
import { loadRates } from './ratesLoad.js';
import { getSettings } from '../db.js';
import { displayNames } from '../lib/people.js';
import { ltrMoney } from '../lib/money.js';
import { convert } from '../lib/rates.js';
import { billFor } from '../lib/resultModel.js';
import { paymentDebts } from '../lib/settle.js';
import { deriveEntries, balances } from '../lib/ledger.js';
import { mealMessage, waLinks } from '../lib/whatsapp.js';
import { sendRows, prevNet, messageItems, summaryText, bankMeals } from '../lib/bankModel.js';
import { openWhatsApp } from './waOpen.js';

export function mountSend(root, { db, mealId, meal: liveMeal, persist, only = null, title = 'שליחת הודעות', onNewMeal, onDone } = {}) {
  let alive = true;
  let ctx = null; // {meal, friends, names, bill, debts, rows, prevBalances}
  let rates = null;

  root.replaceChildren(el('p', { class: 'muted', text: 'טוען…' }));

  const phoneOf = (id) => ctx.friends.find((f) => f.id === id)?.phone ?? null;

  // The message text for one row, from the current data.
  function messageFor(row) {
    const { meal, bill, names } = ctx;
    const per = bill.per[row.id];
    const single = row.owes.length === 1 ? row.owes[0] : null;
    const prevMinor = single ? prevNet(ctx.prevBalances, row.id, single.to, meal.currency) : 0;
    const owesList = row.owes.length > 1
      ? row.owes.map((o) => ({ ...o, prevMinor: prevNet(ctx.prevBalances, row.id, o.to, meal.currency) }))
      : null;
    // What she really owes after netting: only positive per-creditor totals count.
    const owedNow = owesList
      ? owesList.reduce((s, o) => s + Math.max(0, o.minor + o.prevMinor), 0)
      : Math.max(0, row.debtMinor + prevMinor);
    let ilsMinor;
    if (owedNow > 0 && meal.currency !== 'ILS' && rates?.rates) {
      const v = convert(owedNow, meal.currency, 'ILS', rates.rates);
      if (Number.isFinite(v)) ilsMinor = v;
    }
    return mealMessage({
      name: names[row.id],
      restaurant: meal.restaurant,
      date: meal.date,
      items: messageItems(meal, bill, row.id),
      // taxes and cover are part of her food line so that the numbers add up
      foodMinor: per.foodMinor + per.extrasMinor,
      tipMinor: per.tipMinor,
      covers: (per.covers ?? []).map((c) => ({ name: names[c.guestId] ?? '', minor: c.minor })),
      owesTo: row.owes.length ? row.owesTo : null,
      owesList,
      mealDebtMinor: row.debtMinor,
      prevDebtMinor: prevMinor,
      currency: meal.currency,
      ilsMinor,
    });
  }

  async function save() {
    if (persist) await persist();
    else await db.meals.put(structuredClone(ctx.meal));
  }

  function paintStatus(view) {
    const { row } = view;
    const text = row.sent === 'sent' ? '✓ נשלחה'
      : row.sent === 'changed' ? 'הסכום השתנה — לשלוח שוב'
        : 'לא נשלחה';
    view.status.textContent = text;
    view.status.classList.toggle('ok', row.sent === 'sent');
    view.status.classList.toggle('warn', row.sent === 'changed');
    if (view.button.tagName === 'A') view.button.textContent = row.sent === 'sent' ? 'שלחי שוב' : 'שלחי';
  }

  function onSendClick(view) {
    const { row } = view;
    const text = messageFor(row);
    const links = waLinks(phoneOf(row.id), text);
    ctx.meal.sentTo = { ...(ctx.meal.sentTo ?? {}), [row.id]: row.key };
    row.sent = 'sent';
    paintStatus(view);
    save().catch(() => showToast('השמירה נכשלה'));
    // The anchor opens the app; this arms the single web fallback.
    openWhatsApp(links);
  }

  function rowView(row) {
    const { meal, friends } = ctx;
    const friend = friends.find((f) => f.id === row.id);
    const money = (m) => el('bdi', { dir: 'ltr', text: ltrMoney(m, meal.currency) });
    const what = row.kind === 'owes'
      ? el('span', { class: 'send-what' }, [`חייבת ל${row.owesTo}: `, money(row.debtMinor)])
      : el('span', {
        class: 'send-what',
        text: ctx.bill.per[row.id]?.coveredBy ? 'משלמים עבורה' : row.kind === 'own' ? 'שילמה בעצמה' : 'לא חייבת',
      });
    const status = el('span', { class: 'send-status', role: 'status' });
    let button = null;
    if (row.isMe) {
      status.textContent = 'זו את';
    } else {
      // Without a phone WhatsApp asks whom to send to.
      button = el('a', {
        class: 'btn primary', role: 'button', rel: 'noopener', href: waLinks(friend?.phone, messageFor(row)).app, text: 'שלחי',
      });
    }
    const view = { row, status, button };
    const node = el('div', { class: 'send-row card' }, [
      el('span', { class: 'res-dot', style: `background:${friend?.color ?? '#8A6A55'}`, 'aria-hidden': 'true' }),
      el('span', { class: 'send-text' }, [el('span', { class: 'send-name', text: row.name }), what, status]),
      button,
    ]);
    if (button?.tagName === 'A') button.addEventListener('click', () => onSendClick(view));
    if (!row.isMe) paintStatus(view);
    view.node = node;
    return view;
  }

  // Links carry the ILS amount, so they are refreshed in place when the rates arrive.
  function refreshLinks(views) {
    for (const v of views) {
      if (v.button?.tagName === 'A') v.button.setAttribute('href', waLinks(phoneOf(v.row.id), messageFor(v.row)).app);
    }
  }

  async function shareSummary() {
    const text = summaryText(ctx.meal, ctx.bill, ctx.debts, ctx.names);
    if (typeof navigator.share === 'function') {
      try { await navigator.share({ text }); } catch { /* cancelled */ }
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('הסיכום הועתק');
    } catch {
      showToast('ההעתקה נכשלה');
    }
  }

  (async () => {
    try {
      const [friends, settings, meals, expenses, entries] = await Promise.all([
        db.friends.all(), getSettings(db), db.meals.all(), db.expenses.all(), db.entries.all(),
      ]);
      const meal = liveMeal ?? await db.meals.get(mealId);
      if (!meal) throw new Error('no meal');
      const names = displayNames(friends);
      const bill = billFor(meal, settings);
      const debts = paymentDebts(meal, bill);
      // Debts from before this meal: everything except it, minus what this meal closed.
      const others = deriveEntries({
        meals: bankMeals(meals).filter((m) => m.id !== meal.id), expenses, entries, roundUnits: settings.roundUnits,
      });
      const closes = deriveEntries({
        meals: [{ ...meal, status: 'saved' }], roundUnits: settings.roundUnits,
      }).filter((e) => e.kind === 'close');
      const prevBalances = balances([...others, ...closes]);
      let rows = sendRows(meal, bill, debts, names, settings.meId);
      if (only) rows = rows.filter((r) => r.id === only);
      ctx = { meal, friends, names, bill, debts, rows, prevBalances };
    } catch {
      if (alive) root.replaceChildren(el('p', { class: 'field-error', text: 'שגיאה בטעינה' }));
      return;
    }
    if (!alive) return;

    const views = ctx.rows.map(rowView);
    const head = only
      ? [el('h2', { class: 'section-title', text: `שליחה ל${ctx.names[only] ?? ''}` })]
      : [
        el('h2', { class: 'section-title', text: title }),
        el('p', { class: 'muted', text: 'מי שעוד לא קיבלה הודעה מסומנת "לא נשלחה".' }),
      ];
    const foot = [];
    if (!only) {
      foot.push(el('button', { type: 'button', class: 'wide', text: 'שיתוף סיכום', onclick: () => { shareSummary(); } }));
      if (onNewMeal) {
        foot.push(el('button', {
          type: 'button', class: 'primary wide', text: 'ארוחה חדשה',
          onclick: (e) => { e.currentTarget.disabled = true; Promise.resolve(onNewMeal()).catch(() => { e.currentTarget.disabled = false; }); },
        }));
      }
      if (onDone) foot.push(el('button', { type: 'button', class: 'wide', text: 'סיום', onclick: () => onDone() }));
    }
    root.replaceChildren(...head, ...views.map((v) => v.node), ...foot);

    loadRates().then((r) => {
      if (!alive) return;
      rates = r;
      refreshLinks(views);
    }).catch(() => {});
  })();

  return () => { alive = false; };
}
