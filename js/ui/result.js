// Step 4 of the meal wizard: result table, bill check, rounding, payment, finish.
// Rule: inputs update text nodes only; sections are re-rendered after completed actions
// (round switch, mode switch, banner accept), never on input/blur/change.
import { el, rateCredit } from './dom.js';
import { maybeBackupReminder } from './backupUi.js';
import { guarded } from './friends.js';
import { openDinerCard, showToast } from './dinerCard.js';
import { mountPayment } from './payment.js';
import { mountSend } from './send.js';
import { openSheet, closeSheet } from './sheet.js';
import { getSettings } from '../db.js';
import { displayNames } from '../lib/people.js';
import { ltrMoney, toMinor } from '../lib/money.js';
import { minorToText } from '../lib/mealDraft.js';
import { setCover } from '../lib/split.js';
import { getRates } from '../lib/rates.js';
import { store } from '../lib/store.js';
import { bankMeals } from '../lib/bankModel.js';
import {
  billFor, billDiffMessage, canFinish, displayDebts, allClosures, pendingClosures, reconcileClosures,
  rateNote, ilsLine, finishMeal,
} from '../lib/resultModel.js';

let snapshotPromise = null;
function loadSnapshot() {
  if (!snapshotPromise) {
    snapshotPromise = fetch('data/rates-snapshot.json').then((r) => r.json()).catch(() => null);
  }
  return snapshotPromise;
}

async function loadRates() {
  const snapshot = await loadSnapshot();
  return getRates({ fetch: window.fetch.bind(window), store, now: Date.now, snapshot });
}

const closureKey = (c) => `${c.from}|${c.to}|${c.currency}`;

