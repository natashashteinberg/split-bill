// Friends and groups screen (#friends).
import { registerView } from './tabs.js';
import { openSheet, closeSheet } from './sheet.js';
import { el } from './dom.js';
import { upsertFriendByPhone, canDeleteFriend, getSettings } from '../db.js';
import { normalizePhone, splitName, displayNames } from '../lib/people.js';
import { deriveEntries, balances } from '../lib/ledger.js';
import { parseNameEn } from '../lib/resultModel.js';
import { bankMeals } from '../lib/bankModel.js';
import { mountBackupSection } from './backupUi.js';
import { contactsFromShare } from '../lib/vcard.js';

// 972521234567 -> 052-1234567; anything else is shown as stored.
export function formatLocalPhone(phone) {
  const p = String(phone ?? '');
  if (/^972\d{8,9}$/.test(p)) {
    const rest = p.slice(3);
    return `0${rest.slice(0, rest.length - 7)}-${rest.slice(-7)}`;
  }
  return p;
}

// Merge new input into a stored friend without overwriting: only empty stored fields are filled.
// Names, nickname and hidden are kept. Returns {friend, changed}.
export function mergeFriendInput(existing, { firstName = '', lastName = '', nickname = '', nameEn = '' } = {}) {
  const friend = { ...existing };
  let changed = false;
  for (const [key, value] of [['firstName', firstName], ['lastName', lastName], ['nickname', nickname], ['nameEn', nameEn]]) {
    const v = String(value ?? '').trim();
    if (!String(existing[key] ?? '').trim() && v) {
      friend[key] = v;
      changed = true;
    }
  }
  return { friend, changed };
}

// A picked contact -> {phone, firstName, lastName}, or null if it has no valid phone or no name.
export function contactToInput(contact) {
  const phone = (contact?.tel ?? []).map(normalizePhone).find((n) => n !== null);
  if (!phone) return null;
  const { firstName, lastName } = splitName((contact.name ?? [])[0] ?? '');
  if (!firstName) return null;
  return { phone, firstName, lastName };
}

// Why a picked contact could not be added: 'no-phone', 'no-name', or null when it is fine.
export function contactSkipReason(contact) {
  if (!(contact?.tel ?? []).map(normalizePhone).some((n) => n !== null)) return 'no-phone';
  if (!splitName((contact?.name ?? [])[0] ?? '').firstName) return 'no-name';
  return null;
}

export const SHARE_INBOX = 'shared-contact-inbox';
export const SHARE_KEY = 'shared-contact';
export const PICKER_CANCELLED_TEXT = 'Chrome ביטל את הבחירה כשנפתחה אפליקציית אנשי הקשר. אפשר לשתף משם במקום, ההסבר נמצא בכפתור "מאנשי הקשר בטלפון".';
export const EMPTY_FRIENDS_TEXT = 'עוד אין חברות. קודם תוסיפי את עצמך, ואז את החברות שיוצאות איתך.';
export const SHARE_STEPS = [
  'פותחים את אפליקציית אנשי הקשר של הטלפון.',
  'נכנסים לאיש הקשר שרוצים להוסיף.',
  'לוחצים "שיתוף" (לפעמים בתפריט שלוש הנקודות).',
  'אם שואלים באיזה פורמט, בוחרים "קובץ vCard" או "VCF".',
  'ברשימת האפליקציות בוחרים "חשבון ביחד". החברה נוספת לרשימה.',
];

// Sharing a contact into the app (manifest share_target) exists only on Android.
export function canShareFromContacts(userAgent, canPick) {
  return canPick || /Android/i.test(String(userAgent ?? ''));
}

// Status line after picking: counts plus the reasons for skipped contacts.
export function pickStatus({ added, updated, skipped, noPhone, noName }) {
  let text = `נוספו ${added}, עודכנו ${updated}, דולגו ${skipped}`;
  const why = [];
  if (noPhone) why.push(`${noPhone} בלי מספר טלפון`);
  if (noName) why.push(`${noName} בלי שם`);
  if (why.length) text += ` (${why.join(', ')})`;
  return text;
}

