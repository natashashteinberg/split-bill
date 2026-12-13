const LISTS = ['friends', 'groups', 'meals', 'expenses', 'entries'];

export function exportBackup(data) {
  const { friends, groups, meals, expenses, entries, settings } = data;
  return JSON.stringify({
    app: 'split-bill', version: 1, exportedAt: Date.now(),
    friends, groups, meals, expenses, entries, settings,
  });
}

export function parseBackup(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new Error('backup-invalid');
  }
  if (!obj || typeof obj !== 'object' || obj.app !== 'split-bill') throw new Error('backup-invalid');
  if (typeof obj.version !== 'number' || obj.version > 1) throw new Error('backup-invalid');
  for (const k of LISTS) {
    if (!Array.isArray(obj[k])) throw new Error('backup-invalid');
    for (const r of obj[k]) if (!r || typeof r !== 'object' || typeof r.id !== 'string') throw new Error('backup-invalid');
  }
  if (obj.settings != null && (typeof obj.settings !== 'object' || Array.isArray(obj.settings))) throw new Error('backup-invalid');
  checkValues(obj);
  return obj;
}

const bad = () => { throw new Error('backup-invalid'); };
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

// Values from a file are not trusted: they end up in styles, links and sums.
function checkValues(obj) {
  for (const f of obj.friends) {
    if (f.color != null && !(typeof f.color === 'string' && /^#[0-9a-f]{6}$/i.test(f.color))) bad();
    if (f.phone != null && f.phone !== '' && !(typeof f.phone === 'string' && /^\d{8,15}$/.test(f.phone))) bad();
  }
  for (const m of obj.meals) {
    if (!Array.isArray(m.dishes) || !Array.isArray(m.dinerIds) || !isObj(m.payment)) bad();
  }
  for (const x of obj.expenses) if (!Number.isInteger(x.minor)) bad();
  for (const e of obj.entries) if (!Number.isInteger(e.minor)) bad();
  const units = obj.settings?.roundUnits;
  if (units != null) {
    if (!isObj(units)) bad();
    for (const v of Object.values(units)) if (!Number.isInteger(v) || v <= 0) bad();
  }
}

const STORE_KEYS = [...LISTS, 'settings'];

async function snapshotOf(db) {
  const out = {};
  for (const store of STORE_KEYS) out[store] = await db[store].all();
  return out;
}

async function clearAll(db, stores) {
  for (const store of stores) {
    for (const r of await db[store].all()) await db[store].remove(r.id);
  }
}

// Replaces all data in db with the backup. Everything is validated before anything is deleted,
// so an invalid backup throws 'backup-invalid' and leaves the data untouched. If deleting or writing
// fails partway, the previous data is put back and 'restore-failed' is thrown.
export async function restoreAll(db, obj) {
  const valid = parseBackup(JSON.stringify(obj));
  let snapshot;
  try {
    snapshot = await snapshotOf(db);
  } catch {
    throw new Error('restore-failed'); // nothing was touched
  }
  const current = snapshot.settings.find((r) => r.id === 'settings') ?? null;
  try {
    // A backup without a settings record keeps the current settings (who "me" is, etc.).
    await clearAll(db, valid.settings ? STORE_KEYS : LISTS);
    for (const store of LISTS) {
      for (const r of valid[store]) await db[store].put(r);
    }
    const lastBackupAt = Math.max(
      valid.settings?.lastBackupAt ?? 0, current?.lastBackupAt ?? 0,
      Number.isFinite(valid.exportedAt) ? valid.exportedAt : 0,
    ) || null;
    const base = valid.settings ? { ...valid.settings, id: 'settings' } : current;
    if (base || lastBackupAt != null) await db.settings.put({ ...(base ?? { id: 'settings' }), lastBackupAt });
  } catch {
    try {
      await clearAll(db, STORE_KEYS);
      for (const store of STORE_KEYS) for (const r of snapshot[store]) await db[store].put(r);
    } catch { /* best effort: the original error is what matters */ }
    throw new Error('restore-failed');
  }
}

export const BACKUP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

// Remind after a meal that created a debt, when there is no backup or the last one is older than 24h.
export function needsBackupReminder({ lastBackupAt, now, hasDebt }) {
  if (!hasDebt) return false;
  return lastBackupAt == null || now - lastBackupAt > BACKUP_MAX_AGE_MS;
}
