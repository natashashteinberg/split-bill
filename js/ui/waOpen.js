// Opens WhatsApp. The anchor itself opens the app link; this arms ONE fallback to the wa.me link
// for browsers with no app. The timer is cancelled when the page goes to the background (the app opened)
// and is skipped if it fires late (the user came back from WhatsApp).
const FALLBACK_MS = 1500;
const MAX_LATE_MS = 2500;
let timer = null;

export function clearWhatsAppFallback() {
  if (timer) { clearTimeout(timer); timer = null; }
}

export function openWhatsApp(links) {
  clearWhatsAppFallback();
  const start = Date.now();
  timer = setTimeout(() => {
    timer = null;
    if (document.visibilityState === 'visible' && Date.now() - start <= MAX_LATE_MS) location.href = links.web;
  }, FALLBACK_MS);
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') clearWhatsAppFallback();
  });
  window.addEventListener('pagehide', clearWhatsAppFallback);
}
