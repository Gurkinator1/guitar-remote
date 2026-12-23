// One cache per version, filled completely or not at all. See README, "Releasing".
const VERSION = "d6c009800fd1";
const FILES = [
  "index.html", "style.css", "main.js", "connection.js", "link.js", "osc.js", "pads.js",
  "settings.js", "tilt.js", "tilt-stream.js", "update.js", "manifest.webmanifest",
  "icon.svg", "icon-192.png", "icon-512.png", "icon-maskable-512.png",
];
const PREFIX = "guitar-remote-"; // other sites share this origin's caches
const CACHE = PREFIX + VERSION;

async function fill() {
  const cache = await caches.open(CACHE);
  try {
    await Promise.all(FILES.map(async (file) => {
      // Past the browser's HTTP cache, and past the host's by its new address.
      const response = await fetch(`${file}?v=${VERSION}`, { cache: "reload" });
      if (!response.ok) throw new Error(`${file}: ${response.status}`);
      const { status, headers } = response;
      await cache.put(file, new Response(await response.blob(), { status, headers }));
    }));
  } catch (error) {
    await caches.delete(CACHE);
    throw error;
  }
}

self.addEventListener("install", (event) => event.waitUntil(fill()));

self.addEventListener("activate", (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) {
    if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
  }
})()));

self.addEventListener("message", (event) => {
  if (event.data === "activate") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  // Only the path is looked at: the part after # holds the secret.
  const { origin, pathname } = new URL(request.url);
  const address = origin + pathname;
  const { scope } = self.registration;
  if (!address.startsWith(scope)) return;
  let file = address.slice(scope.length);
  if (request.mode === "navigate" && file === "") file = "index.html";
  if (!FILES.includes(file)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(file)) ?? fetch(request);
  })());
});
