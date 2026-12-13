// New-meal wizard (#meal), steps 1-4. Step 4 (result and payment) lives in result.js.
// Rule: lists and buttons are never rebuilt while typing or on change. Inputs only update summary
// text nodes and button states; a list is re-rendered only after a completed action.
import { registerView } from './tabs.js';
import { openSheet, closeSheet } from './sheet.js';
import { el } from './dom.js';
import { openFriendSheet, guarded } from './friends.js';
import { openDishForm, paintChip, iconSrc } from './dishForm.js';
import { createTable } from './table.js';
import { mountResult } from './result.js';
import { restartPlan } from '../lib/resultModel.js';
import { openDinerCard } from './dinerCard.js';
import { getDraftMeal, getSettings } from '../db.js';
import { displayNames } from '../lib/people.js';
import { removeDiner, computeBill, setCover } from '../lib/split.js';
import { ltrMoney } from '../lib/money.js';
import {
  createDraft, minorToText, subtotalOf, badDishIds, canLeaveStep1, canLeaveStep2, canLeaveStep3, step3Errors,
  amountFromText, extrasFromTexts, parseTipPct, TIP_PRESETS, buildCurrencyList, filterCurrencies, matchedCountry,
  changeCurrency,
} from '../lib/mealDraft.js';

const STEP_TITLES = { 1: 'מי ואיפה', 2: 'מנות', 3: 'טיפ ותוספות', 4: 'תוצאה' };
const byNameFn = (names) => (a, b) => names[a.id].localeCompare(names[b.id], 'he');

let currencyListPromise = null;
function loadCurrencyList() {
  if (!currencyListPromise) {
    currencyListPromise = fetch('data/rates-snapshot.json')
      .then((r) => r.json())
      .then((j) => buildCurrencyList(Object.keys(j.rates ?? {})))
      .catch(() => buildCurrencyList([]));
  }
  return currencyListPromise;
}

