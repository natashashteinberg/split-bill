// Service worker of "חשבון ביחד".
// Every release that changes any app file MUST bump CACHE_VERSION, otherwise devices keep showing the old version.
const CACHE_VERSION = 'v6';
const CACHE = `split-bill-${CACHE_VERSION}`;

const PRECACHE = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'data/rates-snapshot.json',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'js/db.js',
  'js/lib/backup.js',
  'js/lib/bankModel.js',
  'js/lib/countries.js',
  'js/lib/icons.js',
  'js/lib/ledger.js',
  'js/lib/mealDraft.js',
  'js/lib/money.js',
  'js/lib/people.js',
  'js/lib/placement.js',
  'js/lib/rates.js',
  'js/lib/resultModel.js',
  'js/lib/settle.js',
  'js/lib/split.js',
  'js/lib/tableModel.js',
  'js/lib/vcard.js',
  'js/lib/store.js',
  'js/lib/whatsapp.js',
  'js/ui/app.js',
  'js/ui/backupUi.js',
  'js/ui/bank.js',
  'js/ui/dinerCard.js',
  'js/ui/dishForm.js',
  'js/ui/dom.js',
  'js/ui/friends.js',
  'js/ui/history.js',
  'js/ui/meal.js',
  'js/ui/payment.js',
  'js/ui/ratesLoad.js',
  'js/ui/result.js',
  'js/ui/send.js',
  'js/ui/sheet.js',
  'js/ui/table.js',
  'js/ui/tabs.js',
  'js/ui/waOpen.js',
  'vendor/fluent/beer.png',
  'vendor/fluent/bread.png',
  'vendor/fluent/burger.png',
  'vendor/fluent/cake.png',
  'vendor/fluent/cheese.png',
  'vendor/fluent/chicken.png',
  'vendor/fluent/chocolate.png',
  'vendor/fluent/cocktail.png',
  'vendor/fluent/coffee.png',
  'vendor/fluent/cookie.png',
  'vendor/fluent/curry.png',
  'vendor/fluent/custard.png',
  'vendor/fluent/donut.png',
  'vendor/fluent/dumpling.png',
  'vendor/fluent/egg.png',
  'vendor/fluent/falafel.png',
  'vendor/fluent/fish.png',
  'vendor/fluent/fries.png',
  'vendor/fluent/fruit.png',
  'vendor/fluent/hotdog.png',
  'vendor/fluent/icecream.png',
  'vendor/fluent/juice.png',
  'vendor/fluent/pancake.png',
  'vendor/fluent/pasta.png',
  'vendor/fluent/pie.png',
  'vendor/fluent/pizza.png',
  'vendor/fluent/plate.png',
  'vendor/fluent/rice.png',
  'vendor/fluent/salad.png',
  'vendor/fluent/sandwich.png',
  'vendor/fluent/shrimp.png',
  'vendor/fluent/soda.png',
  'vendor/fluent/soup.png',
  'vendor/fluent/steak.png',
  'vendor/fluent/sushi.png',
  'vendor/fluent/taco.png',
  'vendor/fluent/tea.png',
  'vendor/fluent/water.png',
  'vendor/fluent/wine.png',
  'vendor/rubik/hebrew-400-normal.woff2',
  'vendor/rubik/hebrew-500-normal.woff2',
  'vendor/rubik/latin-400-normal.woff2',
  'vendor/rubik/latin-500-normal.woff2',
];

self.addEventListener('install', (event) => {
  // No automatic skipWaiting: a new version waits until the page asks, so it never reloads mid-typing.
  // cache: 'reload' bypasses the browser HTTP cache so an update never precaches stale files.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.map((p) => new Request(p, { cache: 'reload' })))));
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('split-bill-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// A contact shared from the phone's Contacts app (manifest share_target) arrives as a POST.
// Park it in its own cache (not named split-bill-*, so activate never deletes it) and open the friends screen.
const SHARE_INBOX = 'shared-contact-inbox';
const SHARE_KEY = 'shared-contact';

async function receiveShare(req) {
  const form = await req.formData();
  const files = [];
  for (const f of form.getAll('contact')) if (typeof f !== 'string') files.push(await f.text());
  const payload = { files, title: String(form.get('title') ?? ''), text: String(form.get('text') ?? ''), at: Date.now() };
  const inbox = await caches.open(SHARE_INBOX);
  await inbox.put(SHARE_KEY, new Response(JSON.stringify(payload), { headers: { 'Content-Type': 'application/json' } }));
  return Response.redirect(new URL('./#friends/shared', self.registration.scope).href, 303);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method === 'POST' && url.origin === self.location.origin && url.pathname.endsWith('/share-contact')) {
    event.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== 'GET') return;

  if (url.hostname === 'open.er-api.com') {
    // Exchange rates: network first, fall back to the last cached response when offline.
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req)),
    );
    return;
  }

  // Any other cross-origin request is not ours to handle.
  if (url.origin !== self.location.origin) return;

  // App files: cache first.
  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).catch(() => (req.mode === 'navigate' ? caches.match('index.html') : undefined))),
  );
});
