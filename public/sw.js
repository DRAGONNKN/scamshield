/* ScamShield service worker: caches the app shell so Offline Shield works with no internet.
   API calls are never cached (they may contain personal content). */
const CACHE = "scamshield-v4";
const SHELL = [
  "/",
  "/css/styles.css",
  "/js/app.js",
  "/js/ui/dom.js",
  "/js/ui/preferences.js",
  "/js/ui/tabs.js",
  "/js/ui/check-form.js",
  "/js/ui/live-panel.js",
  "/js/ui/guardian-panel.js",
  "/js/ui/network.js",
  "/js/api.js",
  "/js/audio.js",
  "/js/family.js",
  "/js/live.js",
  "/js/result-view.js",
  "/js/rules.js",
  "/js/verdict.js",
  "/manifest.webmanifest",
  "/icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // Web Share Target: move the shared text into a URL fragment, which is never sent to the server.
  if (event.request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(
      (async () => {
        const data = await event.request.formData();
        const text = ["title", "text", "url"].map((k) => data.get(k)).filter(Boolean).join(" ");
        return Response.redirect(`/#shared=${encodeURIComponent(String(text).slice(0, 5000))}`, 303);
      })(),
    );
    return;
  }
  if (event.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) {
    return;
  }
  // Network first (fresh code when online), cache fallback (works offline).
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request).then((hit) => hit || caches.match("/"))),
  );
});