export function mountMeal(root, { db, mealId } = {}) {
  let alive = true;
  let friends = [];
  let names = {};
  let meal = null;
  let saving = Promise.resolve();
  let disposeResult = null;

  const stepText = el('span', { class: 'step-text', role: 'status' });
  const restart = el('button', { type: 'button', class: 'link', text: 'ארוחה חדשה' });
  const saveMsg = el('p', { class: 'field-error', role: 'status' });
  const editBanner = el('p', { class: 'edit-banner', role: 'status', hidden: true });
  const body = el('div', { class: 'wizard-body' });
  root.replaceChildren(
    el('div', { class: 'wizard-top' }, [stepText, restart]),
    editBanner,
    saveMsg,
    body,
  );
  body.append(el('p', { class: 'muted', text: 'טוען…' }));

  // ---------- persistence ----------

  // Saves a snapshot of the draft; saves run one after another.
  // Never rejects: a failure shows a message and the next save retries normally.
  function persist() {
    saving = saving.catch(() => {}).then(async () => {
      try {
        const saved = await db.meals.put(structuredClone(meal));
        meal.id = saved.id;
        meal.updatedAt = saved.updatedAt;
        saveMsg.textContent = '';
      } catch {
        saveMsg.textContent = 'השמירה נכשלה, נסי שוב';
      }
    });
    return saving;
  }

  async function reloadFriends() {
    friends = await db.friends.all();
    names = displayNames(friends);
  }

  async function newDraft() {
    meal = createDraft(await getSettings(db));
    await persist();
  }

  // ---------- step router (later tasks add step 4 here) ----------

  const steps = { 1: stepOne, 2: stepTwo, 3: stepThree, 4: stepFour };

  function render() {
    if (!alive) return;
    let n = steps[meal.step] ? meal.step : 1;
    // A draft resumed at step 4 with invalid step-3 values goes back to step 3.
    if (n === 4 && !canLeaveStep3(meal)) { n = 3; meal.step = 3; }
    stepText.textContent = `שלב ${n} מתוך 4 · ${STEP_TITLES[n]}`;
    // A saved meal being edited carries its snapshot: say so, and make the top link a cancel.
    const d = meal.savedCopy ? new Date(meal.savedCopy.date) : null;
    editBanner.hidden = !d;
    editBanner.textContent = d ? `עורכת ארוחה שמורה מ-${d.getDate()}.${d.getMonth() + 1}` : '';
    restart.textContent = d ? 'ביטול עריכה' : 'ארוחה חדשה';
    disposeResult?.();
    disposeResult = null;
    body.replaceChildren(steps[n]());
  }

  async function goStep(n) {
    if (n === 4 && !canLeaveStep3(meal)) { render(); return; }
    meal.step = n;
    await persist();
    render();
  }

  const nav = (...buttons) => el('div', { class: 'wizard-nav' }, buttons);
  const backBtn = (to) => el('button', { type: 'button', text: 'הקודם', onclick: (e) => guarded(e.currentTarget, async () => { await goStep(to); return true; }) });

  // ---------- step 1: who and where ----------

  function stepOne() {
    const wrap = el('div');
    const shown = friends
      .filter((f) => !f.hidden || meal.dinerIds.includes(f.id))
      .sort(byNameFn(names));

    const restaurant = el('input', {
      type: 'text', id: 'm-rest', placeholder: 'למשל: Taverna Nikos', autocomplete: 'off', value: meal.restaurant,
    });
    restaurant.addEventListener('input', () => { meal.restaurant = restaurant.value; });
    restaurant.addEventListener('change', () => { meal.restaurant = restaurant.value.trim(); persist(); });

    // currency
    const hasDishes = meal.dishes.length > 0;
    const curCode = el('bdi', { dir: 'ltr', text: meal.currency });
    const curBtn = el('button', { type: 'button', class: 'cur-btn', 'aria-haspopup': 'dialog' }, [curCode]);
    const curHint = el('p', { class: 'muted', text: hasDishes ? 'החלפת מטבע משאירה את המחירים שהוקלדו, רק במטבע החדש.' : '' });
    curHint.hidden = !hasDishes;
    const curErr = el('p', { class: 'field-error', role: 'alert' });
    curBtn.addEventListener('click', async () => {
      const list = await loadCurrencyList();
      openCurrencyPicker(list, (code) => {
        curErr.textContent = '';
        const res = changeCurrency(meal, code);
        if (!res.ok) { curErr.textContent = res.error; return; }
        Object.assign(meal, res.meal);
        curCode.textContent = code;
        persist();
      });
    });

    // diners
    const painters = [];
    const countEl = el('p', { class: 'muted', role: 'status' });
    const next = el('button', { type: 'button', class: 'primary', text: 'הבא' });
    const refresh = () => {
      for (const p of painters) p();
      countEl.textContent = meal.dinerIds.length ? `נבחרו ${meal.dinerIds.length}` : 'אפשר לבחור מי אוכלת';
      next.disabled = !canLeaveStep1(meal);
    };

    async function toggleDiner(f) {
      if (meal.dinerIds.includes(f.id)) {
        const hasDishes = meal.dishes.some((d) => d.eaterIds.includes(f.id));
        if (hasDishes && !window.confirm(`להסיר את ${names[f.id]}? היא תוסר גם מהמנות שלה`)) return;
        meal = removeDiner(meal, f.id);
      } else {
        meal.dinerIds.push(f.id);
      }
      refresh();
      await persist();
    }

    const chips = el('div', { class: 'chips' });
    if (!shown.length) chips.append(el('p', { class: 'muted', text: 'עוד אין חברות. אפשר להוסיף חברה חדשה.' }));
    for (const f of shown) {
      const chip = el('button', { type: 'button', class: 'chip', text: names[f.id] });
      painters.push(() => paintChip(chip, f.color, meal.dinerIds.includes(f.id)));
      chip.addEventListener('click', () => toggleDiner(f));
      chips.append(chip);
    }

    const groupsBox = el('div', { class: 'chips' });
    return fill();

    function fill() {
      // groups: add every non-hidden member
      db.groups.all().then((groups) => {
        if (!alive) return;
        for (const g of groups.sort((a, b) => a.name.localeCompare(b.name, 'he'))) {
          const gb = el('button', { type: 'button', class: 'chip group', text: `קבוצה: ${g.name}` });
          gb.addEventListener('click', async () => {
            for (const id of g.friendIds) {
              const f = friends.find((x) => x.id === id);
              if (f && !f.hidden && !meal.dinerIds.includes(id)) meal.dinerIds.push(id);
            }
            refresh();
            await persist();
          });
          groupsBox.append(gb);
        }
        groupsBox.hidden = !groups.length;
      });

      const newFriend = el('button', { type: 'button', text: 'חברה חדשה' });
      newFriend.addEventListener('click', () => {
        openFriendSheet(db, null, async (friend) => {
          if (!friend) return;
          await reloadFriends();
          if (!meal.dinerIds.includes(friend.id)) meal.dinerIds.push(friend.id);
          await persist();
          render();
        });
      });

      next.addEventListener('click', () => guarded(next, async () => {
        const settings = await getSettings(db);
        await db.settings.put({ ...settings, lastCurrency: meal.currency });
        await goStep(2);
        return true;
      }));

      wrap.append(
        el('label', { for: 'm-rest', class: 'field-label', text: 'מסעדה (לא חובה)' }), restaurant,
        el('p', { class: 'field-label', text: 'מטבע' }), curBtn, curHint, curErr,
        el('p', { class: 'field-label', text: 'מי אוכלת?' }),
        chips, groupsBox, countEl,
        el('div', { class: 'btn-row' }, [newFriend]),
        nav(next),
      );
      refresh();
      return wrap;
    }
  }

  function openCurrencyPicker(list, onPick) {
    const search = el('input', {
      type: 'search', id: 'cur-search', placeholder: 'למשל: יוון, EUR או יורו', autocomplete: 'off',
    });
    const box = el('div', { class: 'cur-list' });
    const empty = el('p', { class: 'muted', text: 'לא נמצא מטבע', hidden: true });
    const rows = new Map();
    const countrySpans = new Map();
    for (const c of list) {
      const country = el('span', { class: 'cur-country', text: '' });
      const row = el('button', { type: 'button', class: 'cur-row' }, [
        el('bdi', { dir: 'ltr', class: 'cur-code', text: c.code }),
        el('span', { text: c.label }),
        country,
      ]);
      row.addEventListener('click', () => { closeSheet(); onPick(c.code); });
      rows.set(c.code, row);
      countrySpans.set(c.code, country);
      box.append(row);
    }
    // Filtering only toggles `hidden`, updates text and re-appends the existing row nodes in the
    // new order; rows are never rebuilt and the search field is outside the list (never moved).
    search.addEventListener('input', () => {
      const found = filterCurrencies(list, search.value);
      box.scrollTop = 0;
      const keep = new Set(found.map((c) => c.code));
      for (const c of found) box.append(rows.get(c.code));
      for (const c of list) if (!keep.has(c.code)) box.append(rows.get(c.code));
      for (const c of list) {
        const shown = keep.has(c.code);
        rows.get(c.code).hidden = !shown;
        countrySpans.get(c.code).textContent = shown ? (matchedCountry(c, search.value) ?? '') : '';
      }
      empty.hidden = found.length > 0;
    });
    openSheet(el('div', { class: 'form' }, [
      el('h2', { text: 'בחירת מטבע' }),
      el('label', { for: 'cur-search', text: 'חיפוש' }), search,
      box, empty,
    ]));
  }

  // ---------- step 2: dishes ----------

  function stepTwo() {
    const wrap = el('div');
    const subtotalEl = el('bdi', { dir: 'ltr', class: 'big' });
    const tableSlot = el('div', { id: 'table-slot' });
    const slot = el('div', { class: 'dish-list' });
    const addBtn = el('button', { type: 'button', class: 'primary wide', text: 'הוספת מנה', onclick: () => openDish(null) });
    const table = createTable(tableSlot, {
      onDinerTap: openCard,
      onDishTap: (id) => { const d = meal.dishes.find((x) => x.id === id); if (d) openDish(d); },
    });
    table.setDiners(friends);
    const next = el('button', { type: 'button', class: 'primary', text: 'הבא' });

    function renderDishes() {
      const bad = badDishIds(meal);
      slot.replaceChildren();
      if (!meal.dishes.length) slot.append(el('p', { class: 'muted', text: 'עוד אין מנות. אפשר להוסיף את המנה הראשונה.' }));
      for (const d of meal.dishes) {
        const eaters = d.eaterIds.map((id) => friends.find((f) => f.id === id)).filter(Boolean);
        const isBad = bad.has(d.id);
        const reason = !d.eaterIds.length ? 'צריך לבחור מי אכלה' : (d.unitMinor <= 0 ? 'מחיר לא תקין' : '');
        const row = el('button', { type: 'button', class: `dish-row${isBad ? ' bad' : ''}` }, [
          el('img', { src: iconSrc(d.icon), alt: '', width: '36', height: '36' }),
          el('span', { class: 'dish-text' }, [
            el('span', { class: 'dish-name', text: d.name }),
            el('bdi', { dir: 'ltr', class: 'dish-sub', text: `${d.qty ?? 1}×${ltrMoney(d.unitMinor, meal.currency)}` }),
            isBad ? el('span', { class: 'field-error', text: reason }) : null,
          ]),
          el('span', { class: 'dish-end' }, [
            el('bdi', { dir: 'ltr', class: 'dish-total', text: ltrMoney(d.unitMinor * (d.qty ?? 1), meal.currency) }),
            el('span', { class: 'dots', 'aria-hidden': 'true' },
              eaters.map((f) => el('span', { class: 'dot', style: `background:${f.color}` }))),
          ]),
        ]);
        row.addEventListener('click', () => openDish(d));
        slot.append(row);
      }
    }

    function refresh() {
      subtotalEl.textContent = ltrMoney(subtotalOf(meal.dishes), meal.currency);
      renderDishes();
      table.update(meal);
      next.disabled = !canLeaveStep2(meal);
    }

    function openCard(friendId) {
      table.highlight(friendId);
      openDinerCard({
        meal, bill: computeBill(meal, 0), friendId, names,
        color: friends.find((f) => f.id === friendId)?.color,
        onEditDish: (id) => { const d = meal.dishes.find((x) => x.id === id); if (d) openDish(d); },
        onCover: (guest, payers) => {
          Object.assign(meal, setCover(meal, guest, payers));
          persist();
          refresh();
        },
        onClose: () => table.highlight(null),
      });
    }

    function openDish(dish) {
      openDishForm({
        meal, dish, friends, names,
        onSave: async (d) => {
          const i = meal.dishes.findIndex((x) => x.id === d.id);
          if (i < 0) meal.dishes.push(d); else meal.dishes[i] = d;
          if (i < 0) table.addDish(d, { animate: true, fromEl: addBtn });
          refresh();
          await persist();
        },
        onDelete: async (id) => {
          meal.dishes = meal.dishes.filter((x) => x.id !== id);
          refresh();
          await persist();
        },
      });
    }

    next.addEventListener('click', () => guarded(next, async () => { await goStep(3); return true; }));
    wrap.append(
      el('div', { class: 'card subtotal' }, [el('span', { text: 'סכום ביניים' }), subtotalEl]),
      addBtn,
      tableSlot,
      slot,
      nav(backBtn(1), next),
    );
    refresh();
    return wrap;
  }

  // ---------- step 3: tip and extras ----------

  function stepThree() {
    const wrap = el('div');
    const cur = meal.currency;
    const subtotal = subtotalOf(meal.dishes);
    const errs = { tip: false, service: false, extras: false };
    let otherMode = !TIP_PRESETS.includes(meal.tipPct);

    const next = el('button', { type: 'button', class: 'primary', text: 'הבא' });

    // summary nodes (only their text changes)
    const sub = el('bdi', { dir: 'ltr' });
    const extrasVal = el('bdi', { dir: 'ltr' });
    const tipLabel = el('span');
    const tipVal = el('bdi', { dir: 'ltr' });
    const totalVal = el('bdi', { dir: 'ltr', class: 'big' });
    const extrasRow = el('div', { class: 'sum-row' }, [el('span', { text: 'מס, כיסוי והנחה' }), extrasVal]);
    const summary = el('div', { class: 'card summary', 'aria-live': 'polite' }, [
      el('div', { class: 'sum-row' }, [el('span', { text: 'סכום ביניים' }), sub]),
      extrasRow,
      el('div', { class: 'sum-row' }, [tipLabel, tipVal]),
      el('div', { class: 'sum-row total' }, [el('span', { text: 'סה״כ' }), totalVal]),
    ]);

    const blocked = () => (meal.serviceIncluded ? errs.service : errs.tip) || errs.extras;
    function update() {
      const b = computeBill(meal, 0);
      sub.textContent = ltrMoney(b.subtotalMinor, cur);
      extrasVal.textContent = ltrMoney(b.extrasMinor, cur);
      extrasRow.hidden = b.extrasMinor === 0;
      tipLabel.textContent = meal.serviceIncluded ? 'שירות' : `טיפ (${meal.tipPct}%)`;
      tipVal.textContent = ltrMoney(b.tipMinor, cur);
      totalVal.textContent = ltrMoney(b.totalMinor, cur);
      next.disabled = blocked();
    }

    // tip chips
    const tipErr = el('p', { class: 'field-error', role: 'alert' });
    const otherInput = el('input', {
      type: 'text', id: 'm-tip-other', inputmode: 'decimal', placeholder: 'למשל: 12,5', autocomplete: 'off',
      value: otherMode ? String(meal.tipPct).replace('.', ',') : '',
    });
    const otherWrap = el('div', { class: 'other-tip' }, [
      el('label', { for: 'm-tip-other', text: 'אחוז טיפ' }), otherInput,
    ]);
    otherWrap.hidden = !otherMode;
    const tipChips = [];
    const paintTip = () => {
      for (const { btn, pct } of tipChips) {
        btn.setAttribute('aria-pressed', String(pct === null ? otherMode : (!otherMode && meal.tipPct === pct)));
      }
    };
    const tipBox = el('div', { class: 'chips' });
    for (const pct of [...TIP_PRESETS, null]) {
      const btn = el('button', { type: 'button', class: 'chip plain', text: pct === null ? 'אחר' : `${pct}%` });
      tipChips.push({ btn, pct });
      btn.addEventListener('click', () => {
        errs.tip = false;
        tipErr.textContent = '';
        if (pct === null) {
          otherMode = true;
          otherWrap.hidden = false;
          otherInput.focus();
        } else {
          otherMode = false;
          otherWrap.hidden = true;
          meal.tipPct = pct;
          persist();
        }
        paintTip();
        update();
      });
      tipBox.append(btn);
    }
    paintTip();
    otherInput.addEventListener('input', () => {
      const v = parseTipPct(otherInput.value);
      errs.tip = v === null;
      tipErr.textContent = v === null ? 'אחוז לא תקין' : '';
      if (v !== null) meal.tipPct = v;
      update();
    });
    otherInput.addEventListener('change', () => { if (!errs.tip) persist(); });
    const tipBlock = el('div', {}, [el('p', { class: 'field-label', text: 'טיפ' }), tipBox, otherWrap, tipErr]);

    // service already included
    const serviceErr = el('p', { class: 'field-error', role: 'alert' });
    const serviceInput = el('input', {
      type: 'text', id: 'm-service', inputmode: 'decimal', placeholder: 'למשל: 12,00', autocomplete: 'off',
      value: meal.serviceMinor ? minorToText(meal.serviceMinor, cur) : '',
    });
    const serviceBlock = el('div', {}, [
      el('label', { for: 'm-service', class: 'field-label', text: 'דמי שירות מהחשבון' }), serviceInput, serviceErr,
    ]);
    serviceInput.addEventListener('input', () => {
      const v = amountFromText(serviceInput.value, cur);
      errs.service = v === null;
      serviceErr.textContent = v === null ? 'סכום לא תקין' : '';
      if (v !== null) meal.serviceMinor = v;
      update();
    });
    serviceInput.addEventListener('change', () => { if (!errs.service) persist(); });

    const switchInput = el('input', { type: 'checkbox', id: 'm-svc-incl', role: 'switch' });
    switchInput.checked = meal.serviceIncluded;
    const showTipOrService = () => {
      tipBlock.hidden = meal.serviceIncluded;
      serviceBlock.hidden = !meal.serviceIncluded;
    };
    showTipOrService();
    switchInput.addEventListener('change', () => {
      meal.serviceIncluded = switchInput.checked;
      showTipOrService();
      persist();
      update();
    });
    const switchRow = el('label', { class: 'switch', for: 'm-svc-incl' }, [switchInput, el('span', { text: 'השירות כבר כלול' })]);

    // extras
    const find = (kind) => meal.extras.find((e) => e.kind === kind);
    const extraField = (kind, label) => {
      const input = el('input', {
        type: 'text', id: `m-${kind}`, inputmode: 'decimal', placeholder: 'למשל: 5,00', autocomplete: 'off',
        value: find(kind) ? minorToText(find(kind).minor, cur) : '',
      });
      const err = el('p', { class: 'field-error', role: 'alert' });
      return { kind, input, err, node: [el('label', { for: `m-${kind}`, class: 'field-label', text: label }), input, err] };
    };
    const fields = [extraField('tax', 'מס'), extraField('cover', 'דמי כיסוי'), extraField('discount', 'הנחה')];
    const readExtras = () => {
      const r = extrasFromTexts(
        { tax: fields[0].input.value, cover: fields[1].input.value, discount: fields[2].input.value },
        cur, subtotal,
      );
      meal.extras = r.extras;
      errs.extras = !r.ok;
      for (const f of fields) f.err.textContent = r.errors[f.kind] ?? '';
      update();
    };
    for (const f of fields) {
      f.input.addEventListener('input', readExtras);
      f.input.addEventListener('change', () => persist());
    }
    const extrasBox = el('div', { class: 'extras-box' }, fields.flatMap((f) => f.node));
    extrasBox.hidden = !meal.extras.length;
    // Revalidate stored values once (e.g. a discount saved before the dishes were reduced).
    const initial = step3Errors(meal);
    errs.tip = !!initial.tip;
    errs.service = !!initial.service;
    errs.extras = !!(initial.discount || initial.extras);
    if (initial.tip) tipErr.textContent = initial.tip;
    if (initial.service) serviceErr.textContent = initial.service;
    if (initial.discount || initial.extras) {
      fields[2].err.textContent = initial.discount ?? '';
      extrasBox.hidden = false;
    }
    const extrasToggle = el('button', {
      type: 'button', class: 'wide', 'aria-expanded': String(!extrasBox.hidden), text: 'הוספת מס / דמי כיסוי / הנחה',
    });
    extrasToggle.addEventListener('click', () => {
      extrasBox.hidden = !extrasBox.hidden;
      extrasToggle.setAttribute('aria-expanded', String(!extrasBox.hidden));
    });

    next.addEventListener('click', () => guarded(next, async () => { await goStep(4); return true; }));
    wrap.append(switchRow, tipBlock, serviceBlock, extrasToggle, extrasBox, summary, nav(backBtn(2), next));
    update();
    return wrap;
  }

  // ---------- step 4: result and payment ----------

  function stepFour() {
    const box = el('div');
    disposeResult = mountResult(box, {
      db, meal, persist, goStep,
      newMeal: async () => { await newDraft(); render(); },
    });
    return box;
  }

  // ---------- restart ----------

  restart.addEventListener('click', () => guarded(restart, async () => {
    if (!meal) return false;
    const plan = restartPlan(meal);
    if (plan === 'cancel-edit') {
      // Cancelling an edit puts the saved meal back from its snapshot; nothing is deleted.
      if (!window.confirm('לבטל את השינויים?')) return false;
      await saving;
      try {
        await db.meals.put({ ...structuredClone(meal.savedCopy), id: meal.id, status: 'saved' });
      } catch {
        saveMsg.textContent = 'השמירה נכשלה, נסי שוב';
        return false;
      }
      await newDraft();
      render();
      return false;
    }
    // A finished (saved) meal is never deleted: just start a fresh draft.
    if (plan === 'discard') {
      if (!window.confirm('להתחיל ארוחה חדשה? הטיוטה הנוכחית תימחק')) return false;
    } else {
      await saving;
      await newDraft();
      render();
      return false;
    }
    await saving;
    try {
      if (meal.id) await db.meals.remove(meal.id);
    } catch {
      saveMsg.textContent = 'השמירה נכשלה, נסי שוב';
      return false;
    }
    await newDraft();
    render();
    return false;
  }));

  // ---------- init ----------

  (async () => {
    try {
    await reloadFriends();
    let draft = null;
    if (mealId) {
      const m = await db.meals.get(mealId);
      if (m?.status === 'draft') draft = m;
    }
    draft ??= await getDraftMeal(db);
    if (draft) meal = draft; else await newDraft();
    render();
    } catch {
      body.replaceChildren(el('p', { class: 'field-error', text: 'שגיאה בטעינה' }));
    }
  })();

  return () => { alive = false; disposeResult?.(); };
}

registerView('#meal', (root, ctx) => mountMeal(root, ctx));
