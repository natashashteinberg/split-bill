// History (#history): saved meals and expenses, newest first. A meal opens as a read-only table with
// the diner cards, a send button and "edit" (which turns it back into a draft at step 2).
import { registerView } from './tabs.js';
import { openSheet } from './sheet.js';
import { el } from './dom.js';
import { guarded } from './friends.js';
import { createTable } from './table.js';
import { openDinerCard, showToast } from './dinerCard.js';
import { mountSend } from './send.js';
import { getSettings } from '../db.js';
import { displayNames } from '../lib/people.js';
import { ltrMoney } from '../lib/money.js';
import { billFor } from '../lib/resultModel.js';
import { historyList, shortDate, bankMeals, replaceDraftConfirm, deleteMealConfirm } from '../lib/bankModel.js';
import { paymentDebts } from '../lib/settle.js';

export function mountHistory(root, { db }) {
  let alive = true;
  let inner = null; // cleanup of whatever the open detail mounted
  let friends = [];
  let names = {};
  let settings = null;

  function leave() {
    inner?.();
    inner = null;
  }

  const money = (minor, cur) => el('bdi', { dir: 'ltr', text: ltrMoney(minor, cur) });
  const backBtn = (onBack) => el('button', { type: 'button', class: 'link', text: '‹ חזרה', onclick: onBack });

  async function loadBase() {
    [friends, settings] = await Promise.all([db.friends.all(), getSettings(db)]);
    names = displayNames(friends);
  }

  // ---------- list ----------

  async function showList() {
    leave();
    root.replaceChildren(el('p', { class: 'muted', text: 'טוען…' }));
    let items;
    try {
      await loadBase();
      const [meals, expenses] = await Promise.all([db.meals.all(), db.expenses.all()]);
      items = historyList(meals, expenses, settings.roundUnits);
    } catch {
      if (alive) root.replaceChildren(el('p', { class: 'field-error', text: 'שגיאה בטעינה' }));
      return;
    }
    if (!alive) return;
    if (!items.length) {
      root.replaceChildren(el('div', { class: 'card done-card' }, [
        el('h2', { text: 'עוד אין היסטוריה' }),
        el('p', { class: 'muted', text: 'ארוחות והוצאות שנשמרו יופיעו כאן.' }),
      ]));
      return;
    }
    if (location.hash !== '#history') history.replaceState(null, '', '#history');
    root.replaceChildren(...items.map((it) => {
      const sub = it.type === 'meal' ? `${it.count} סועדות` : `${it.count} משתתפות`;
      const btn = el('button', { type: 'button', class: 'friend-row hist-row' }, [
        el('span', { class: 'hist-date', text: shortDate(it.date) }),
        el('span', { class: 'friend-text' }, [
          el('span', { class: 'friend-name', text: it.type === 'expense' ? `${it.title} · הוצאה` : it.title }),
          el('span', { class: 'friend-phone' }, [sub, it.editing ? el('span', { class: 'hist-tag', text: ' · בעריכה' }) : null]),
        ]),
        money(it.totalMinor, it.currency),
      ]);
      btn.addEventListener('click', () => (it.type === 'meal' ? openMeal(it.id) : openExpense(it.id)));
      return btn;
    }));
  }

  // ---------- one meal ----------

  async function openMeal(id) {
    leave();
    let meal;
    try {
      await loadBase();
      // A meal being edited shows its saved snapshot.
      const raw = await db.meals.get(id);
      meal = raw ? bankMeals([raw])[0] : null;
      if (meal && raw.status !== 'saved') meal.editing = true;
    } catch { meal = null; }
    if (!alive) return;
    if (!meal) { await showList(); return; }

    const cur = meal.currency;
    const bill = billFor(meal, settings);
    const tableSlot = el('div', { id: 'table-slot' });
    const table = createTable(tableSlot, { onDinerTap: openCard, onDishTap: () => {} });

    function openCard(friendId) {
      table.highlight(friendId);
      openDinerCard({
        meal, bill, friendId, names,
        color: friends.find((f) => f.id === friendId)?.color,
        onEditDish: () => {},
        // A meal under edit shows its saved snapshot, but a message would carry the unsaved edits: no send.
        onSend: meal.editing ? null : (fid) => openSendSheet(fid),
        onClose: () => table.highlight(null),
      });
    }

    function openSendSheet(friendId) {
      const box = el('div', { class: 'form' });
      const dispose = mountSend(box, { db, mealId: meal.id, only: friendId });
      const sheet = openSheet(box);
      const mo = new MutationObserver(() => {
        if (!sheet.isConnected) { mo.disconnect(); dispose(); }
      });
      mo.observe(document.body, { childList: true });
    }

    const totals = el('div', { class: 'card' }, meal.dinerIds.map((fid) => {
      const f = friends.find((x) => x.id === fid);
      const row = el('button', { type: 'button', class: 'hist-diner' }, [
        el('span', { class: 'res-dot', style: `background:${f?.color ?? '#8A6A55'}`, 'aria-hidden': 'true' }),
        el('span', { class: 'hist-diner-name', text: names[fid] ?? '?' }),
        money(bill.per[fid]?.totalMinor ?? 0, cur),
      ]);
      row.addEventListener('click', () => openCard(fid));
      return row;
    }));

    const send = el('button', { type: 'button', class: 'primary', text: 'שליחה', onclick: () => openSend(meal.id) });
    const edit = el('button', { type: 'button', text: 'עריכה' });
    const resume = el('button', { type: 'button', class: 'primary', text: 'המשך עריכה', onclick: () => { location.hash = '#meal'; } });
    const msg = el('p', { class: 'field-error', role: 'status' });
    edit.addEventListener('click', () => guarded(edit, async () => {
      msg.textContent = '';
      try {
        const others = (await db.meals.all()).filter((m) => m.status === 'draft' && m.id !== meal.id);
        // An empty draft goes silently; one with content needs a confirm.
        const confirmText = replaceDraftConfirm(others);
        if (confirmText && !window.confirm(confirmText)) return false;
        for (const d of others) {
          // Another meal that was being edited goes back to its saved version; it is never deleted.
          if (d.savedCopy) await db.meals.put({ ...structuredClone(d.savedCopy), id: d.id, status: 'saved' });
          else await db.meals.remove(d.id);
        }
        const fresh = await db.meals.get(meal.id);
        const snapshot = structuredClone(fresh);
        delete snapshot.savedCopy;
        await db.meals.put({ ...fresh, status: 'draft', step: 2, savedCopy: snapshot });
      } catch {
        msg.textContent = 'השמירה נכשלה, נסי שוב';
        return false;
      }
      location.hash = '#meal';
      return true;
    }));

    const del = el('button', { type: 'button', class: 'danger wide', text: 'מחיקת הארוחה' });
    del.addEventListener('click', () => guarded(del, async () => {
      const hasDebts = paymentDebts(meal, bill).transfers.some((t) => t.minor) || (meal.oldDebtClosures ?? []).length > 0;
      if (!window.confirm(deleteMealConfirm(hasDebts))) return false;
      try {
        await db.meals.remove(meal.id);
      } catch {
        msg.textContent = 'המחיקה נכשלה, נסי שוב';
        return false;
      }
      showToast('הארוחה נמחקה');
      await showList();
      return true;
    }));

    root.replaceChildren(
      backBtn(showList),
      el('h2', { class: 'section-title', text: `${meal.restaurant || 'ארוחה'} · ${shortDate(meal.date)}` }),
      tableSlot,
      el('div', { class: 'card subtotal' }, [el('span', { text: 'סה״כ' }), el('strong', {}, [money(bill.totalMinor, cur)])]),
      totals,
      el('div', { class: 'wizard-nav' }, meal.editing ? [resume] : [edit, send]),
      // A meal under edit is deleted from the edit flow only after it is saved again.
      meal.editing ? null : del,
      msg,
    );
    table.setDiners(friends);
    table.update(meal);
  }

  // ---------- send for a saved meal ----------

  function openSend(id) {
    leave();
    const box = el('div');
    root.replaceChildren(backBtn(() => openMeal(id)), box);
    inner = mountSend(box, { db, mealId: id });
  }

  // ---------- one expense ----------

  async function openExpense(id) {
    leave();
    let exp;
    try {
      await loadBase();
      exp = await db.expenses.get(id);
    } catch { exp = null; }
    if (!alive) return;
    if (!exp) { await showList(); return; }
    const cur = exp.currency;
    const msg = el('p', { class: 'field-error', role: 'status' });
    const del = el('button', { type: 'button', class: 'danger wide', text: 'מחיקה' });
    del.addEventListener('click', () => guarded(del, async () => {
      if (!window.confirm('למחוק את ההוצאה? החובות יתעדכנו')) return false;
      try {
        await db.expenses.remove(exp.id);
      } catch {
        msg.textContent = 'המחיקה נכשלה, נסי שוב';
        return false;
      }
      showToast('ההוצאה נמחקה');
      await showList();
      return true;
    }));
    root.replaceChildren(
      backBtn(showList),
      el('h2', { class: 'section-title', text: exp.title }),
      el('div', { class: 'card' }, [
        el('p', {}, ['תאריך: ', shortDate(exp.date)]),
        el('p', {}, ['סכום: ', money(exp.minor, cur)]),
        el('p', { text: `שילמה: ${names[exp.payerId] ?? '?'}` }),
        el('p', { text: `בשביל: ${(exp.forIds ?? []).map((f) => names[f] ?? '?').join(', ')}` }),
        el('p', { class: 'muted', text: 'ההוצאה מתחלקת שווה, בלי טיפ.' }),
      ]),
      del,
      msg,
    );
  }

  // '#history/<id>' opens that meal or expense directly (from a bank line).
  const wanted = location.hash.split('/')[1];
  if (wanted) {
    (async () => {
      try {
        if (await db.meals.get(wanted)) await openMeal(wanted);
        else if (await db.expenses.get(wanted)) await openExpense(wanted);
        else await showList();
      } catch { await showList(); }
    })();
  } else showList();

  return () => {
    alive = false;
    leave();
  };
}

registerView('#history', (root, ctx) => mountHistory(root, ctx));
