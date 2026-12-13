// Diner card: a bottom sheet with one row per dish and a summary. Text only via textContent.
// openDinerCard({meal, bill, friendId, names, color?, onEditDish(dishId), onSend(friendId), onCover?(guestId, payerIds), onClose?()})
import { el } from './dom.js';
import { activeCovers } from '../lib/split.js';

// "A ו-B" / "A, B ו-C"
export function joinNames(list) {
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} ו${list.at(-1)}`;
}

// Diners who may pay for guestId: every other diner who is not herself covered.
export function coverCandidates(meal, guestId) {
  const covered = new Set(Object.keys(activeCovers(meal)));
  return (meal.dinerIds ?? []).filter((id) => id !== guestId && !covered.has(id));
}

// Sheet with checkboxes: who pays for her. onSave(payerIds) gets [] to cancel the cover.
export function openCoverPicker({ meal, guestId, names, onSave }) {
  const current = new Set(activeCovers(meal)[guestId] ?? []);
  const boxes = el('div', { class: 'checklist' });
  const picked = new Set(current);
  for (const id of coverCandidates(meal, guestId)) {
    const cb = el('input', { type: 'checkbox', checked: picked.has(id) });
    cb.addEventListener('change', () => { if (cb.checked) picked.add(id); else picked.delete(id); });
    boxes.append(el('label', { class: 'check-row' }, [cb, el('span', { text: names[id] ?? '' })]));
  }
  const err = el('p', { class: 'field-error', role: 'alert' });
  const save = el('button', { type: 'button', class: 'primary', text: 'שמירה' });
  save.addEventListener('click', () => {
    if (!picked.size) { err.textContent = 'צריך לסמן לפחות מישהי אחת'; return; }
    closeSheet();
    onSave([...picked]);
  });
  openSheet(el('div', { class: 'form' }, [
    el('h2', { text: `מי משלמת עבור ${names[guestId] ?? ''}?` }),
    el('p', { class: 'muted', text: 'הסכום שלה יתחלק שווה בשווה בין מי שמסומנות.' }),
    boxes, err,
    el('div', { class: 'sheet-actions' }, [save]),
  ]));
}
import { openSheet, closeSheet } from './sheet.js';
import { iconSrc } from './dishForm.js';
import { ltrMoney } from '../lib/money.js';
import { cardRows } from '../lib/tableModel.js';

export function showToast(text) {
  const t = el('div', { class: 'toast', role: 'status', text });
  document.body.append(t);
  setTimeout(() => t.remove(), 2600);
}

export function openDinerCard({ meal, bill, friendId, names, color, onEditDish, onSend, onCover, onClose }) {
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
    ...totals.covers.map((c) => sumRow(`עבור ${c.name}`, c.minor, 'cover')),
    totals.coveredBy ? sumRow('הסכום שלה', totals.ownMinor) : null,
    totals.coveredBy
      ? el('p', { class: 'cover-note', text: `משלמים עבורה: ${joinNames(totals.coveredBy.map((id) => names[id] ?? ''))}` })
      : null,
    el('div', { class: 'sum-row total' }, [el('strong', { text: 'לתשלום' }), el('strong', {}, [money(totals.totalMinor)])]),
  ]);

  let cover = null;
  if (onCover && (meal.dinerIds ?? []).length > 1) {
    if (totals.coveredBy) {
      cover = el('button', { type: 'button', class: 'wide', text: 'ביטול: היא משלמת בעצמה' });
      cover.addEventListener('click', () => { closeSheet(); onCover(friendId, []); });
    } else if (!totals.covers.length && coverCandidates(meal, friendId).length) {
      cover = el('button', { type: 'button', class: 'wide', text: 'לא משלמת, משלמים עבורה' });
      cover.addEventListener('click', () => openCoverPicker({
        meal, guestId: friendId, names, onSave: (ids) => onCover(friendId, ids),
      }));
    }
  }

  let send = null;
  if (onSend) {
    send = el('button', { type: 'button', class: 'primary wide', text: 'שלחי לה' });
    send.addEventListener('click', () => onSend(friendId));
  }

  const title = el('h2', { class: 'card-title', text: names[friendId] ?? '' });
  if (color) title.style.color = color;

  const sheet = openSheet(el('div', { class: 'form diner-card' }, [title, list, summary, cover, send]));

  // Any way of closing (backdrop, Escape, another sheet) removes the sheet element; report it once.
  if (onClose) {
    const mo = new MutationObserver(() => {
      if (!sheet.isConnected) { mo.disconnect(); onClose(); }
    });
    mo.observe(document.body, { childList: true });
  }
  return sheet;
}
