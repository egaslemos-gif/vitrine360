/* VitrineDisplay 360 Passive Player — Service Worker v14
 * - Media Cache API (`vitrine-media-cache-v1`) with local HTTP Range (206 Partial Content)
 *   for offline-first MP4/image playback on Android TV Boxes (USB expanded storage) & Smart TVs.
 * - Preserves `vitrine-media-cache-v1` across SW upgrades (never wipes downloaded media on deploy).
 * - Cold offline start serves static offline boot (no Next hydration).
 */
const SHELL_CACHE = "vitrine360-shell-v14";
const RUNTIME_CACHE = "vitrine360-runtime-v14";
const MEDIA_CACHE = "vitrine-media-cache-v1";
const MEDIA_CACHE_PREFIX = "/v360-media-cache/";

const PRECACHE = [
  "/player",
  "/player-manifest.webmanifest",
  "/sw.js",
  "/v360-offline.html",
  "/v360-offline-boot.js",
  "/player-smarttv.html",
  "/player-smarttv.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.all(
        PRECACHE.map(async (path) => {
          try {
            await cache.add(path);
          } catch (err) {
            console.warn("[v360-sw] precache failed", path, err);
          }
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (k) =>
                k !== SHELL_CACHE &&
                k !== RUNTIME_CACHE &&
                k !== MEDIA_CACHE,
            )
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isApi(url) {
  return url.pathname.startsWith("/api/");
}

function isNextAsset(url) {
  return url.pathname.startsWith("/_next/");
}

function isCachedMediaRoute(url) {
  return url.pathname.startsWith(MEDIA_CACHE_PREFIX);
}

/**
 * Serve cached media blobs with full RFC 9110 HTTP Range support (206 Partial Content)
 * so <video> elements on Android TV Boxes & Smart TVs can seek/stream offline without
 * loading entire MP4 files into RAM via blob: URLs.
 */
async function serveCachedMedia(request, pathname) {
  const cache = await caches.open(MEDIA_CACHE);
  const cached = await cache.match(pathname);
  if (!cached) {
    return new Response("Cached media not found", { status: 404 });
  }

  const contentType =
    cached.headers.get("Content-Type") || "application/octet-stream";
  const rangeHeader = request.headers.get("range");

  if (!rangeHeader) {
    const headers = new Headers(cached.headers);
    headers.set("Accept-Ranges", "bytes");
    headers.set("Content-Type", contentType);
    return new Response(cached.body, {
      status: 200,
      statusText: "OK",
      headers,
    });
  }

  const blob = await cached.blob();
  const total = blob.size;
  const match = /bytes=(\d*)-(\d*)/i.exec(rangeHeader);
  if (!match || total === 0) {
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${total}` },
    });
  }

  let start = match[1] ? Number.parseInt(match[1], 10) : 0;
  let end = match[2] ? Number.parseInt(match[2], 10) : total - 1;

  if (!match[1] && match[2]) {
    const suffixLen = Number.parseInt(match[2], 10);
    start = Math.max(0, total - suffixLen);
    end = total - 1;
  }

  if (Number.isNaN(start) || Number.isNaN(end) || start >= total || start > end) {
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${total}` },
    });
  }

  end = Math.min(end, total - 1);
  const sliced = blob.slice(start, end + 1, contentType);
  return new Response(sliced, {
    status: 206,
    statusText: "Partial Content",
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(sliced.size),
      "Content-Range": `bytes ${start}-${end}/${total}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch (e) {
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (isCachedMediaRoute(url)) {
    event.respondWith(serveCachedMedia(request, url.pathname));
    return;
  }

  if (isApi(url)) return;

  if (isNextAsset(url)) {
    event.respondWith(networkFirst(request, RUNTIME_CACHE));
    return;
  }

  if (
    request.mode === "navigate" ||
    url.pathname === "/player" ||
    url.pathname.startsWith("/player/")
  ) {
    event.respondWith(navigatePlayer(request));
    return;
  }

  if (
    url.pathname === "/v360-offline.html" ||
    url.pathname === "/v360-offline-boot.js"
  ) {
    event.respondWith(cacheFirst(request, SHELL_CACHE));
    return;
  }

  event.respondWith(networkFirst(request, RUNTIME_CACHE));
});

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(cacheName);
      await cache.put(request, response.clone());
    }
    return response;
  } catch (e) {
    return new Response("Offline", { status: 503, statusText: "Offline" });
  }
}

async function networkFirst(request, cacheName) {
  const cached = await caches.match(request);
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(cacheName);
      await cache.put(request, response.clone());
    }
    return response;
  } catch (e) {
    if (cached) return cached;
    return new Response("Offline", { status: 503, statusText: "Offline" });
  }
}

async function navigatePlayer(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(SHELL_CACHE);
      await cache.put("/player", response.clone());
      await cache.put(request, response.clone());
    }
    return response;
  } catch (e) {
    const offline = await caches.match("/v360-offline.html");
    if (offline) return offline;
    const shell = await caches.match("/player");
    if (shell) return shell;
    return new Response(
      "<!doctype html><meta charset=utf-8><body style='background:#070b14;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif'>VitrineDisplay 360 offline</body>",
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }
}
