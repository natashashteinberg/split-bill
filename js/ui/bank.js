// Bank (#bank): who owes whom. Balances are derived from meals, expenses and entries on every load; never stored.
// Rule: buttons and lists are re-rendered only after a completed action (a tap, a save), never on input or change.
import { registerView } from './tabs.js';
import { openSheet, closeSheet } from './sheet.js';
import { el, rateCredit } from './dom.js';
import { guarded } from './friends.js';
import { showToast } from './dinerCard.js';
import { paintChip } from './dishForm.js';
import { loadRates } from './ratesLoad.js';
import { getSettings } from '../db.js';
import { displayNames } from '../lib/people.js';
import { ltrMoney, toMinor } from '../lib/money.js';
import { convert } from '../lib/rates.js';
import { minorToText } from '../lib/mealDraft.js';
import { ilsLine } from '../lib/resultModel.js';
import { deriveEntries, balances, repayEntry, convertEntries } from '../lib/ledger.js';
import { repayMessage, closedMessage, waLinks } from '../lib/whatsapp.js';
import {
  myView, pairHistory, expenseErrors, repayPlan, repayConverted, repayTolerance, shortDate, bankMeals, suggestedRate,
} from '../lib/bankModel.js';
import { openWhatsApp } from './waOpen.js';

let viewMode = 'mine'; // survives tab switches

const METHODS = [['cash', 'מזומן'], ['transfer', 'העברה'], ['bit', 'ביט']];

