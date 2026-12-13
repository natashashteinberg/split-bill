// View registry. Later tasks call registerView(hash, mountFn) to replace a placeholder.
// mountFn(rootEl, ctx) fills rootEl; ctx = { db }. It may return a cleanup function.
export const TABS = [
  { hash: '#meal', title: 'ארוחה חדשה' },
  { hash: '#bank', title: 'בנק' },
  { hash: '#history', title: 'היסטוריה' },
  { hash: '#friends', title: 'חברות' },
];

export const DEFAULT_HASH = '#meal';

const views = new Map();

export function registerView(hash, mountFn) {
  views.set(hash, mountFn);
}

export function getView(hash) {
  return views.get(hash);
}

export function tabFor(hash) {
  return TABS.find((t) => t.hash === hash);
}

function placeholder(title) {
  return (root) => {
    root.replaceChildren();
    const box = document.createElement('div');
    box.className = 'placeholder';
    const h = document.createElement('h2');
    h.textContent = title;
    const p = document.createElement('p');
    p.textContent = 'המסך הזה ייבנה בהמשך.';
    box.append(h, p);
    root.append(box);
  };
}

for (const t of TABS) registerView(t.hash, placeholder(t.title));
