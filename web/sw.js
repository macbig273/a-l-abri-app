// Fait tourner l'app installée sans le site : l'app et le fond de carte déjà vu restent sur l'appareil.
// Rues, relief et masques sont dans IndexedDB (store.js), pas ici.
importScripts("shell.js"); // définit SHELL

const APP = "app-1", MAP = "map-1", MAP_LIMIT = 1500; // tuiles de fond gardées, les plus anciennes partent d'abord

self.addEventListener("install", (ev) => {
  ev.waitUntil(caches.open(APP).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (ev) => {
  ev.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k !== APP && k !== MAP).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

/** Réseau d'abord, pour rester à jour ; copie locale s'il manque ou traîne. */
async function appFile(request) {
  const cache = await caches.open(APP);
  const fresh = fetch(request).then((r) => { if (r.ok) cache.put(request, r.clone()); return r; });
  fresh.catch(() => {});
  const late = new Promise((_, ko) => setTimeout(ko, 3000));
  try { return await Promise.race([fresh, late]); } catch { return (await cache.match(request, { ignoreSearch: true })) ?? fresh; }
}
/** Copie locale d'abord : le fond de carte change peu. */
async function mapFile(request) {
  const cache = await caches.open(MAP), saved = await cache.match(request);
  if (saved) return saved;
  const r = await fetch(request);
  if (r.ok) {
    await cache.put(request, r.clone());
    if (Math.random() < 0.02) {
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - MAP_LIMIT)).map((k) => cache.delete(k)));
    }
  }
  return r;
}
/** Style et catalogue : réseau d'abord, ils désignent la version courante des tuiles. */
async function mapIndex(request) {
  const cache = await caches.open(MAP);
  try {
    const r = await fetch(request);
    if (r.ok) await cache.put(request, r.clone());
    return r;
  } catch (e) {
    const saved = await cache.match(request);
    if (saved) return saved;
    throw e;
  }
}
self.addEventListener("fetch", (ev) => {
  const { request } = ev, url = new URL(request.url);
  if (request.method !== "GET") return;
  if (url.origin === location.origin) ev.respondWith(appFile(request));
  else if (url.hostname === "tiles.openfreemap.org") ev.respondWith(/\.(pbf|png|json)$/.test(url.pathname) && !/\/styles\//.test(url.pathname) ? mapFile(request) : mapIndex(request));
});
