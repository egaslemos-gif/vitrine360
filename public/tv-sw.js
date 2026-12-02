var TV_SHELL_CACHE = "v360-tv-shell-v059";
var TV_MEDIA_CACHE = "v360-tv-media-v1";
var TV_SHELL_FILES = [
  "/tv.html",
  "/tv.js?v=059",
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(TV_SHELL_CACHE)
      .then(function (cache) { return cache.addAll(TV_SHELL_FILES); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key === TV_MEDIA_CACHE) return null;
        if (key.indexOf("v360-tv-shell-") === 0 && key !== TV_SHELL_CACHE) {
          return caches.delete(key);
        }
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function buildRangeResponse(fullResponse, rangeHeader) {
  return fullResponse.arrayBuffer().then(function (buf) {
    var total = buf.byteLength;
    var match = /bytes=(\d*)-(\d*)/.exec(rangeHeader || "");
    if (!match) {
      return new Response(buf, {
        status: 200,
        headers: fullResponse.headers,
      });
    }
    var start = match[1] ? parseInt(match[1], 10) : 0;
    var end = match[2] ? parseInt(match[2], 10) : total - 1;
    if (isNaN(start)) start = 0;
    if (isNaN(end) || end >= total) end = total - 1;
    if (start > end || start >= total) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": "bytes */" + total },
      });
    }
    var sliced = buf.slice(start, end + 1);
    var headers = new Headers(fullResponse.headers);
    headers.set("Content-Range", "bytes " + start + "-" + end + "/" + total);
    headers.set("Content-Length", String(sliced.byteLength));
    headers.set("Accept-Ranges", "bytes");
    return new Response(sliced, {
      status: 206,
      statusText: "Partial Content",
      headers: headers,
    });
  });
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then(function (response) {
          var copy = response.clone();
          caches.open(TV_SHELL_CACHE).then(function (cache) {
            cache.put("/tv.html", copy);
          });
          return response;
        })
        .catch(function () {
          return caches.match("/tv.html");
        })
    );
    return;
  }

  var pathname = "";
  try {
    pathname = new URL(req.url).pathname;
  } catch (e) {
    return;
  }

  if (pathname === "/tv.js") {
    event.respondWith(
      fetch(req)
        .then(function (response) {
          if (response && response.ok) {
            var copy = response.clone();
            caches.open(TV_SHELL_CACHE).then(function (cache) {
              cache.put(req, copy);
              cache.put("/tv.js?v=059", copy.clone());
            });
          }
          return response;
        })
        .catch(function () {
          return caches.match(req).then(function (cached) {
            return cached || caches.match("/tv.js?v=059");
          });
        })
    );
    return;
  }

  // Serve cached Smart TV media offline with HTTP 206 Range support for MP4 videos
  if (pathname.indexOf("/api/media/") === 0 || pathname.indexOf("/uploads/") === 0) {
    event.respondWith(
      caches.open(TV_MEDIA_CACHE).then(function (cache) {
        return cache.match(req.url).then(function (cached) {
          if (cached) {
            var rangeHeader = req.headers.get("range");
            if (rangeHeader) {
              return buildRangeResponse(cached.clone(), rangeHeader);
            }
            return cached;
          }
          return fetch(req);
        });
      })
    );
  }
});
