// Add / edit a dish in a bottom sheet.
// openDishForm({meal, dish|null, friends, names, onSave(dish), onDelete?(id)})
// The form is built once. Typing only changes the icon image src and error texts, never the controls.
import { el } from './dom.js';
import { openSheet, closeSheet } from './sheet.js';
import { guarded } from './friends.js';
import { ICONS, iconFor, iconSrc } from '../lib/icons.js';
import { buildDish, minorToText } from '../lib/mealDraft.js';

export { iconSrc };

// Toggle chip in the friend's color: filled when on, outlined when off. Only touches style and aria.
export function paintChip(btn, color, on) {
  btn.setAttribute('aria-pressed', String(on));
  btn.style.cssText = on
    ? `background:${color};border-color:${color};color:#fff;`
    : `border-color:${color};`;
}

export function openDishForm({ meal, dish = null, friends, names, onSave, onDelete }) {
  const diners = meal.dinerIds.map((id) => friends.find((f) => f.id === id)).filter(Boolean);
  const eaters = new Set((dish?.eaterIds ?? []).filter((id) => meal.dinerIds.includes(id)));
  let iconKey = dish?.icon ?? iconFor('');
  let iconAuto = dish ? dish.icon === iconFor(dish.name) : true;

  const name = el('input', {
    type: 'text', id: 'd-name', placeholder: 'למשל: מרק פטריות', autocomplete: 'off', value: dish?.name ?? '',
  });
  const nameErr = el('p', { class: 'field-error', role: 'alert' });
  const price = el('input', {
    type: 'text', id: 'd-price', inputmode: 'decimal', placeholder: 'למשל: 8,50', autocomplete: 'off',
    value: dish ? minorToText(dish.unitMinor, meal.currency) : '',
  });
  const priceErr = el('p', { class: 'field-error', role: 'alert' });
  const qty = el('input', {
    type: 'text', id: 'd-qty', inputmode: 'numeric', placeholder: '1', autocomplete: 'off',
    value: dish && dish.qty !== 1 ? String(dish.qty) : '',
  });
  const qtyErr = el('p', { class: 'field-error', role: 'alert' });
  const eatersErr = el('p', { class: 'field-error', role: 'alert' });

  // ----- icon: preview + grid (the grid lives inside the form, so choosing never closes the sheet) -----
  const iconImg = el('img', { src: iconSrc(iconKey), alt: '', width: '40', height: '40' });
  const grid = el('div', { class: 'icon-grid' });
  grid.hidden = true;
  const iconBtn = el('button', {
    type: 'button', class: 'icon-btn', 'aria-label': 'בחירת איקון', 'aria-expanded': 'false',
  }, [iconImg]);
  iconBtn.addEventListener('click', () => {
    grid.hidden = !grid.hidden;
    iconBtn.setAttribute('aria-expanded', String(!grid.hidden));
  });
  for (const ic of ICONS) {
    const b = el('button', { type: 'button', class: 'icon-cell', 'aria-label': ic.key }, [
      el('img', { src: iconSrc(ic.key), alt: '', width: '36', height: '36', loading: 'lazy' }),
    ]);
    b.addEventListener('click', () => {
      iconKey = ic.key;
      iconAuto = false;
      iconImg.src = iconSrc(iconKey);
      grid.hidden = true;
      iconBtn.setAttribute('aria-expanded', 'false');
    });
    grid.append(b);
  }
  name.addEventListener('input', () => {
    if (!iconAuto) return;
    iconKey = iconFor(name.value);
    iconImg.src = iconSrc(iconKey);
  });

  // ----- eaters -----
  const eaterBtns = new Map();
  const eatersBox = el('div', { class: 'chips' });
  const paint = (btn, f) => paintChip(btn, f.color, eaters.has(f.id));
  for (const f of diners) {
    const b = el('button', { type: 'button', class: 'chip', text: names[f.id] });
    paint(b, f);
    b.addEventListener('click', () => {
      if (eaters.has(f.id)) eaters.delete(f.id); else eaters.add(f.id);
      paint(b, f);
      eatersErr.textContent = '';
    });
    eaterBtns.set(f.id, b);
    eatersBox.append(b);
  }
  const allBtn = el('button', { type: 'button', class: 'chip all', text: 'כולן' });
  allBtn.addEventListener('click', () => {
    for (const f of diners) { eaters.add(f.id); paint(eaterBtns.get(f.id), f); }
    eatersErr.textContent = '';
  });
  eatersBox.append(allBtn);

  // ----- actions -----
  const save = el('button', { type: 'button', class: 'primary', text: 'שמירה' });
  save.addEventListener('click', () => guarded(save, async () => {
    for (const e of [nameErr, priceErr, qtyErr, eatersErr]) e.textContent = '';
    const { dish: built, errors } = buildDish({
      id: dish?.id,
      name: name.value,
      priceText: price.value,
      qtyText: qty.value,
      eaterIds: meal.dinerIds.filter((id) => eaters.has(id)),
      icon: iconKey,
    }, meal);
    nameErr.textContent = errors.name ?? '';
    priceErr.textContent = errors.price ?? '';
    qtyErr.textContent = errors.qty ?? '';
    eatersErr.textContent = errors.eaters ?? '';
    if (Object.keys(errors).length) return false;
    closeSheet();
    await onSave(built);
    return true;
  }));
  const actions = el('div', { class: 'sheet-actions' }, [save]);
  if (dish && onDelete) {
    const del = el('button', { type: 'button', class: 'danger', text: 'מחיקה' });
    del.addEventListener('click', () => guarded(del, async () => {
      if (!window.confirm(`למחוק את ${dish.name}?`)) return false;
      closeSheet();
      await onDelete(dish.id);
      return true;
    }));
    actions.append(del);
  }

  openSheet(el('div', { class: 'form' }, [
    el('h2', { text: dish ? 'עריכת מנה' : 'הוספת מנה' }),
    el('label', { for: 'd-name', text: 'שם המנה' }),
    el('div', { class: 'name-row' }, [iconBtn, name]),
    grid,
    nameErr,
    el('label', { for: 'd-price', text: 'מחיר ליחידה' }), price, priceErr,
    el('label', { for: 'd-qty', text: 'כמות (ריק = 1)' }), qty, qtyErr,
    el('p', { class: 'form-label', text: 'מי אכלה?' }),
    eatersBox,
    eatersErr,
    actions,
  ]));
  if (!dish) requestAnimationFrame(() => name.focus());
}
