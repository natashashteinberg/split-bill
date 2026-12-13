// Bottom sheet: openSheet(contentEl) slides a sheet up over a dim backdrop; closeSheet() removes it.
// Backdrop click and Escape close it.
let current = null;

function onKey(e) {
  if (e.key === 'Escape') closeSheet();
}

export function openSheet(contentEl) {
  closeSheet();
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  const handle = document.createElement('div');
  handle.className = 'sheet-handle';
  sheet.append(handle, contentEl);
  backdrop.addEventListener('click', closeSheet);
  document.body.append(backdrop, sheet);
  document.addEventListener('keydown', onKey);
  current = { backdrop, sheet };
  // Next frame, so the transition runs from the closed state.
  requestAnimationFrame(() => {
    backdrop.classList.add('open');
    sheet.classList.add('open');
  });
  return sheet;
}

export function closeSheet() {
  if (!current) return;
  const { backdrop, sheet } = current;
  current = null;
  document.removeEventListener('keydown', onKey);
  backdrop.remove();
  sheet.remove();
}

export function isSheetOpen() {
  return current !== null;
}
