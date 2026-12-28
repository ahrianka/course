// Застосунок на телефоні. Код сторінок навмисно не кешуємо: учень завжди має свіжу версію.
// Єдине, що лежить у пам'яті, це сторінка «немає інтернету».
'use strict';
const STORE = 'offline-1', KEY = 'offline';
self.addEventListener('install', ev => ev.waitUntil((async () => {
  const r = await fetch('offline.html', { cache: 'no-store' });
  if (!r.ok) throw new Error('offline ' + r.status);
  // Хостинг переспрямовує .html, а відповідь після переспрямування браузер не прийме за сторінку. Тому зберігаємо лише вміст.
  await (await caches.open(STORE)).put(KEY, new Response(await r.text(), { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  await self.skipWaiting();
})()));
self.addEventListener('activate', ev => ev.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== STORE) await caches.delete(k);
  if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
  await self.clients.claim();
})()));
self.addEventListener('fetch', ev => {
  if (ev.request.mode !== 'navigate') return;
  ev.respondWith((async () => {
    try { return await ev.preloadResponse || await fetch(ev.request); }
    catch (e) { return await caches.match(KEY) || Response.error(); }
  })());
});