export function mountResult(root, { db, meal, persist, goStep, newMeal }) {
  let alive = true;
  let friends = [];
  let names = {};
  let settings = null;
  let data = { meals: [], expenses: [], entries: [] };
  let rates = null; // full object from getRates: {rates, fetchedAt, source}
  let paymentView = null;
  let disposeSend = null;
  let blocked = false; // an invalid amount in the many-payers fields
  const dismissed = new Set();

  const cur = meal.currency;
  const bill = () => billFor(meal, settings);

  root.replaceChildren(el('p', { class: 'muted', text: 'טוען…' }));

  // ---------- result table ----------

  const tableSlot = el('div', { class: 'card result-card' });
  const totalSlot = el('div', { class: 'sum-row total' });
  const ilsEl = el('p', { class: 'ils muted' });
  const noteEl = el('p', { class: 'rate-note muted' });
  const creditEl = rateCredit();
  creditEl.hidden = true;
  const sumCard = el('div', { class: 'card summary' }, [totalSlot, ilsEl, noteEl, creditEl]);

  function renderTable() {
    const b = bill();
    const showExtras = meal.dinerIds.some((id) => b.per[id].extrasMinor !== 0);
    const cell = (minor, cls = '') => el('td', { class: cls }, [el('bdi', { dir: 'ltr', text: ltrMoney(minor, cur) })]);
    const head = el('tr', {}, [
      el('th', { scope: 'col', text: 'סועדת' }),
      el('th', { scope: 'col', text: 'אוכל' }),
      showExtras ? el('th', { scope: 'col', text: 'תוספות' }) : null,
      el('th', { scope: 'col', text: 'טיפ' }),
      el('th', { scope: 'col', text: 'לתשלום' }),
    ]);
    const rows = meal.dinerIds.map((id) => {
      const p = b.per[id];
      const color = friends.find((f) => f.id === id)?.color ?? '#8A6A55';
      const nameBtn = el('button', { type: 'button', class: 'res-name', style: `--c:${color}` }, [
        el('span', { class: 'res-dot', style: `background:${color}`, 'aria-hidden': 'true' }),
        el('span', { text: names[id] ?? id }),
      ]);
      nameBtn.addEventListener('click', () => openDinerCard({
        meal, bill: b, friendId: id, names, color,
        onEditDish: () => {},
        onSend: (id) => openSendSheet(id),
        onCover: (guest, payers) => {
          Object.assign(meal, setCover(meal, guest, payers));
          persist();
          refreshAll();
        },
      }));
      return el('tr', {}, [
        el('th', { scope: 'row' }, [nameBtn]),
        cell(p.foodMinor),
        showExtras ? cell(p.extrasMinor) : null,
        cell(p.tipMinor),
        cell(p.totalMinor, 'res-total'),
      ]);
    });
    tableSlot.replaceChildren(el('table', { class: 'res-table' }, [
      el('thead', {}, [head]),
      el('tbody', {}, rows),
    ]));
    totalSlot.replaceChildren(el('span', { text: 'סה״כ' }), el('bdi', { dir: 'ltr', class: 'big', text: ltrMoney(b.totalMinor, cur) }));
    renderIls();
  }

  // Shown only when the rate is known; stays empty (hidden) otherwise.
  function renderIls() {
    const line = rates ? ilsLine(bill().totalMinor, cur, rates) : null;
    ilsEl.textContent = line ?? '';
    ilsEl.hidden = !line;
    const note = line ? rateNote(rates) : '';
    noteEl.textContent = note;
    noteEl.hidden = !note;
    creditEl.hidden = !line;
  }

  // ---------- bill check and rounding ----------

  const checkInput = el('input', {
    type: 'text', id: 'm-bill-total', inputmode: 'decimal', placeholder: 'למשל: 121,00', autocomplete: 'off',
    value: meal.billTotalMinor != null ? minorToText(meal.billTotalMinor, cur) : '',
  });
  const checkMsg = el('p', { class: 'field-error', role: 'status' });
  const checkBlock = el('div', {}, [
    el('label', { for: 'm-bill-total', class: 'field-label', text: 'הסכום בחשבון' }), checkInput, checkMsg,
  ]);
  function paintCheck() {
    const text = checkInput.value.trim();
    if (text === '') { checkMsg.textContent = ''; return null; }
    const v = toMinor(text, cur);
    if (v === null) { checkMsg.textContent = 'סכום לא תקין'; return undefined; }
    checkMsg.textContent = billDiffMessage(meal, v) ?? '';
    return v;
  }
  checkInput.addEventListener('input', paintCheck);
  checkInput.addEventListener('change', () => {
    const v = paintCheck();
    if (v === undefined) return;
    meal.billTotalMinor = v;
    persist();
  });

  const roundInput = el('input', { type: 'checkbox', id: 'm-round', role: 'switch' });
  roundInput.checked = !!meal.roundUp;
  const roundRow = el('label', { class: 'switch', for: 'm-round' }, [roundInput, el('span', { text: 'לעגל?' })]);
  roundInput.addEventListener('change', () => {
    meal.roundUp = roundInput.checked;
    persist();
    refreshAll();
  });

  // ---------- old debts ----------

  function closureContext() {
    return {
      meal, bill: bill(),
      meals: data.meals, expenses: data.expenses, entries: data.entries,
      roundUnits: settings.roundUnits, rates: rates?.rates ?? null,
    };
  }
  function computeClosures() {
    const all = allClosures(closureContext());
    // Closures of a saved meal being edited are historical facts and are never re-priced (see reconcileClosures).
    const before = meal.oldDebtClosures ?? [];
    const { kept, capped, dropped } = reconcileClosures({
      accepted: before, all, meal, bill: bill(), ratesKnown: !!rates,
    });
    const changed = kept.length !== before.length
      || kept.some((k, i) => k.mealMinor !== before[i]?.mealMinor || k.minor !== before[i]?.minor || closureKey(k) !== closureKey(before[i]));
    if (changed) {
      meal.oldDebtClosures = kept;
      persist();
    }
    if (capped.length) showToast('קיזוז החוב הקודם הוקטן');
    else if (dropped.length) showToast('קיזוז החוב הקודם בוטל');
    const pending = pendingClosures(all, meal.oldDebtClosures).filter((c) => !dismissed.has(closureKey(c)));
    return { pending, accepted: meal.oldDebtClosures ?? [] };
  }

  // ---------- payment ----------

  const paymentSlot = el('div', { class: 'payment' });
  const back = el('button', { type: 'button', text: 'הקודם', onclick: (e) => guarded(e.currentTarget, async () => { await goStep(3); return true; }) });
  const finish = el('button', { type: 'button', class: 'primary', text: 'סיום' });
  const nav = el('div', { class: 'wizard-nav' }, [back, finish]);

  function updateFinish() {
    const b = bill();
    finish.disabled = blocked || !canFinish(meal, b, displayDebts(meal, b));
  }

  const api = {
    meal, db, names: null, friends: null,
    getBill: bill,
    persist: () => persist(),
    closures: () => computeClosures(),
    acceptClosure(c) {
      meal.oldDebtClosures = [...(meal.oldDebtClosures ?? []), {
        from: c.from, to: c.to, currency: c.currency, minor: c.minor, mealMinor: c.mealMinor,
      }];
      persist();
      renderPayment();
    },
    cancelClosure(c) {
      meal.oldDebtClosures = (meal.oldDebtClosures ?? []).filter((a) => closureKey(a) !== closureKey(c));
      persist();
      renderPayment();
    },
    dismissClosure(c) {
      dismissed.add(closureKey(c));
      renderPayment();
    },
    onChange(isBlocked = false) {
      blocked = isBlocked;
      updateFinish();
    },
    afterModeChange() {
      blocked = false;
      renderPayment();
    },
  };

  function renderPayment() {
    api.names = names;
    api.friends = friends;
    blocked = false; // a rebuild starts with empty error state
    paymentView = mountPayment(paymentSlot, api);
    updateFinish();
  }

  function refreshAll() {
    blocked = false;
    renderTable();
    paintCheck();
    renderPayment();
  }

  // ---------- finish ----------

  finish.addEventListener('click', () => guarded(finish, async () => {
    if (!canFinish(meal, bill(), displayDebts(meal, bill()))) return false;
    const live = await getSettings(db);
    try {
      await db.settings.put({ ...live, lastCurrency: meal.currency });
    } catch {
      checkMsg.textContent = 'השמירה נכשלה, נסי שוב';
      return false;
    }
    const ok = await finishMeal(meal, {
      persist,
      load: () => (meal.id ? db.meals.get(meal.id) : null),
    });
    if (!ok) {
      checkMsg.textContent = 'השמירה נכשלה, נסי שוב';
      return false;
    }
    showDone();
    const hasDebt = displayDebts(meal, bill()).transfers.some((t) => !t.settled);
    maybeBackupReminder(db, { hasDebt }).catch(() => {});
    return true;
  }));

  // The send flow for one diner, from her card.
  function openSendSheet(friendId) {
    const box = el('div', { class: 'form' });
    const dispose = mountSend(box, { db, meal, persist, only: friendId });
    const sheet = openSheet(box);
    const mo = new MutationObserver(() => {
      if (!sheet.isConnected) { mo.disconnect(); dispose(); }
    });
    mo.observe(document.body, { childList: true });
  }

  function showDone() {
    closeSheet();
    const box = el('div');
    root.replaceChildren(box);
    disposeSend = mountSend(box, { db, meal, persist, title: 'הארוחה נשמרה ✓', onNewMeal: newMeal });
  }

  // ---------- init ----------

  (async () => {
    try {
      friends = await db.friends.all();
      names = displayNames(friends);
      settings = await getSettings(db);
      try {
        const [meals, expenses, entries] = await Promise.all([db.meals.all(), db.expenses.all(), db.entries.all()]);
        data = { meals: bankMeals(meals), expenses, entries };
      } catch { /* no old debts without the ledger */ }
    } catch {
      if (alive) root.replaceChildren(el('p', { class: 'field-error', text: 'שגיאה בטעינה' }));
      return;
    }
    if (!alive) return;

    root.replaceChildren(
      tableSlot, sumCard, checkBlock, roundRow, paymentSlot, nav,
    );
    renderTable();
    paintCheck();
    renderPayment();

    // Rates never block the screen: ILS and foreign-currency debts appear when they arrive.
    loadRates().then((r) => {
      if (!alive) return;
      const sig = JSON.stringify(computeClosures());
      rates = r;
      renderIls();
      if (JSON.stringify(computeClosures()) !== sig) paymentView?.renderBanners();
    }).catch(() => {});
  })();

  return () => { alive = false; disposeSend?.(); };
}
