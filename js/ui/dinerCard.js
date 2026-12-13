// Diner card: a bottom sheet with one row per dish and a summary. Text only via textContent.
// openDinerCard({meal, bill, friendId, names, color?, onEditDish(dishId), onSend(friendId), onClose?()})
import { el } from './dom.js';
import { openSheet, closeSheet } from './sheet.js';
import { iconSrc } from './dishForm.js';
import { ltrMoney } from '../lib/money.js';
import { cardRows } from '../lib/tableModel.js';

export function showToast(text) {
  const t = el('div', { class: 'toast', role: 'status', text });
  document.body.append(t);
  setTimeout(() => t.remove(), 2600);
}

export function openDinerCard({ meal, bill, friendId, names, color, onEditDish, onSend, onClose }) {
  const cur = meal.currency;
  const money = (minor) => el('bdi', { dir: 'ltr', text: ltrMoney(minor, cur) });
  const { rows, totals } = cardRows(meal, bill, friendId, names);

  const list = el('div', { class: 'card-rows' });
  if (!rows.length) list.append(el('p', { class: 'muted', text: 'עוד אין מנות לסועדת הזאת' }));
  for (const r of rows) {
    const row = el('button', { type: 'button', class: 'card-row' }, [
      el('img', { src: iconSrc(r.icon), alt: '', width: '36', height: '36' }),
      el('span', { class: 'dish-text' }, [
        el('span', { class: 'dish-name' }, [
          r.name,
          r.fullMinor != null ? el('span', { class: 'dish-sub' }, [' (מחיר מלא ', money(r.fullMinor), ')']) : null,
        ]),
        el('span', { class: 'dish-sub', text: r.sharedText }),
      ]),
      el('span', { class: 'dish-total' }, [money(r.shareMinor)]),
    ]);
    row.addEventListener('click', () => {
      closeSheet();
      if (onEditDish) onEditDish(r.dishId);
    });
    list.append(row);
  }

  const sumRow = (label, minor, cls = '') => el('div', { class: `sum-row ${cls}`.trim() }, [el('span', { text: label }), money(minor)]);
  const summary = el('div', { class: 'card summary' }, [
    sumRow('אוכל', totals.foodMinor),
    totals.extrasMinor !== 0 ? sumRow('תוספות', totals.extrasMinor) : null,
    sumRow('טיפ', totals.tipMinor),
    el('div', { class: 'sum-row total' }, [el('strong', { text: 'לתשלום' }), el('strong', {}, [money(totals.totalMinor)])]),
  ]);

  let send = null;
  if (onSend) {
    send = el('button', { type: 'button', class: 'primary wide', text: 'שלחי לה' });
    send.addEventListener('click', () => onSend(friendId));
  }

  const title = el('h2', { class: 'card-title', text: names[friendId] ?? '' });
  if (color) title.style.color = color;

  const sheet = openSheet(el('div', { class: 'form diner-card' }, [title, list, summary, send]));

  // Any way of closing (backdrop, Escape, another sheet) removes the sheet element; report it once.
  if (onClose) {
    const mo = new MutationObserver(() => {
      if (!sheet.isConnected) { mo.disconnect(); onClose(); }
    });
    mo.observe(document.body, { childList: true });
  }
  return sheet;
}
