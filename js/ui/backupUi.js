// Backup section (Friends screen) and the "back up now" reminder after a meal with debts.
// Text only via textContent; buttons are built once and never rebuilt.
import { el } from './dom.js';
import { showToast } from './dinerCard.js';
import { STORES, getSettings } from '../db.js';
import { exportBackup, parseBackup, restoreAll, needsBackupReminder } from '../lib/backup.js';

const two = (n) => String(n).padStart(2, '0');

function lastBackupText(ts) {
  if (!ts) return 'עוד לא גיבית';
  const d = new Date(ts);
  return `גיבוי אחרון: ${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
}

function fileName(now = new Date()) {
  return `split-bill-backup-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.json`;
}

function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const a = el('a', { href: url, download: file.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// Exports everything, shares or downloads it. Returns true when saved (false if cancelled or failed).
export async function runBackup(db) {
  const data = {};
  for (const s of STORES) data[s] = await db[s].all();
  data.settings = data.settings.find((r) => r.id === 'settings') ?? null;
  const text = exportBackup(data);
  const file = new File([text], fileName(), { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'גיבוי חשבון ביחד' });
    } else {
      downloadFile(file);
    }
  } catch (e) {
    if (e?.name === 'AbortError') return false;
    // share() can be refused after the awaits (NotAllowedError on iOS): fall back to a plain download.
    if (navigator.canShare?.({ files: [file] })) {
      try { downloadFile(file); } catch { showToast('הגיבוי נכשל, נסי שוב'); return false; }
    } else {
      showToast('הגיבוי נכשל, נסי שוב');
      return false;
    }
  }
  const live = await getSettings(db);
  await db.settings.put({ ...live, lastBackupAt: Date.now() });
  document.querySelectorAll('.toast-action').forEach((n) => n.remove());
  showToast('הגיבוי נשמר');
  return true;
}

export async function mountBackupSection(root, { db, onRestored = () => {} }) {
  const statusEl = el('p', { class: 'muted', role: 'status', text: '' });
  const backupBtn = el('button', { type: 'button', text: 'גיבוי' });
  const restoreBtn = el('button', { type: 'button', text: 'שחזור מגיבוי' });
  const input = el('input', { type: 'file', accept: '.json,application/json', hidden: true });

  async function refreshStatus() {
    statusEl.textContent = lastBackupText((await getSettings(db)).lastBackupAt);
  }

  backupBtn.addEventListener('click', async () => {
    if (backupBtn.disabled) return;
    backupBtn.disabled = true;
    try {
      if (await runBackup(db)) await refreshStatus();
    } finally {
      backupBtn.disabled = false;
    }
  });

  restoreBtn.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    restoreBtn.disabled = true;
    try {
      let obj;
      try {
        obj = parseBackup(await file.text());
      } catch {
        showToast('הקובץ אינו גיבוי תקין');
        return;
      }
      if (!window.confirm('להחליף את כל הנתונים? הנתונים הנוכחיים יימחקו.')) return;
      try {
        await restoreAll(db, obj);
      } catch (e) {
        showToast(e?.message === 'restore-failed' ? 'השחזור נכשל — הנתונים נשארו כמו שהיו' : 'הקובץ אינו גיבוי תקין');
        return;
      }
      showToast('הנתונים שוחזרו');
      await onRestored();
    } finally {
      input.value = '';
      restoreBtn.disabled = false;
    }
  });

  root.replaceChildren(
    el('h2', { class: 'section-title', text: 'גיבוי' }),
    statusEl,
    el('div', { class: 'btn-row' }, [backupBtn, restoreBtn]),
    input,
  );
  await refreshStatus();
}

// Non-blocking banner after a saved meal that created a debt.
export async function maybeBackupReminder(db, { hasDebt, now = Date.now() } = {}) {
  const { lastBackupAt } = await getSettings(db);
  if (!needsBackupReminder({ lastBackupAt, now, hasDebt })) return false;
  document.querySelectorAll('.toast-action').forEach((n) => n.remove());
  const bar = el('div', { class: 'toast toast-action', role: 'status' });
  const now_ = el('button', { type: 'button', text: 'לגבות עכשיו' });
  now_.addEventListener('click', async () => {
    if (now_.disabled) return;
    now_.disabled = true;
    if (await runBackup(db)) bar.remove(); else now_.disabled = false;
  });
  bar.append(el('span', { text: lastBackupAt == null ? 'עוד לא גיבית — כדאי לגבות' : 'כדאי לגבות — הגיבוי האחרון ישן מיום' }), now_);
  document.body.append(bar);
  setTimeout(() => bar.remove(), 15000);
  return true;
}
