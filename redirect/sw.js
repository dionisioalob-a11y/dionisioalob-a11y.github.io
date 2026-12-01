// The app moved to https://tindahan-ph-app.web.app/. This service worker replaces the old one on
// dionisioalob-a11y.github.io: it deletes the cached app, unregisters itself and reloads open tabs,
// which then get the redirect page instead of the old cached app.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) await caches.delete(k);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({type: 'window'})) c.navigate(c.url);
})()));
