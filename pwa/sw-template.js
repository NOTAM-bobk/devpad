/* DevPad service worker. Generated from pwa/sw-template.js by vite.config.ts. */
const VERSION = "__BUILD_ID__";
const PRECACHE = __PRECACHE__;

const SHELL_CACHE = `devpad-shell-${VERSION}`;
const ASSET_CACHE = `devpad-assets-${VERSION}`;
const FILE_CACHE = "devpad-files-v1";
const KEEP = new Set([SHELL_CACHE, ASSET_CACHE, FILE_CACHE]);
const FILE_PATTERN = /^\/api\/resources\/[^/]+\/file$/;

/**
 * Turn a fetched response into a plain one for caching. Static hosts often
 * answer `/index.html` with a redirect to `/` (browsers reject a redirected
 * response when it is later served to a navigation from a cache), and shared
 * proxies may add `Vary: Origin` (which hides a cached asset from module-script
 * or stylesheet requests that carry different headers).
 */
async function plainResponse(response) {
  const body = await response.blob();
  const headers = new Headers(response.headers);
  headers.delete("content-encoding");
  headers.delete("content-length");
  headers.delete("vary");
  return new Response(body, { status: 200, statusText: "OK", headers });
}

async function fetchFresh(url, attempts = 3) {
  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(new Request(url, { cache: "reload" }));
      if (response.ok) return response;
      lastError = new Error(`${url} answered ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    if (attempt < attempts - 1) await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
  }
  throw lastError instanceof Error ? lastError : new Error(`Could not precache ${url}`);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL_CACHE);
      const assets = await caches.open(ASSET_CACHE);
      // Cache everything before activating. If any entry still fails after
      // retries, the install fails and the previous working version stays in
      // charge; the browser retries the update on a later visit.
      let cursor = 0;
      const worker = async () => {
        for (;;) {
          const entry = PRECACHE[cursor];
          cursor += 1;
          if (!entry) return;
          const response = await plainResponse(await fetchFresh(entry.url));
          if (entry.kind === "shell") await shell.put(entry.url, response);
          else await assets.put(entry.url, response);
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("devpad-") && !KEEP.has(key))
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Stored files: cached copy first so previews and downloads work offline.
  if (FILE_PATTERN.test(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(FILE_CACHE);
        const key = new Request(`${url.origin}${url.pathname}`);
        const cached = await cache.match(key, { ignoreVary: true });
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (response.ok) await cache.put(key, response.clone());
          return response;
        } catch {
          return new Response("This file is not saved on this device yet. Connect once to cache it for offline use.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
      })(),
    );
    return;
  }

  // All other API traffic is handled by the app's local-first data layer.
  if (url.pathname.startsWith("/api/")) return;
  // Never serve a stale service worker script from the asset cache.
  if (url.pathname === "/sw.js") return;

  // App pages: network first, then the cached app shell for any route.
  // The network HTML is never written into this version's shell cache: a new
  // build's HTML can reference hashed assets that only the next service worker
  // precaches. Each version's install step caches its own matching index.html.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          return await fetch(request);
        } catch {
          const shell = await caches.open(SHELL_CACHE);
          const fallback =
            (await shell.match("/", { ignoreVary: true })) || (await shell.match("/index.html", { ignoreVary: true }));
          if (fallback) return plainResponse(fallback);
          return new Response("DevPad is offline and the app shell is not cached yet. Connect once to finish setup.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
      })(),
    );
    return;
  }

  // Static assets (scripts, styles, fonts, icons): cache first.
  event.respondWith(
    (async () => {
      const assetCache = await caches.open(ASSET_CACHE);
      const cached = await assetCache.match(request, { ignoreSearch: true, ignoreVary: true });
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok) await assetCache.put(request, response.clone());
        return response;
      } catch {
        return new Response("", { status: 504, statusText: "Offline" });
      }
    })(),
  );
});
