// Keeps the list page itself on the phone. The items are kept separately, in localStorage.
const CACHE = "muli-1";
const PAGE = "/l";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));

// The page tells us which files it loaded before this worker was running.
self.addEventListener("message", (e) => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await Promise.allSettled(e.data.map((url) => cache.add(url)));
})()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) e.respondWith(cacheFirst(e.request)); // names change with content
  else if (e.request.mode === "navigate" && url.pathname === PAGE) e.respondWith(networkFirst(e));
});

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const fresh = await fetch(request);
  if (fresh.ok) await cache.put(request, fresh.clone());
  return fresh;
}

async function networkFirst(e) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(PAGE);
  const network = fetch(e.request).then(async (r) => {
    if (r.ok) await cache.put(PAGE, r.clone());
    return r;
  });
  if (!saved) return network;
  e.waitUntil(network.catch(() => {}));
  // Weak reception is worse than none: after 3 seconds, open the saved page.
  const slow = new Promise((done) => setTimeout(done, 3000, saved));
  return Promise.race([network.then((r) => (r.ok ? r : saved), () => saved), slow]);
}
