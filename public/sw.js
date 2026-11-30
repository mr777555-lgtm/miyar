/* مِعْيار — عامل خدمي مخصّص للواجهة دون اتصال.
 * قواعد صارمة: لا تخزين لردود API أو صفحات تحتوي جلسة/بيانات حساسة.
 */
const CACHE = "miyar-shell-v3";
const SHELL = ["/offline.html", "/icons/favicon.ico", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png"];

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
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // API/صفحات التطبيق/NEXT_DATA: لا تُخزّن أبداً — قد تحتوي هوية أو بيانات شركة.
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/_next/data/") ||
    url.pathname.includes("/_next/image") ||
    url.pathname.startsWith("/pump/") ||
    url.pathname.startsWith("/static/") ||
    url.pathname.startsWith("/_stcore/")
  ) {
    return;
  }

  // الأصول الثابتة للواجهة فقط: network-first ثم تخزين مؤقت.
  if (url.pathname.startsWith("/_next/static/") || SHELL.includes(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match("/offline.html"))),
    );
    return;
  }

  // أي صفحة HTML أخرى: network-first بدون تخزين → عند انقطاع الشبكة نعرض offline.html.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() => caches.match("/offline.html")),
    );
  }
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

// Background Sync يُحرّك الطابور داخل نافذة التطبيق؛ العامل لا يلمس الجلسة ولا ردود API.
self.addEventListener("sync", (event) => {
  if (event.tag !== "miyaar-queue-sync") return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          client.postMessage({ type: "miyaar:sync-queue" });
        }
      }),
  );
});