// In-flight guard: a second tap while the first is running does nothing.
// fn returns true when finished for good (button stays disabled, e.g. the sheet closed);
// false/throw re-enables the button.
export async function guarded(btn, fn) {
  if (btn.disabled) return;
  btn.disabled = true;
  let done = false;
  try {
    done = (await fn()) === true;
  } finally {
    if (!done) btn.disabled = false;
  }
}

async function friendCanBeDeleted(db, f) {
  const settings = await getSettings(db);
  const entries = deriveEntries({
    meals: bankMeals(await db.meals.all()),
    expenses: await db.expenses.all(),
    entries: await db.entries.all(),
    roundUnits: settings.roundUnits,
  });
  return canDeleteFriend(f.id, balances(entries));
}

// The add/edit friend sheet (existing === null means "add").
// onSaved(friend, {status}) runs after the sheet closed: friend is the saved (or already stored, on a
// duplicate phone) friend, or null after hide/delete. status is a message for the caller, or undefined.
export async function openFriendSheet(db, existing, onSaved = async () => {}, { title } = {}) {
  const names = displayNames(await db.friends.all());
  const isNew = !existing;
  const first = el('input', { type: 'text', id: 'f-first', placeholder: 'למשל: דינה', autocomplete: 'off', value: existing?.firstName ?? '' });
  const last = el('input', { type: 'text', id: 'f-last', placeholder: 'למשל: כהן', autocomplete: 'off', value: existing?.lastName ?? '' });
  const nick = el('input', { type: 'text', id: 'f-nick', placeholder: 'למשל: דינוש', autocomplete: 'off', value: existing?.nickname ?? '' });
  const nameEnInput = el('input', {
    type: 'text', id: 'f-name-en', dir: 'ltr', placeholder: 'למשל: Dina', autocomplete: 'off', value: existing?.nameEn ?? '',
  });
  const nameEnErr = el('p', { class: 'field-error', role: 'alert' });
  const phone = el('input', {
    type: 'tel', id: 'f-phone', inputmode: 'tel', dir: 'ltr', placeholder: 'למשל: 052-1234567', autocomplete: 'off',
    value: existing ? formatLocalPhone(existing.phone) : '',
  });
  const firstErr = el('p', { class: 'field-error', role: 'alert' });
  const phoneErr = el('p', { class: 'field-error', role: 'alert' });

  const save = el('button', { type: 'button', class: 'primary', text: 'שמירה' });
  save.addEventListener('click', () => guarded(save, async () => {
    firstErr.textContent = '';
    phoneErr.textContent = '';
    nameEnErr.textContent = '';
    const firstName = first.value.trim();
    const norm = phone.value.trim() === '' ? '' : normalizePhone(phone.value);
    let ok = true;
    if (!firstName) { firstErr.textContent = 'נא למלא שם פרטי'; ok = false; }
    if (norm === null) { phoneErr.textContent = 'מספר הטלפון לא תקין'; ok = false; }
    const en = parseNameEn(nameEnInput.value);
    if (!en.ok) { nameEnErr.textContent = 'באותיות לועזיות בלבד'; ok = false; }
    if (!ok) return false;
    const nameEn = en.value;
    const lastName = last.value.trim();
    const nickname = nick.value.trim();
    const stored = await db.friends.all();
    if (existing) {
      const other = norm ? stored.find((f) => f.phone === norm && f.id !== existing.id) : null;
      if (other) { phoneErr.textContent = 'המספר הזה כבר שייך לחברה אחרת'; return false; }
      const updated = await db.friends.put({ ...existing, firstName, lastName, nickname, nameEn, phone: norm });
      closeSheet();
      await onSaved(updated, {});
      return true;
    }
    const dup = norm ? stored.find((f) => f.phone === norm) : null;
    if (dup) {
      // R13: never overwrite stored data; only fill empty fields, never un-hide.
      const { friend, changed } = mergeFriendInput(dup, { firstName, lastName, nickname, nameEn });
      const result = changed ? await db.friends.put(friend) : dup;
      closeSheet();
      await onSaved(result, { status: dup.hidden ? 'החברה כבר קיימת (מוסתרת)' : 'החברה כבר קיימת' });
      return true;
    }
    let saved = await upsertFriendByPhone(db, { phone: norm, firstName, lastName });
    if (nickname || nameEn) saved = await db.friends.put({ ...saved, ...(nickname ? { nickname } : {}), ...(nameEn ? { nameEn } : {}) });
    closeSheet();
    await onSaved(saved, { status: '' });
    return true;
  }));

  const actions = el('div', { class: 'sheet-actions' }, [save]);
  if (existing) {
    const hide = el('button', { type: 'button', text: 'הסתרה' });
    hide.addEventListener('click', () => guarded(hide, async () => {
      await db.friends.put({ ...existing, hidden: true });
      closeSheet();
      await onSaved(null, {});
      return true;
    }));
    actions.append(hide);
    if (await friendCanBeDeleted(db, existing)) {
      const del = el('button', { type: 'button', class: 'danger', text: 'מחיקה' });
      del.addEventListener('click', () => guarded(del, async () => {
        if (!window.confirm(`למחוק את ${names[existing.id]}?`)) return false;
        await db.friends.remove(existing.id);
        for (const g of await db.groups.all()) {
          if (g.friendIds.includes(existing.id)) {
            await db.groups.put({ ...g, friendIds: g.friendIds.filter((id) => id !== existing.id) });
          }
        }
        closeSheet();
        await onSaved(null, {});
        return true;
      }));
      actions.append(del);
    }
  }

  openSheet(el('div', { class: 'form' }, [
    el('h2', { text: title ?? (isNew ? 'חברה חדשה' : 'עריכת חברה') }),
    el('label', { for: 'f-first', text: 'שם פרטי' }), first, firstErr,
    el('label', { for: 'f-last', text: 'שם משפחה' }), last,
    el('label', { for: 'f-nick', text: 'כינוי (לא חובה)' }), nick,
    el('label', { for: 'f-name-en', text: 'שם באנגלית (למלצר בחו״ל)' }), nameEnInput, nameEnErr,
    el('label', { for: 'f-phone', text: 'טלפון (לא חובה)' }), phone,
    el('p', { class: 'muted', text: 'עם מספר, "שלחי" פותח ישר את הצ\'אט שלה בוואטסאפ. בלי מספר, בוחרים אותה ברשימה של וואטסאפ.' }), phoneErr,
    actions,
  ]));
}

