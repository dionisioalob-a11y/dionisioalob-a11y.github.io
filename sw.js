// Tindahan offline support: keeps the app files on the phone so it opens without internet.
const CACHE = 'tindahan-v4';
// Must match the firebase-*-compat.js <script src> versions in index.html.
const SDK = ['app', 'auth', 'firestore', 'app-check'].map(n => `https://www.gstatic.com/firebasejs/13.4.0/firebase-${n}-compat.js`);
const FILES = ['./', './index.html', './privacy.html', './manifest.json', './icon-192.png', './icon-512.png', './icon-maskable-512.png', ...SDK];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin){
    // App files: open the saved copy right away (no waiting on weak signal), and fetch an update
    // in the background for next time. Only a first visit waits for the network.
    // Page loads (incl. email sign-in links with unique ?oobCode=…) share one cached copy of the app.
    const key = req.mode === 'navigate' ? './index.html' : req;
    const update = fetch(req).then(res => { if (res.ok){ const copy = res.clone(); caches.open(CACHE).then(c => c.put(key, copy)); } return res; });
    e.waitUntil(update.catch(() => {}));
    e.respondWith(caches.match(key).then(r => r || update.catch(() => caches.match('./index.html'))));
  } else if (url.hostname.endsWith('fonts.googleapis.com') || url.hostname.endsWith('fonts.gstatic.com') || url.href.startsWith('https://www.gstatic.com/firebasejs/')){
    // Fonts and Firebase SDK: saved after the first load.
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => { if (res.ok || res.type === 'opaque'){ const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; })));
  }
});