// Parses a rate typed by the user ("0,27"). Returns a positive finite number or null.
function parseRate(text) {
  const s = String(text ?? '').trim().replace(',', '.');
  if (!/^\d*\.?\d+$/.test(s) && !/^\d+\.$/.test(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) && v > 0 ? v : null;
}

const rateText = (r) => String(Number(r.toPrecision(5)));

// Small CSS-only celebration; skipped entirely for people who asked for reduced motion.
export function confetti() {
  if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#C8643B', '#E9A23B', '#5E8C6A', '#9C6B8E', '#4F7CAC', '#B5656B'];
  const box = el('div', { class: 'confetti', 'aria-hidden': 'true' });
  for (let i = 0; i < 24; i++) {
    const s = el('span');
    s.style.left = `${Math.round((i + 0.5) * (100 / 24))}%`;
    s.style.background = colors[i % colors.length];
    s.style.setProperty('--dx', `${((i * 37) % 120) - 60}px`);
    s.style.setProperty('--rot', `${(i * 53) % 360}deg`);
    s.style.animationDelay = `${(i % 6) * 40}ms`;
    box.append(s);
  }
  document.body.append(box);
  setTimeout(() => box.remove(), 1300);
}

export function mountBank(root, { db }) {
  let alive = true;
  let friends = [];
  let names = {};
  let settings = null;
  let data = { meals: [], expenses: [], entries: [] };
  let derived = [];
  let bals = [];
  let rates = null; // {rates, fetchedAt, source}
  let creditShown = false;

  const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'תצוגה' });
  const listSlot = el('div');
  const addExpense = el('button', { type: 'button', class: 'primary', text: 'הוצאה חדשה' });
  const header = document.getElementById('header-actions');
  if (header) header.replaceChildren(addExpense);

  const MODES = [['mine', 'שלי'], ['all', 'כל החובות']];
  const modeButtons = MODES.map(([key, label]) => {
    const b = el('button', { type: 'button', class: 'chip plain', text: label, 'aria-pressed': String(viewMode === key) });
    b.addEventListener('click', () => {
      viewMode = key;
      MODES.forEach(([k], i) => modeButtons[i].setAttribute('aria-pressed', String(k === viewMode)));
      renderList();
    });
    return b;
  });
  seg.append(...modeButtons);
  if (header) root.replaceChildren(seg, listSlot);
  else root.replaceChildren(el('div', { class: 'btn-row' }, [addExpense]), seg, listSlot);

  // ---------- data ----------

  async function load() {
    const [f, s, meals, expenses, entries] = await Promise.all([
      db.friends.all(), getSettings(db), db.meals.all(), db.expenses.all(), db.entries.all(),
    ]);
    friends = f;
    names = displayNames(f);
    settings = s;
    const counted = bankMeals(meals); // saved meals, plus the snapshot of a meal being edited
    data = { meals: counted, expenses, entries };
    derived = deriveEntries({ meals: counted, expenses, entries, roundUnits: s.roundUnits });
    bals = balances(derived);
  }

  async function refresh() {
    await load();
    if (alive) renderList();
  }

  const nameOf = (id) => names[id] ?? '?';
  const code = (c) => el('bdi', { dir: 'ltr', text: c });
  const money = (minor, cur) => el('bdi', { dir: 'ltr', text: ltrMoney(minor, cur) });

  // ---------- list ----------

  // The shekel line is filled in place (also when the rates arrive later), so no button is rebuilt.
  let ilsSlots = [];
  function fillIls(slot) {
    const line = rates && slot.currency !== 'ILS' ? ilsLine(slot.minor, slot.currency, rates) : null;
    slot.node.textContent = line ?? '';
    slot.node.hidden = !line;
  }
  function amountNode(minor, currency) {
    const node = el('small', { class: 'bank-ils', dir: 'ltr', hidden: true });
    const slot = { node, minor, currency };
    ilsSlots.push(slot);
    fillIls(slot);
    return el('span', { class: 'bank-amt' }, [money(minor, currency), node]);
  }

  function bankRow(balance, label, cls) {
    const btn = el('button', { type: 'button', class: `friend-row bank-row ${cls}` }, [
      el('span', { class: 'friend-text' }, [el('span', { class: 'friend-name', text: label })]),
      amountNode(balance.minor, balance.currency),
    ]);
    btn.addEventListener('click', () => openPair(balance));
    return btn;
  }

  function empty() {
    return el('div', { class: 'card done-card' }, [el('h2', { text: 'אין חובות פתוחים 🎉' })]);
  }

  function renderList() {
    listSlot.replaceChildren();
    ilsSlots = [];
    if (viewMode === 'all') {
      if (!bals.length) { listSlot.append(empty()); return; }
      for (const b of bals) listSlot.append(bankRow(b, `${nameOf(b.debtor)} → ${nameOf(b.creditor)}`, 'neutral'));
      return;
    }
    const meId = settings?.meId ?? null;
    if (!meId) {
      listSlot.append(el('div', { class: 'card' }, [
        el('p', { text: 'כדי לראות את החובות שלך, צריך לבחור מי את.' }),
        el('button', { type: 'button', class: 'primary wide', text: 'מי את?', onclick: openWho }),
      ]));
      return;
    }
    const { iOwe, owedToMe } = myView(bals, meId);
    if (!iOwe.length && !owedToMe.length) listSlot.append(empty());
    if (iOwe.length) {
      listSlot.append(el('h2', { class: 'section-title owe', text: 'את חייבת' }));
      for (const r of iOwe) listSlot.append(bankRow(r.balance, `ל${nameOf(r.other)}`, 'owe'));
    }
    if (owedToMe.length) {
      listSlot.append(el('h2', { class: 'section-title owed', text: 'חייבות לך' }));
      for (const r of owedToMe) listSlot.append(bankRow(r.balance, nameOf(r.other), 'owed'));
    }
    listSlot.append(el('button', {
      type: 'button', class: 'link', text: `אני: ${nameOf(meId)} · שינוי`, onclick: openWho,
    }));
  }

  // ---------- who am I ----------

  function openWho() {
    const chips = el('div', { class: 'chips' });
    for (const f of friends.filter((x) => !x.hidden)) {
      const chip = el('button', { type: 'button', class: 'chip', text: nameOf(f.id) });
      paintChip(chip, f.color, settings?.meId === f.id);
      chip.addEventListener('click', () => guarded(chip, async () => {
        const live = await getSettings(db);
        await db.settings.put({ ...live, meId: f.id });
        closeSheet();
        await refresh();
        return true;
      }));
      chips.append(chip);
    }
    openSheet(el('div', { class: 'form' }, [
      el('h2', { text: 'מי את?' }),
      friends.length ? chips : el('p', { class: 'muted', text: 'עוד אין חברות. אפשר להוסיף בלשונית "חברות".' }),
    ]));
  }

  // ---------- pair detail ----------

  function openPair(balance) {
    const lines = pairHistory(balance, derived, { meals: data.meals, expenses: data.expenses });
    const cur = balance.currency;
    const list = el('div', { class: 'pair-lines' });
    for (const l of lines) {
      const target = l.kind === 'meal' || l.kind === 'close' || l.kind === 'expense' ? l.sourceId : null;
      const line = el(target ? 'button' : 'div', target ? { type: 'button', class: 'pair-line' } : { class: 'pair-line' }, [
        el('span', { class: 'pair-date', text: shortDate(l.date) }),
        el('span', { class: 'pair-what' }, [
          el('span', { class: 'pair-kind', text: l.kindLabel }),
          l.title ? el('span', { class: 'pair-title', text: l.title }) : null,
        ]),
        el('span', { class: 'pair-nums' }, [
          el('bdi', { dir: 'ltr', class: l.signedMinor < 0 ? 'neg' : '', text: `${l.signedMinor < 0 ? '−' : '+'}${ltrMoney(Math.abs(l.signedMinor), cur)}` }),
          el('small', { class: 'pair-run' }, ['סה״כ ', money(l.runningMinor, cur)]),
        ]),
      ]);
      // A meal or expense line opens that item in the history.
      if (target) line.addEventListener('click', () => { location.hash = `#history/${target}`; });
      list.append(line);
    }
    const actions = el('div', { class: 'sheet-actions' }, [
      el('button', { type: 'button', class: 'primary', text: 'החזירה', onclick: () => openRepay(balance) }),
    ]);
    if (cur !== 'ILS') {
      actions.append(el('button', { type: 'button', text: 'להמיר לשקלים', onclick: () => openConvert(balance) }));
    }
    openSheet(el('div', { class: 'form pair-sheet' }, [
      el('h2', { text: `${nameOf(balance.debtor)} → ${nameOf(balance.creditor)}` }),
      el('p', { class: 'pair-total' }, ['חייבת: ', amountNode(balance.minor, cur)]),
      list,
      actions,
    ]));
  }

  // ---------- repay ----------

  function currencyOptions(first) {
    const common = ['ILS', 'EUR', 'USD', 'GBP'];
    const all = rates?.rates ? Object.keys(rates.rates).sort() : [];
    return [...new Set([first, ...common, ...all])];
  }

  function openRepay(balance) {
    const balCur = balance.currency;
    let method = 'cash';
    let payCur = balCur;

    const amount = el('input', {
      type: 'text', id: 'rp-amount', inputmode: 'decimal', autocomplete: 'off', placeholder: 'למשל: 25',
      value: minorToText(balance.minor, balCur),
    });
    const curSel = el('select', { id: 'rp-cur' }, currencyOptions(balCur).map((c) => el('option', { value: c, text: c })));
    curSel.value = balCur;
    const rateInput = el('input', { type: 'text', id: 'rp-rate', inputmode: 'decimal', autocomplete: 'off', placeholder: 'למשל: 0,27' });
    const rateLabel = el('label', { for: 'rp-rate', text: '' });
    const rateRow = el('div', { hidden: true }, [
      rateLabel,
      rateInput,
    ]);
    const preview = el('p', { class: 'muted', role: 'status' });
    const err = el('p', { class: 'field-error', role: 'status' });

    const chips = el('div', { class: 'chips' });
    const chipBtns = METHODS.map(([key, label]) => {
      const b = el('button', { type: 'button', class: 'chip plain', text: label });
      b.setAttribute('aria-pressed', String(key === method));
      b.addEventListener('click', () => {
        method = key;
        METHODS.forEach(([k], i) => chipBtns[i].setAttribute('aria-pressed', String(k === method)));
      });
      return b;
    });
    chips.append(...chipBtns);

    // Reads the form. Returns null when something is invalid (the message is shown).
    function read() {
      const paid = toMinor(amount.value, payCur);
      if (paid === null || paid <= 0) { err.textContent = 'נא למלא סכום תקין'; return null; }
      let rate = null;
      if (payCur !== balCur) {
        rate = parseRate(rateInput.value);
        if (rate === null) { err.textContent = 'נא למלא שער תקין'; return null; }
      }
      if (repayConverted(balance, paid, payCur, rate) > balance.minor + repayTolerance(balance, payCur, rate)) { err.textContent = 'הסכום גדול מהחוב'; return null; }
      err.textContent = '';
      return { paid, rate };
    }

    function paintPreview() {
      preview.replaceChildren();
      if (payCur === balCur) return;
      const paid = toMinor(amount.value, payCur);
      const rate = parseRate(rateInput.value);
      if (paid === null || rate === null) return;
      const plan = repayPlan(balance, paid, payCur, rate);
      preview.replaceChildren('שווה ', money(plan.closes ? balance.minor : repayConverted(balance, paid, payCur, rate), balCur), ' · יישאר ', money(Math.max(0, balance.minor - plan.entryMinor), balCur));
    }

    amount.addEventListener('input', paintPreview);
    rateInput.addEventListener('input', paintPreview);
    amount.addEventListener('change', () => {
      const v = toMinor(amount.value, payCur);
      if (v !== null) amount.value = minorToText(v, payCur);
      paintPreview();
    });
    curSel.addEventListener('change', () => {
      payCur = curSel.value;
      const foreign = payCur !== balCur;
      rateRow.hidden = !foreign;
      rateLabel.replaceChildren(...(foreign ? ['שער: 1 ', code(payCur), ' = ? ', code(balCur)] : []));
      err.textContent = '';
      if (foreign) {
        const suggested = suggestedRate(rates, payCur, balCur);
        rateInput.value = Number.isFinite(suggested) && suggested > 0 ? rateText(suggested) : '';
        const full = rates?.rates ? convert(balance.minor, balCur, payCur, rates.rates) : NaN;
        amount.value = Number.isFinite(full) ? minorToText(full, payCur) : '';
      } else {
        amount.value = minorToText(balance.minor, balCur);
      }
      paintPreview();
    });

    const save = el('button', { type: 'button', class: 'primary', text: 'שמירה' });
    save.addEventListener('click', () => guarded(save, async () => {
      const form = read();
      if (!form) return false;
      const plan = repayPlan(balance, form.paid, payCur, form.rate);
      if (plan.entryMinor <= 0) { err.textContent = 'הסכום קטן מדי'; return false; }
      const entry = repayEntry({
        from: balance.debtor, to: balance.creditor, minor: plan.entryMinor, currency: balCur, method, rate: form.rate,
      });
      if (payCur !== balCur) entry.note = `שולם ${minorToText(form.paid, payCur)} ${payCur}`;
      try {
        await db.entries.put(entry);
      } catch {
        err.textContent = 'השמירה נכשלה, נסי שוב';
        return false;
      }
      await refresh();
      afterRepay(balance, plan);
      return true;
    }));

    openSheet(el('div', { class: 'form' }, [
      el('h2', { text: `${nameOf(balance.debtor)} מחזירה ל${nameOf(balance.creditor)}` }),
      el('label', { for: 'rp-amount', text: 'כמה' }), amount,
      el('label', { for: 'rp-cur', text: 'מטבע' }), curSel,
      rateRow, preview,
      el('span', { class: 'form-label', text: 'איך' }), chips,
      err,
      el('div', { class: 'sheet-actions' }, [save, el('button', { type: 'button', text: 'ביטול', onclick: closeSheet })]),
    ]));
  }

  // After a saved repay: a small sheet with the message link (and confetti when the debt is closed).
  function afterRepay(balance, plan) {
    const cur = balance.currency;
    const left = balance.minor - plan.entryMinor;
    if (plan.closes) confetti();
    const debtor = friends.find((f) => f.id === balance.debtor);
    const iAmDebtor = !!settings?.meId && settings.meId === balance.debtor;
    if (iAmDebtor || !debtor?.phone) {
      closeSheet();
      showToast(plan.closes ? 'החוב סגור! 🎉' : 'ההחזר נשמר');
      return;
    }
    const text = plan.closes
      ? closedMessage({ name: nameOf(balance.debtor), toName: nameOf(balance.creditor) })
      : repayMessage({
        name: nameOf(balance.debtor), toName: nameOf(balance.creditor), paidMinor: plan.entryMinor, leftMinor: left, currency: cur,
      });
    const links = waLinks(debtor.phone, text);
    const link = el('a', { class: 'btn primary wide', role: 'button', rel: 'noopener', href: links.app, text: `שלחי הודעה ל${nameOf(balance.debtor)}` });
    link.addEventListener('click', () => openWhatsApp(links));
    openSheet(el('div', { class: 'form' }, [
      el('h2', { text: plan.closes ? 'החוב סגור! 🎉' : 'ההחזר נשמר ✓' }),
      el('p', { class: 'muted', text }),
      link,
      el('button', { type: 'button', class: 'wide', text: 'סגירה', onclick: closeSheet }),
    ]));
  }

  // ---------- convert to shekels ----------

  function openConvert(balance) {
    const cur = balance.currency;
    const suggested = suggestedRate(rates, cur, 'ILS');
    const rateInput = el('input', {
      type: 'text', id: 'cv-rate', inputmode: 'decimal', autocomplete: 'off', placeholder: 'למשל: 3,9',
      value: Number.isFinite(suggested) && suggested > 0 ? rateText(suggested) : '',
    });
    const preview = el('p', { class: 'muted', role: 'status' });
    const err = el('p', { class: 'field-error', role: 'status' });
    function paint() {
      const r = parseRate(rateInput.value);
      preview.replaceChildren();
      if (r === null) return;
      const [, ils] = convertEntries(balance, 'ILS', r);
      preview.replaceChildren(money(balance.minor, cur), ' יהפוך ל-', money(ils.minor, 'ILS'));
    }
    rateInput.addEventListener('input', paint);
    paint();
    const save = el('button', { type: 'button', class: 'primary', text: 'המרה' });
    save.addEventListener('click', () => guarded(save, async () => {
      const r = parseRate(rateInput.value);
      if (r === null) { err.textContent = 'נא למלא שער תקין'; return false; }
      err.textContent = '';
      const [a, b] = convertEntries(balance, 'ILS', r);
      try {
        await db.entries.put(a);
        await db.entries.put(b);
      } catch {
        err.textContent = 'השמירה נכשלה, נסי שוב';
        return false;
      }
      closeSheet();
      await refresh();
      showToast('החוב הומר לשקלים');
      return true;
    }));
    openSheet(el('div', { class: 'form' }, [
      el('h2', { text: 'להמיר לשקלים' }),
      el('p', { class: 'muted' }, [`${nameOf(balance.debtor)} חייבת ל${nameOf(balance.creditor)} `, money(balance.minor, cur)]),
      el('label', { for: 'cv-rate' }, ['שער: 1 ', code(cur), ' = ? ₪']), rateInput, preview, err,
      el('div', { class: 'sheet-actions' }, [save, el('button', { type: 'button', text: 'ביטול', onclick: closeSheet })]),
    ]));
  }

  // ---------- new expense ----------

  function openExpense() {
    const visible = friends.filter((f) => !f.hidden);
    let payerId = null;
    const forIds = new Set();
    let currency = settings?.lastCurrency ?? 'EUR';

    const title = el('input', { type: 'text', id: 'ex-title', autocomplete: 'off', placeholder: 'למשל: דלק' });
    const amount = el('input', { type: 'text', id: 'ex-amount', inputmode: 'decimal', autocomplete: 'off', placeholder: 'למשל: 120' });
    const curSel = el('select', { id: 'ex-cur' }, currencyOptions(currency).map((c) => el('option', { value: c, text: c })));
    curSel.value = currency;
    curSel.addEventListener('change', () => { currency = curSel.value; });

    const errs = { title: el('p', { class: 'field-error' }), amount: el('p', { class: 'field-error' }),
      payer: el('p', { class: 'field-error' }), forIds: el('p', { class: 'field-error' }) };

    const payerChips = visible.map((f) => {
      const b = el('button', { type: 'button', class: 'chip', text: nameOf(f.id) });
      paintChip(b, f.color, false);
      b.addEventListener('click', () => {
        payerId = payerId === f.id ? null : f.id;
        visible.forEach((g, i) => paintChip(payerChips[i], g.color, payerId === g.id));
      });
      return b;
    });
    const forChips = visible.map((f) => {
      const b = el('button', { type: 'button', class: 'chip', text: nameOf(f.id) });
      paintChip(b, f.color, false);
      b.addEventListener('click', () => {
        if (forIds.has(f.id)) forIds.delete(f.id); else forIds.add(f.id);
        paintFor();
      });
      return b;
    });
    const allChip = el('button', { type: 'button', class: 'chip all', text: 'כולן' });
    allChip.addEventListener('click', () => {
      if (visible.every((f) => forIds.has(f.id))) forIds.clear();
      else visible.forEach((f) => forIds.add(f.id));
      paintFor();
    });
    function paintFor() {
      visible.forEach((g, i) => paintChip(forChips[i], g.color, forIds.has(g.id)));
      allChip.setAttribute('aria-pressed', String(visible.length > 0 && visible.every((f) => forIds.has(f.id))));
    }

    const save = el('button', { type: 'button', class: 'primary', text: 'שמירה' });
    save.addEventListener('click', () => guarded(save, async () => {
      const text = amount.value.trim();
      const form = {
        title: title.value, minor: toMinor(text, currency), payerId, forIds: [...forIds],
      };
      const found = expenseErrors(form);
      for (const k of Object.keys(errs)) errs[k].textContent = found[k] ?? '';
      if (Object.keys(found).length) return false;
      try {
        await db.expenses.put({
          id: crypto.randomUUID(), date: Date.now(), title: form.title.trim(), minor: form.minor, currency,
          payerId, forIds: form.forIds,
        });
      } catch {
        errs.forIds.textContent = 'השמירה נכשלה, נסי שוב';
        return false;
      }
      closeSheet();
      await refresh();
      showToast('ההוצאה נשמרה');
      return true;
    }));

    openSheet(el('div', { class: 'form' }, [
      el('h2', { text: 'הוצאה חדשה' }),
      el('label', { for: 'ex-title', text: 'מה' }), title, errs.title,
      el('label', { for: 'ex-amount', text: 'סכום' }), amount, errs.amount,
      el('label', { for: 'ex-cur', text: 'מטבע' }), curSel,
      el('span', { class: 'form-label', text: 'מי שילמה' }), el('div', { class: 'chips' }, payerChips), errs.payer,
      el('span', { class: 'form-label', text: 'בשביל מי (כולל מי ששילמה)' }), el('div', { class: 'chips' }, [allChip, ...forChips]), errs.forIds,
      el('div', { class: 'sheet-actions' }, [save, el('button', { type: 'button', text: 'ביטול', onclick: closeSheet })]),
    ]));
  }

  addExpense.addEventListener('click', openExpense);

  // ---------- init ----------

  listSlot.append(el('p', { class: 'muted', text: 'טוען…' }));
  (async () => {
    try {
      await load();
    } catch {
      if (alive) listSlot.replaceChildren(el('p', { class: 'field-error', text: 'שגיאה בטעינה' }));
      return;
    }
    if (!alive) return;
    renderList();
    if (!settings.meId && friends.some((f) => !f.hidden)) openWho(); // first open: who am I
    loadRates().then((r) => {
      if (!alive) return;
      rates = r;
      ilsSlots.forEach(fillIls);
      if (!creditShown) { creditShown = true; root.append(rateCredit()); }
    }).catch(() => {});
  })();

  return () => {
    alive = false;
    if (header) header.replaceChildren();
  };
}

registerView('#bank', (root, ctx) => mountBank(root, ctx));