const byName =(names) => (a, b) => names[a.id].localeCompare(names[b.id], 'he');

function circle(friend, name, size) {
  return el('span', {
    class: 'friend-circle',
    style: `background:${friend.color};${size ? `width:${size}px;height:${size}px;` : ''}`,
    'aria-hidden': 'true',
    text: [...name][0] ?? '?',
  });
}

function mount(root, ctx) {
  const { db } = ctx;
  let friends = [];
  let groups = [];
  let meId = null;
  let hiddenOpen = false;
  let status = '';
  let alive = true;

  const statusEl = el('p', { class: 'friends-status', role: 'status' });
  const listEl = el('div');
  const hiddenEl = el('div');
  const groupsEl = el('div');
  const backupEl = el('div', { class: 'backup-section' });

  async function reload() {
    friends = await db.friends.all();
    groups = await db.groups.all();
    meId = (await getSettings(db)).meId ?? null;
    if (alive) render();
  }

  function setStatus(text) {
    status = text;
    statusEl.textContent = status;
  }

  // ---------- rendering (only called after a completed action) ----------

  function render() {
    const names = displayNames(friends);
    const visible = friends.filter((f) => !f.hidden).sort(byName(names));
    const hidden = friends.filter((f) => f.hidden).sort(byName(names));

    meEl.replaceChildren();
    if (!friends.some((f) => f.id === meId)) {
      const mine = el('button', { type: 'button', class: 'primary wide', text: 'הוספת עצמי', onclick: openMe });
      meEl.append(el('div', { class: 'card me-card' }, [
        el('h3', { text: 'קודם תוסיפי את עצמך' }),
        el('p', { class: 'muted', text: 'גם את סועדת בארוחה, וכך האפליקציה יודעת מי את בבנק החובות.' }),
        mine,
        visible.length
          ? el('button', { type: 'button', class: 'link', text: 'אני כבר ברשימה', onclick: () => openPickMe(visible, names) })
          : null,
      ]));
    }

    listEl.replaceChildren();
    if (!visible.length) {
      listEl.append(el('p', { class: 'muted', text: EMPTY_FRIENDS_TEXT }));
    }
    for (const f of visible) {
      listEl.append(el('button', { type: 'button', class: 'friend-row', onclick: () => openFriend(f) }, [
        circle(f, names[f.id]),
        el('span', { class: 'friend-text' }, [
          el('span', { class: 'friend-name', text: f.id === meId ? `${names[f.id]} (אני)` : names[f.id] }),
          el('bdi', { dir: 'ltr', class: 'friend-phone', text: formatLocalPhone(f.phone) }),
        ]),
      ]));
    }

    hiddenEl.replaceChildren();
    if (hidden.length) {
      const body = el('div', { class: 'hidden-body' });
      body.hidden = !hiddenOpen;
      const toggle = el('button', {
        type: 'button',
        class: 'hidden-toggle',
        'aria-expanded': String(hiddenOpen),
        text: `מוסתרות (${hidden.length})`,
        onclick: () => {
          hiddenOpen = !hiddenOpen;
          body.hidden = !hiddenOpen;
          toggle.setAttribute('aria-expanded', String(hiddenOpen));
        },
      });
      for (const f of hidden) {
        body.append(el('div', { class: 'friend-row static' }, [
          circle(f, names[f.id]),
          el('span', { class: 'friend-text' }, [
            el('span', { class: 'friend-name', text: names[f.id] }),
            el('bdi', { dir: 'ltr', class: 'friend-phone', text: formatLocalPhone(f.phone) }),
          ]),
          el('button', { type: 'button', text: 'החזרה', onclick: () => restoreFriend(f) }),
        ]));
      }
      hiddenEl.append(toggle, body);
    }

    groupsEl.replaceChildren();
    if (!groups.length) groupsEl.append(el('p', { class: 'muted', text: 'עוד אין קבוצות.' }));
    for (const g of [...groups].sort((a, b) => a.name.localeCompare(b.name, 'he'))) {
      const members = g.friendIds.map((id) => friends.find((f) => f.id === id)).filter(Boolean);
      groupsEl.append(el('button', { type: 'button', class: 'friend-row', onclick: () => openGroupSheet(g) }, [
        el('span', { class: 'friend-text' }, [
          el('span', { class: 'friend-name', text: g.name }),
          el('span', { class: 'friend-phone', text: `${members.length} חברות` }),
        ]),
        el('span', { class: 'dots', 'aria-hidden': 'true' },
          members.slice(0, 8).map((m) => el('span', { class: 'dot', style: `background:${m.color}` }))),
      ]));
    }
  }

  // ---------- friend actions ----------

  async function restoreFriend(f) {
    await db.friends.put({ ...f, hidden: false });
    await reload();
  }

  function openFriend(existing) {
    return openFriendSheet(db, existing, async (_friend, { status } = {}) => {
      if (status !== undefined) setStatus(status);
      await reload();
    });
  }

  async function setMe(id) {
    const live = await getSettings(db);
    await db.settings.put({ ...live, meId: id });
  }

  function openMe() {
    return openFriendSheet(db, null, async (friend, { status } = {}) => {
      if (friend) await setMe(friend.id);
      if (status) setStatus(status);
      await reload();
    }, { title: 'את' });
  }

  function openPickMe(visible, names) {
    const chips = el('div', { class: 'chips' });
    for (const f of visible) {
      const chip = el('button', { type: 'button', class: 'chip', text: names[f.id] });
      chip.addEventListener('click', () => guarded(chip, async () => {
        await setMe(f.id);
        closeSheet();
        await reload();
        return true;
      }));
      chips.append(chip);
    }
    openSheet(el('div', { class: 'form' }, [el('h2', { text: 'מי את?' }), chips]));
  }

  // ---------- contact picker ----------

  // Adds/updates friends from picker-shaped contacts and returns the status text.
  async function importContacts(contacts) {
    const counts = { added: 0, updated: 0, skipped: 0, noPhone: 0, noName: 0 };
    try {
      const current = await db.friends.all();
      for (const c of contacts) {
        const input = contactToInput(c);
        if (!input) {
          counts.skipped++;
          if (contactSkipReason(c) === 'no-phone') counts.noPhone++; else counts.noName++;
          continue;
        }
        const existing = current.find((f) => f.phone === input.phone);
        if (existing) {
          const { friend, changed } = mergeFriendInput(existing, input);
          if (changed) {
            Object.assign(existing, await db.friends.put(friend));
            counts.updated++;
          } else counts.skipped++;
        } else {
          current.push(await upsertFriendByPhone(db, input));
          counts.added++;
        }
      }
    } catch (e) {
      return `${pickStatus(counts)}. שגיאה בשמירה: ${e?.message || e}`;
    }
    return pickStatus(counts);
  }

  async function pickContacts() {
    let contacts;
    let wentHidden = false;
    const onVisibility = () => { if (document.hidden) wentHidden = true; };
    document.addEventListener('visibilitychange', onVisibility);
    try {
      contacts = await navigator.contacts.select(['name', 'tel'], { multiple: true });
    } catch (e) {
      if (e?.name !== 'AbortError') setStatus(`לא הצלחתי לפתוח את אנשי הקשר (${e?.name || 'שגיאה'}: ${e?.message || ''})`);
      return false;
    } finally {
      document.removeEventListener('visibilitychange', onVisibility);
    }
    if (!contacts || !contacts.length) {
      setStatus(wentHidden ? PICKER_CANCELLED_TEXT : 'לא נבחרו אנשי קשר');
      return false;
    }
    setStatus(await importContacts(contacts));
    await reload();
    return false;
  }

  // A contact shared from the Contacts app: the service worker parked it in a cache and sent us to #friends/shared.
  async function takeSharedContact() {
    if (!location.hash.startsWith('#friends/shared')) return;
    history.replaceState(null, '', '#friends');
    let payload = null;
    try {
      const inbox = await caches.open(SHARE_INBOX);
      const res = await inbox.match(SHARE_KEY);
      if (res) payload = await res.json();
      await inbox.delete(SHARE_KEY);
    } catch { /* no share waiting */ }
    if (!payload) { setStatus('לא הגיע איש קשר מהשיתוף. אפשר לנסות לשתף שוב.'); return; }
    const contacts = contactsFromShare(payload);
    if (!contacts.length) { setStatus('לא הצלחתי לקרוא את איש הקשר ששותף. אפשר להוסיף ידנית.'); return; }
    setStatus(await importContacts(contacts));
    await reload();
  }

  // ---------- groups ----------

  function openGroupSheet(existing) {
    const names = displayNames(friends);
    const selected = new Set(existing?.friendIds ?? []);
    const name = el('input', { type: 'text', id: 'g-name', placeholder: 'למשל: חברות הטיול', autocomplete: 'off', value: existing?.name ?? '' });
    const nameErr = el('p', { class: 'field-error', role: 'alert' });
    const boxes = el('div', { class: 'checklist' });
    const candidates = friends.filter((f) => !f.hidden || selected.has(f.id)).sort(byName(names));
    if (!candidates.length) boxes.append(el('p', { class: 'muted', text: 'קודם צריך להוסיף חברות.' }));
    for (const f of candidates) {
      const cb = el('input', { type: 'checkbox', checked: selected.has(f.id) });
      cb.addEventListener('change', () => {
        if (cb.checked) selected.add(f.id); else selected.delete(f.id);
      });
      boxes.append(el('label', { class: 'check-row' }, [cb, circle(f, names[f.id], 28), el('span', { text: names[f.id] })]));
    }

    const save = el('button', { type: 'button', class: 'primary', text: 'שמירה' });
    save.addEventListener('click', () => guarded(save, async () => {
      nameErr.textContent = '';
      const groupName = name.value.trim();
      if (!groupName) { nameErr.textContent = 'נא לתת שם לקבוצה'; return false; }
      const friendIds = candidates.filter((f) => selected.has(f.id)).map((f) => f.id);
      await db.groups.put({ ...(existing ?? {}), name: groupName, friendIds });
      closeSheet();
      await reload();
      return true;
    }));
    const actions = el('div', { class: 'sheet-actions' }, [save]);
    if (existing) {
      const del = el('button', { type: 'button', class: 'danger', text: 'מחיקה' });
      del.addEventListener('click', () => guarded(del, async () => {
        if (!window.confirm(`למחוק את הקבוצה ${existing.name}?`)) return false;
        await db.groups.remove(existing.id);
        closeSheet();
        await reload();
        return true;
      }));
      actions.append(del);
    }
    openSheet(el('div', { class: 'form' }, [
      el('h2', { text: existing ? 'עריכת קבוצה' : 'קבוצה חדשה' }),
      el('label', { for: 'g-name', text: 'שם הקבוצה' }), name, nameErr,
      el('p', { class: 'muted', text: 'מי בקבוצה?' }),
      boxes,
      actions,
    ]));
  }

  // ---------- layout (built once) ----------

  const canPick = 'contacts' in navigator && 'ContactsManager' in window;

  function openContactsHelp() {
    const steps = el('ol', { class: 'steps' }, SHARE_STEPS.map((t) => el('li', { text: t })));
    const parts = [
      el('h2', { text: 'הוספה מאנשי הקשר' }),
      el('p', { class: 'muted', text: 'מוסיפים חברה מאפליקציית אנשי הקשר של הטלפון, בשיתוף:' }),
      steps,
    ];
    if (canPick) {
      const tryBtn = el('button', { type: 'button', class: 'link', text: 'לנסות לבחור מהרשימה (לא עובד בכל טלפון)' });
      tryBtn.addEventListener('click', () => { closeSheet(); guarded(tryBtn, pickContacts); });
      parts.push(tryBtn);
    }
    openSheet(el('div', { class: 'form' }, parts));
  }

  const meEl = el('div');
  const addButtons = el('div', { class: 'btn-row' });
  addButtons.append(el('button', { type: 'button', class: 'primary', text: 'הוספה ידנית', onclick: () => openFriend(null) }));
  if (canShareFromContacts(navigator.userAgent, canPick)) {
    addButtons.append(el('button', { type: 'button', text: 'מאנשי הקשר בטלפון', onclick: openContactsHelp }));
  }

  root.replaceChildren(
    meEl,
    el('h2', { class: 'section-title', text: 'הוספת חברה' }),
    addButtons,
    statusEl,
    el('h2', { class: 'section-title', text: 'החברות שלי' }),
    listEl,
    hiddenEl,
    el('div', { class: 'section-head' }, [
      el('h2', { class: 'section-title', text: 'קבוצות' }),
      el('button', { type: 'button', text: 'קבוצה חדשה', onclick: () => openGroupSheet(null) }),
    ]),
    groupsEl,
    backupEl,
  );
  mountBackupSection(backupEl, { db, onRestored: () => window.dispatchEvent(new HashChangeEvent('hashchange')) });

  reload().then(takeSharedContact);
  return () => { alive = false; };
}

registerView('#friends', mount);
