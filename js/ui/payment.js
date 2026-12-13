// Payment section of step 4: mode switch, per-mode controls, transfers, old-debt banners, waiter screen.
// Rule: buttons are never replaced by an input/change event. Typing updates text nodes and keyed rows
// in place; the whole section is rebuilt only after a completed action (mode switch, banner, closure).
import { el } from './dom.js';
import { showToast } from './dinerCard.js';
import { openSheet, closeSheet } from './sheet.js';
import { ltrMoney, toMinor } from '../lib/money.js';
import { minorToText } from '../lib/mealDraft.js';
import { waiterLines, waiterIds } from '../lib/settle.js';
import { guarded } from './friends.js';
import { applyClosuresToOwn } from '../lib/ledger.js';
import { displayDebts, missingText, closureText, waiterLang, missingEnglishNames, parseNameEn } from '../lib/resultModel.js';

const MODES = [
  ['own', 'כל אחת משלמת לבד'],
  ['one', 'אחת שילמה'],
  ['many', 'כמה שילמו'],
];
const METHODS = [['card', 'אשראי'], ['cash', 'מזומן']];

const money = (minor, cur) => el('bdi', { dir: 'ltr', text: ltrMoney(minor, cur) });

// api: {meal, getBill(), names, friends, persist(), closures(): {pending, accepted},
//       acceptClosure(c), cancelClosure(c), dismissClosure(c), onChange()}
export function mountPayment(root, api) {
  const { meal, names, friends } = api;
  const cur = meal.currency;
  const colorOf = (id) => friends.find((f) => f.id === id)?.color ?? '#8A6A55';
  const payment = () => meal.payment;

  function setMethod(id, method) {
    payment().methods = { ...payment().methods, [id]: method };
    const p = payment().payers.find((x) => x.friendId === id);
    if (p) p.method = method;
    api.persist();
  }

  // A card/cash chip pair. Toggling repaints in place and never rebuilds.
  function methodChips(id, getMethod, onPick = (m) => setMethod(id, m)) {
    const chips = METHODS.map(([key, label]) => {
      const b = el('button', { type: 'button', class: 'chip plain', text: label });
      b.addEventListener('click', () => { onPick(key); paint(); });
      return { key, b };
    });
    const paint = () => { for (const { key, b } of chips) b.setAttribute('aria-pressed', String(getMethod() === key)); };
    paint();
    return el('span', { class: 'chips inline' }, chips.map((c) => c.b));
  }

  // ---------- transfers (keyed rows, updated in place) ----------

  function createTransfers() {
    const box = el('div', { class: 'transfers' });
    const title = el('p', { class: 'field-label', text: 'מי מעבירה למי' });
    const empty = el('p', { class: 'muted', text: 'אין העברות' });
    const list = el('div', { class: 'transfer-list' });
    box.append(title, list, empty);
    const rows = new Map();

    function update() {
      const { transfers, missingMinor } = displayDebts(meal, api.getBill());
      const show = payment().mode !== 'own' && missingMinor === 0;
      box.hidden = !show;
      if (!show) return;
      // Drop "paid on the spot" marks that no longer match any transfer.
      const keys = new Set(transfers.map((t) => `${t.from}|${t.to}`));
      const before = meal.settledOnSpot.length;
      meal.settledOnSpot = meal.settledOnSpot.filter((s) => keys.has(`${s.from}|${s.to}`));
      if (meal.settledOnSpot.length !== before) api.persist();
      const live = new Set();
      transfers.forEach((t, i) => {
        const key = `${t.from}|${t.to}`;
        live.add(key);
        let r = rows.get(key);
        if (!r) {
          const label = el('span', { class: 'tr-label' });
          const amount = el('bdi', { dir: 'ltr', class: 'tr-amount' });
          const status = el('span', { class: 'tr-status' });
          const btn = el('button', { type: 'button', class: 'tr-toggle', text: 'שולם במקום' });
          const row = el('div', { class: 'transfer' }, [el('span', { class: 'tr-main' }, [label, amount, status]), btn]);
          r = { row, label, amount, status, btn, t };
          btn.addEventListener('click', () => {
            const cur2 = r.t;
            const at = meal.settledOnSpot.findIndex((s) => s.from === cur2.from && s.to === cur2.to);
            if (at >= 0) meal.settledOnSpot.splice(at, 1);
            else meal.settledOnSpot.push({ from: cur2.from, to: cur2.to });
            api.persist();
            paintRow(r);
          });
          rows.set(key, r);
          list.append(row);
        }
        r.t = t;
        r.row.style.order = String(i);
        r.row.hidden = false;
        r.label.textContent = `${names[t.from] ?? t.from} → ${names[t.to] ?? t.to}: `;
        r.amount.textContent = ltrMoney(t.minor, cur);
        paintRow(r);
      });
      for (const [key, r] of rows) if (!live.has(key)) r.row.hidden = true;
      empty.hidden = transfers.length > 0;
    }

    function paintRow(r) {
      const settled = meal.settledOnSpot.some((s) => s.from === r.t.from && s.to === r.t.to);
      r.row.classList.toggle('settled', settled);
      r.status.textContent = settled ? ' שולם' : '';
      r.btn.setAttribute('aria-pressed', String(settled));
    }

    return { box, update };
  }

  // ---------- banners and accepted closures ----------

  function banners(mode) {
    const wrap = el('div', { class: 'closures' });
    const { pending, accepted } = api.closures();
    if (mode === 'own') {
      for (const c of accepted) {
        wrap.append(el('div', { class: 'card closure accepted' }, [
          el('span', {}, [
            `נסגר: ${names[c.from] ?? c.from} → ${names[c.to] ?? c.to} `,
            money(c.mealMinor, cur),
          ]),
          el('button', { type: 'button', class: 'link', text: 'ביטול', onclick: () => api.cancelClosure(c) }),
        ]));
      }
    }
    for (const c of pending) {
      const text = closureText(c, mode, names, cur);
      if (!text) continue;
      if (mode === 'one') {
        if (payment().payers[0]?.friendId === c.from) continue;
        wrap.append(el('button', {
          type: 'button', class: 'card closure suggest', text,
          onclick: () => selectPayer(c.from),
        }));
      } else {
        wrap.append(el('div', { class: 'card closure' }, [
          el('p', { class: 'closure-text', text }),
          el('div', { class: 'btn-row' }, [
            el('button', { type: 'button', class: 'primary', text: 'כן, לסגור', onclick: () => api.acceptClosure(c) }),
            el('button', { type: 'button', text: 'לא', onclick: () => api.dismissClosure(c) }),
          ]),
        ]));
      }
    }
    return wrap;
  }

  // ---------- waiter screen ----------

  function showWaiter() {
    const lang = waiterLang(cur);
    if (lang === 'en') {
      const byId = Object.fromEntries(friends.map((f) => [f.id, f]));
      const missing = missingEnglishNames(waiterIds(meal), byId);
      if (missing.length && api.db) { askEnglishNames(missing, byId); return; }
    }
    openWaiter(lang);
  }

  // English names are asked once, before the first waiter screen abroad; "דילוג" uses the Hebrew name.
  function askEnglishNames(missing, byId) {
    const fields = missing.map((id) => {
      const input = el('input', {
        type: 'text', id: `en-${id}`, dir: 'ltr', placeholder: 'למשל: Dina', autocomplete: 'off', value: '',
      });
      const err = el('p', { class: 'field-error', role: 'alert' });
      return { id, input, err };
    });
    const save = el('button', { type: 'button', class: 'primary', text: 'שמירה' });
    const saveErr = el('p', { class: 'field-error', role: 'alert' });
    save.addEventListener('click', () => guarded(save, async () => {
      saveErr.textContent = '';
      let ok = true;
      const values = [];
      for (const f of fields) {
        f.err.textContent = '';
        const r = parseNameEn(f.input.value);
        if (!r.ok) { f.err.textContent = 'באותיות לועזיות בלבד'; ok = false; } else values.push([f.id, r.value]);
      }
      if (!ok) return false;
      try {
        for (const [id, value] of values) {
          if (!value) continue;
          const saved = await api.db.friends.put({ ...byId[id], nameEn: value });
          Object.assign(byId[id], saved);
        }
      } catch {
        saveErr.textContent = 'השמירה נכשלה, נסי שוב';
        return false;
      }
      if (!form.isConnected) return true; // dismissed while saving: do not pop the waiter screen
      openWaiter('en');
      return true;
    }));
    const skip = el('button', { type: 'button', text: 'דילוג', onclick: () => openWaiter('en') });
    const form = el('div', { class: 'form' }, [
      el('h2', { text: 'שמות באנגלית למלצר' }),
      ...fields.flatMap((f) => [
        el('label', { for: `en-${f.id}`, text: names[f.id] ?? f.id }), f.input, f.err,
      ]),
      saveErr,
      el('div', { class: 'sheet-actions' }, [save, skip]),
    ]);
    openSheet(form);
  }

  function openWaiter(lang) {
    const bill = api.getBill();
    const over = payment().mode === 'own' ? applyClosuresToOwn(meal, bill) : {};
    const shown = {};
    for (const id of waiterIds(meal)) {
      const f = friends.find((x) => x.id === id);
      shown[id] = lang === 'en' ? (String(f?.nameEn ?? '').trim() || names[id] || id) : (names[id] ?? id);
    }
    const dir = lang === 'en' ? 'ltr' : 'rtl';
    const lines = waiterLines(meal, bill, shown, over, lang);
    const body = lines.length
      ? lines.map((l) => el('p', { class: 'waiter-line', dir, lang, text: l }))
      : [el('p', { class: 'muted', text: 'עוד אין מה להציג' })];
    const sheet = openSheet(el('div', { class: 'waiter', dir, lang }, [
      ...body,
      el('button', { type: 'button', class: 'primary wide', text: 'סגירה', onclick: closeSheet }),
    ]));
    sheet.classList.add('waiter-sheet');
  }

  // ---------- modes ----------

  function selectPayer(id) {
    const method = payment().methods[id] ?? 'card';
    payment().payers = [{ friendId: id, minor: api.getBill().totalMinor, method }];
    meal.settledOnSpot = [];
    api.persist();
    render();
    api.onChange();
  }

  function ownSection() {
    const bill = api.getBill();
    const pay = applyClosuresToOwn(meal, bill);
    const rows = meal.dinerIds.filter((id) => !bill.per[id]?.coveredBy).map((id) => el('div', { class: 'pay-row' }, [
      el('span', { class: 'pay-name', style: `border-inline-start:6px solid ${colorOf(id)}`, text: names[id] ?? id }),
      el('bdi', { dir: 'ltr', class: 'pay-amount', text: ltrMoney(pay[id], cur) }),
      methodChips(id, () => payment().methods[id] ?? 'card'),
    ]));
    return el('div', {}, [
      ...rows,
      el('button', { type: 'button', class: 'wide', text: 'הצגה למלצר', onclick: showWaiter }),
    ]);
  }

  function oneSection(transfers) {
    const payer = payment().payers[0];
    const chips = meal.dinerIds.map((id) => {
      const b = el('button', { type: 'button', class: 'chip plain', text: names[id] ?? id });
      b.setAttribute('aria-pressed', String(payer?.friendId === id));
      b.addEventListener('click', () => selectPayer(id));
      return b;
    });
    const parts = [
      el('p', { class: 'field-label', text: 'מי שילמה?' }),
      el('div', { class: 'chips' }, chips),
    ];
    if (payer) {
      parts.push(
        el('p', { class: 'field-label', text: 'איך שילמה?' }),
        methodChips(payer.friendId, () => payment().payers[0]?.method ?? 'card', (m) => setMethod(payer.friendId, m)),
        el('button', { type: 'button', class: 'wide', text: 'הצגה למלצר', onclick: showWaiter }),
        transfers.box,
      );
    } else {
      parts.push(el('p', { class: 'muted', text: 'צריך לבחור מי שילמה כדי לסיים' }));
    }
    return el('div', {}, parts);
  }

  function manySection(transfers) {
    const missingEl = el('p', { class: 'missing', role: 'status' });
    const errs = new Set();
    const showMissing = () => {
      const { missingMinor } = displayDebts(meal, api.getBill());
      missingEl.textContent = errs.size ? 'סכום לא תקין' : missingText(missingMinor, cur);
      missingEl.classList.toggle('ok', !errs.size && missingMinor === 0);
      if (!errs.size && missingMinor === 0) missingEl.textContent = 'הסכומים מתאזנים';
    };
    const rows = meal.dinerIds.map((id) => {
      const existing = payment().payers.find((p) => p.friendId === id);
      const input = el('input', {
        type: 'text', id: `pay-${id}`, inputmode: 'decimal', placeholder: 'למשל: 40,00', autocomplete: 'off',
        'aria-label': `כמה שילמה ${names[id] ?? id}`,
        value: existing ? minorToText(existing.minor, cur) : '',
      });
      const readInto = () => {
        const text = input.value.trim();
        const v = text === '' ? 0 : toMinor(text, cur);
        if (v === null) { errs.add(id); return false; }
        errs.delete(id);
        const others = payment().payers.filter((p) => p.friendId !== id);
        payment().payers = v > 0
          ? [...others, { friendId: id, minor: v, method: payment().methods[id] ?? 'card' }]
          : others;
        return true;
      };
      input.addEventListener('input', () => {
        readInto();
        input.classList.toggle('bad', errs.has(id));
        showMissing();
        transfers.update();
        api.onChange(errs.size > 0);
      });
      input.addEventListener('change', () => { if (readInto()) api.persist(); });
      return el('div', { class: 'pay-row' }, [
        el('label', { for: `pay-${id}`, class: 'pay-name', style: `border-inline-start:6px solid ${colorOf(id)}`, text: names[id] ?? id }),
        input,
        methodChips(id, () => payment().methods[id] ?? 'card'),
      ]);
    });
    showMissing();
    return el('div', {}, [
      el('p', { class: 'muted', text: 'כמה שילמה כל אחת? אפשר להשאיר ריק' }),
      ...rows,
      missingEl,
      el('button', { type: 'button', class: 'wide', text: 'הצגה למלצר', onclick: showWaiter }),
      transfers.box,
    ]);
  }

  function setMode(mode) {
    if (payment().mode === mode) return;
    payment().mode = mode;
    payment().payers = [];
    meal.settledOnSpot = [];
    // Old-debt closures only make sense when everyone pays her own share at the table.
    if (mode !== 'own' && meal.oldDebtClosures?.length) {
      meal.oldDebtClosures = [];
      showToast('הסגירות של החובות הישנים בוטלו');
    }
    api.persist();
    api.afterModeChange();
  }

  const bannerSlot = el('div', { class: 'banner-slot' });

  function render() {
    const mode = payment().mode;
    const transfers = createTransfers();
    const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'שיטת תשלום' },
      MODES.map(([key, label]) => {
        const b = el('button', { type: 'button', class: 'chip plain', text: label });
        b.setAttribute('aria-pressed', String(mode === key));
        b.addEventListener('click', () => setMode(key));
        return b;
      }));
    const section = mode === 'own' ? ownSection() : mode === 'one' ? oneSection(transfers) : manySection(transfers);
    root.replaceChildren(
      el('h2', { class: 'section-title', text: 'תשלום' }),
      seg,
      bannerSlot,
      section,
    );
    renderBanners();
    transfers.update();
  }

  // Only the banner slot is rebuilt when the old-debt suggestions change (e.g. rates arrive).
  function renderBanners() {
    bannerSlot.replaceChildren(banners(payment().mode));
  }

  render();
  return { render, renderBanners };
}
