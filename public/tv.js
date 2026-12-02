/**
 * Vanilla Smart TV player — full slideshow + pairing.
 * No React, no IndexedDB, no Service Worker — ES5 safe.
 * v0.1.9: Preserves media aspect ratio without cropping.
 */
(function () {
  var LS_KEY = "v360-player-config";
  var VERSION = "0.1.28-smarttv-static";
  var root = document.getElementById("root");
  var claimTimer = null;
  var bootSec = 0;
  var bootTick = null;
  var PAIR_CLIENT_ID_KEY = "v360-pairing-client-id";
  var PAIR_SECRET_KEY = "v360-pairing-secret";

  function randomPairingValue(prefix) {
    return (
      prefix +
      "-" +
      Date.now() +
      "-" +
      Math.random().toString(36).slice(2) +
      Math.random().toString(36).slice(2)
    );
  }

  function getPairingIdentity() {
    var clientId = null;
    var pairingSecret = null;
    try {
      clientId = localStorage.getItem(PAIR_CLIENT_ID_KEY);
      pairingSecret = localStorage.getItem(PAIR_SECRET_KEY);
    } catch (e) {
      /* continue with an ephemeral identity */
    }
    clientId = clientId || randomPairingValue("tv");
    pairingSecret = pairingSecret || randomPairingValue("pair");
    try {
      localStorage.setItem(PAIR_CLIENT_ID_KEY, clientId);
      localStorage.setItem(PAIR_SECRET_KEY, pairingSecret);
    } catch (e) {
      /* storage may be unavailable */
    }
    return { clientId: clientId, pairingSecret: pairingSecret };
  }

  /* ── persisted config ────────────────────────────────── */

  function readConfig() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function writeConfig(cfg) {
    try {
      if (!cfg) localStorage.removeItem(LS_KEY);
      else localStorage.setItem(LS_KEY, JSON.stringify(cfg));
    } catch (e) {
      /* ignore */
    }
  }

  /* ── DOM helpers ─────────────────────────────────────── */

  function setHtml(html) {
    root.innerHTML = html;
  }

  function showBoot(hint) {
    setHtml(
      '<p class="muted" style="font-size:28px;margin:0">' +
        (hint || "A iniciar…") +
        '</p><p id="boot-ver" class="muted" style="font-size:14px;margin-top:16px">' +
        bootSec +
        "s · v" +
        VERSION +
        "</p>"
    );
  }

  function showError(msg) {
    if (bootTick) clearInterval(bootTick);
    setHtml(
      '<p style="font-size:28px;margin:0">Não foi possível iniciar</p>' +
        '<p class="muted" style="font-size:16px;margin-top:16px;max-width:480px">' +
        msg +
        "</p>" +
        '<p class="muted" style="font-size:14px;margin-top:12px">Limpe a cache do browser e abra de novo.</p>' +
        '<button type="button" id="retry">Tentar novamente</button>'
    );
    var btn = document.getElementById("retry");
    if (btn) btn.onclick = function () { location.reload(); };
  }

  var pairingClockTimer = null;
  var claimInFlight = false;

  function showPairing(code, expiresAt) {
    if (bootTick) clearInterval(bootTick);
    if (pairingClockTimer) clearInterval(pairingClockTimer);
    
    var expiresTime = expiresAt ? new Date(expiresAt).getTime() : 0;

    function renderCode(timeLeftStr) {
    setHtml(
      '<p class="brand">Vitrine360</p>' +
        '<p class="muted" style="margin-top:16px">Código de activação</p>' +
        '<p class="code">' +
        (code || "———") +
        "</p>" +
          (timeLeftStr ? '<p style="color:#ff6b6b;margin-top:16px;font-size:18px;font-weight:bold">' + timeLeftStr + '</p>' : '') +
        '<p class="muted" style="margin-top:40px;max-width:420px;font-size:16px">' +
        "Introduza este código no Admin Console para associar este dispositivo." +
        "</p>" +
        '<p class="muted" style="margin-top:24px;font-size:12px">v' +
        VERSION +
          " · Smart TV</p>"
      );
    }
    
    renderCode("");

    if (expiresTime > 0) {
      pairingClockTimer = setInterval(function() {
        // Playback owns the screen once the device is claimed: never repaint the pairing
        // screen over it (it used to destroy <video>/<img> every second until the code expired).
        if (playState.token) {
          clearInterval(pairingClockTimer);
          pairingClockTimer = null;
          return;
        }
        var now = new Date().getTime();
        var diff = expiresTime - now;
        if (diff <= 0) {
          clearInterval(pairingClockTimer);
          renderCode("O código expirou. A recarregar...");
          setTimeout(function() { location.reload(); }, 3000);
          return;
        }
        var m = Math.floor(diff / 60000);
        var s = Math.floor((diff % 60000) / 1000);
        renderCode("Expira em " + m + ":" + (s < 10 ? "0" + s : s));
      }, 1000);
    }
  }

  /* ── Network helpers (XHR, ES5 safe) ─────────────────── */

  function handleUnauthorized() {
    writeConfig(null);
    location.reload();
  }

  function fetchJson(url, body, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error("fetch timed out after " + timeoutMs + "ms"));
      }, timeoutMs);

      var xhr = new XMLHttpRequest();
      xhr.open("POST", url, true);
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4 || done) return;
        done = true;
        clearTimeout(timer);
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText || "{}"));
          } catch (e) {
            reject(e);
          }
        } else {
          reject(new Error("HTTP " + xhr.status));
        }
      };
      xhr.onerror = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(new Error("network error"));
      };
      xhr.send(JSON.stringify(body));
    });
  }

  function fetchGet(url, token, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error("fetch timed out after " + timeoutMs + "ms"));
      }, timeoutMs);

      var xhr = new XMLHttpRequest();
      xhr.open("GET", url, true);
      if (token) xhr.setRequestHeader("Authorization", "Bearer " + token);
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4 || done) return;
        done = true;
        clearTimeout(timer);
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText || "{}"));
          } catch (e) {
            reject(e);
          }
        } else if (xhr.status === 401) {
          handleUnauthorized();
        } else {
          reject(new Error("HTTP " + xhr.status));
        }
      };
      xhr.onerror = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(new Error("network error"));
      };
      xhr.send();
    });
  }

  function fetchPostAuth(url, token, body, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error("fetch timed out after " + timeoutMs + "ms"));
      }, timeoutMs);

      var xhr = new XMLHttpRequest();
      xhr.open("POST", url, true);
      xhr.setRequestHeader("Content-Type", "application/json");
      if (token) xhr.setRequestHeader("Authorization", "Bearer " + token);
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4 || done) return;
        done = true;
        clearTimeout(timer);
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText || "{}"));
          } catch (e) {
            reject(e);
          }
        } else if (xhr.status === 401) {
          handleUnauthorized();
        } else {
          reject(new Error("HTTP " + xhr.status));
        }
      };
      xhr.onerror = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(new Error("network error"));
      };
      xhr.send(JSON.stringify(body));
    });
  }

  /* ── Pairing flow ────────────────────────────────────── */

  function startClaim(cfg) {
    if (claimTimer) clearInterval(claimTimer);
    claimTimer = setInterval(function () {
      if (claimInFlight) return;
      claimInFlight = true;
      fetchJson(
        "/api/device/bootstrap",
        {
          action: "claim",
          deviceId: cfg.deviceId,
          pairingSecret: cfg.pairingSecret,
        },
        8000
      )
        .then(function (data) {
          claimInFlight = false;
          if (data.status === "ACTIVE" && data.deviceToken) {
            var next = {
              deviceId: cfg.deviceId,
              deviceToken: data.deviceToken,
              deviceCode: data.deviceCode || null,
            };
            writeConfig(next);
            clearInterval(claimTimer);
            claimTimer = null;
            startPlayback(next);
          } else if (data.status === "ACTIVE_NO_TOKEN") {
            clearInterval(claimTimer);
            claimTimer = null;
            showError(
              "Esta TV já está associada. Feche outra aba do Player ou use o dispositivo existente no Admin; não será criado um novo código."
            );
          } else if (data.status === "FORBIDDEN") {
            clearInterval(claimTimer);
            claimTimer = null;
            showError("Pairing inválido. A limpar esta tentativa...");
            setTimeout(function () {
              writeConfig(null);
              window.location.reload();
            }, 3000);
          }
        })
        .catch(function () {
          claimInFlight = false;
          /* keep polling */
        });
    }, 2500);
  }

  function startPairing() {
    showBoot("A pedir código de activação…");
    var identity = getPairingIdentity();
    fetchJson(
      "/api/device/bootstrap",
      {
        action: "pair_start",
        clientId: identity.clientId,
        pairingSecret: identity.pairingSecret,
      },
      12000
    )
      .then(function (data) {
        if (!data.pairingSecret || !data.deviceId || !data.activationCode) {
          throw new Error("resposta incompleta do servidor");
        }
        var cfg = {
          deviceId: data.deviceId,
          deviceToken: "",
          clientId: identity.clientId,
          activationCode: data.activationCode,
          pairingSecret: data.pairingSecret,
          expiresAt: data.expiresAt,
        };
        writeConfig(cfg);
        showPairing(data.activationCode, data.expiresAt);
        startClaim(cfg);
      })
      .catch(function (e) {
        showError(
          e && e.message
            ? "Sem resposta do servidor: " + e.message
            : "Sem resposta do servidor. Verifique a rede."
        );
      });
  }

  /* ── Slideshow Engine ────────────────────────────────── */

  var playState = {
    items: [],
    index: 0,
    // -1 = no local manifest yet: guarantees the server sends the current
    // manifest on first sync even when the device manifestVersion is still 0.
    manifestVersion: -1,
    playlistId: null,
    scheduleId: null,
    isEmergency: false,
    currentSlideItem: null,
    currentSlideStartedAt: 0,
    slideTimer: null,
    heartbeatTimer: null,
    popTimer: null,
    syncTimer: null,
    onlineHandler: null,
    clockTimer: null,
    fingerprint: "",
    generation: 0,
    token: null,
    deviceId: null,
    deviceCode: null,
  };
  var MANIFEST_KEY = "v360-tv-current-manifest";
  var POP_QUEUE_KEY = "v360-tv-pop-queue";
  var POP_QUEUE_MAX = 400;
  var POP_BATCH_SIZE = 20;
  var popFlushInFlight = false;
  var MEDIA_CACHE_NAME = "v360-tv-media-v1";
  var MEDIA_DB_NAME = "v360-tv-media-v1";
  var MEDIA_DB_STORE = "assets";
  var mediaObjectUrls = {};
  var emptyManifestRecoveryAttempted = false;

  function genPopUuid() {
    var tpl = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx";
    return tpl.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      var v = c === "x" ? r : (r & 3) | 8;
      return v.toString(16);
    });
  }

  function readPopQueue() {
    try {
      var raw = localStorage.getItem(POP_QUEUE_KEY);
      if (!raw) return [];
      var arr = JSON.parse(raw);
      return arr && arr.length ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function writePopQueue(arr) {
    try {
      if (arr.length > POP_QUEUE_MAX) {
        arr = arr.slice(arr.length - POP_QUEUE_MAX);
      }
      localStorage.setItem(POP_QUEUE_KEY, JSON.stringify(arr));
    } catch (e) {
      /* storage unavailable or full */
    }
  }

  function enqueueTvPop(item, startedAtMs, status) {
    if (!item || !item.contentId || !startedAtMs) return;
    var endedMs = Date.now();
    var durationMs = Math.max(0, endedMs - startedAtMs);
    if (durationMs < 500) return;
    var ev = {
      eventUuid: genPopUuid(),
      contentId: item.contentId,
      playlistId: playState.playlistId || undefined,
      scheduleId: playState.scheduleId || undefined,
      startedAt: new Date(startedAtMs).toISOString(),
      endedAt: new Date(endedMs).toISOString(),
      durationMs: durationMs,
      status: status || "COMPLETED",
    };
    var queue = readPopQueue();
    queue.push(ev);
    writePopQueue(queue);
    if (queue.length >= POP_BATCH_SIZE) {
      flushTvPopQueue();
    }
  }

  function flushTvPopQueue() {
    if (!playState.token || popFlushInFlight) return;
    if (navigator.onLine === false) return;
    var queue = readPopQueue();
    if (!queue.length) return;
    var batch = queue.slice(0, 50);
    popFlushInFlight = true;
    fetchPostAuth(
      "/api/device/pop",
      playState.token,
      { events: batch },
      12000
    )
      .then(function (data) {
        popFlushInFlight = false;
        var acks = (data && data.acknowledgedEventUuids) || [];
        if (!acks.length) return;
        var ackMap = {};
        var i;
        for (i = 0; i < acks.length; i++) ackMap[acks[i]] = true;
        var remaining = [];
        var latest = readPopQueue();
        for (i = 0; i < latest.length; i++) {
          if (!ackMap[latest[i].eventUuid]) remaining.push(latest[i]);
        }
        writePopQueue(remaining);
      })
      .catch(function () {
        popFlushInFlight = false;
      });
  }

  function readCachedManifest() {
    try {
      var raw = localStorage.getItem(MANIFEST_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function writeCachedManifest(manifest) {
    try {
      localStorage.setItem(MANIFEST_KEY, JSON.stringify(manifest));
    } catch (e) {
      /* storage may be unavailable or full */
    }
  }

  function isSameOriginUrl(url) {
    return url && (url.charAt(0) === "/" ||
      url.indexOf(window.location.origin) === 0);
  }

  function loadAssetBlob(url) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      var xhr = new XMLHttpRequest();
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        try { xhr.abort(); } catch (e) { /* ignore */ }
        reject(new Error("asset timeout"));
      }, 8000);
      xhr.open("GET", url, true);
      if (isSameOriginUrl(url) && playState.token) {
        xhr.setRequestHeader("Authorization", "Bearer " + playState.token);
      }
      xhr.responseType = "blob";
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4 || settled) return;
        settled = true;
        clearTimeout(timer);
        if (xhr.status >= 200 && xhr.status < 300 && xhr.response) {
          resolve(xhr.response);
        } else {
          reject(new Error("asset HTTP " + xhr.status));
        }
      };
      xhr.onerror = function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error("asset network error"));
      };
      xhr.send();
    });
  }

  function openMediaDb() {
    return new Promise(function (resolve) {
      if (!window.indexedDB) {
        resolve(null);
        return;
      }
      var request;
      try {
        request = window.indexedDB.open(MEDIA_DB_NAME, 1);
      } catch (e) {
        resolve(null);
        return;
      }
      request.onupgradeneeded = function () {
        try {
          request.result.createObjectStore(MEDIA_DB_STORE, { keyPath: "id" });
        } catch (e) {
          /* store already exists */
        }
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { resolve(null); };
    });
  }

  function readStoredAsset(asset) {
    return openMediaDb().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(MEDIA_DB_STORE, "readonly");
          var request = tx.objectStore(MEDIA_DB_STORE).get(asset.id || asset.url);
          request.onsuccess = function () {
            resolve(request.result && request.result.blob ? request.result.blob : null);
          };
          request.onerror = function () { resolve(null); };
        } catch (e) {
          resolve(null);
        }
      });
    });
  }

  function storeAsset(asset, blob) {
    return openMediaDb().then(function (db) {
      if (!db || !blob) return;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(MEDIA_DB_STORE, "readwrite");
          tx.objectStore(MEDIA_DB_STORE).put({
            id: asset.id || asset.url,
            url: asset.url,
            checksum: asset.checksum || "",
            blob: blob
          });
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { resolve(); };
          tx.onabort = function () { resolve(); };
        } catch (e) {
          resolve();
        }
      });
    });
  }

  function blobObjectUrl(asset, blob) {
    if (!blob) return asset.url;
    var key = asset.id || asset.url;
    if (mediaObjectUrls[key]) return mediaObjectUrls[key];
    var objectUrl = URL.createObjectURL(blob);
    mediaObjectUrls[key] = objectUrl;
    return objectUrl;
  }

  function isVideoAsset(asset) {
    return (
      (asset.mimeType && asset.mimeType.indexOf("video/") === 0) ||
      /\.(mp4|webm|ogg|mov)(\?|$)/i.test(asset.fileName || asset.url || "")
    );
  }

  function cacheVideoAsset(asset, cacheUrl) {
    var url = asset.offlineUrl || asset.url;
    if (isSameOriginUrl(url) && playState.token) {
      url += (url.indexOf("?") === -1 ? "?" : "&") + "token=" + encodeURIComponent(playState.token);
    }
    return Promise.resolve(url);
  }

  function cacheAsset(asset) {
    if (!asset || !asset.url) return Promise.resolve(asset && asset.url);
    var assetKey = asset.id || asset.url;
    var cacheUrl = asset.offlineUrl || asset.url;
    if (mediaObjectUrls[assetKey]) return Promise.resolve(mediaObjectUrls[assetKey]);
    if (isVideoAsset(asset)) {
      return cacheVideoAsset(asset, cacheUrl).catch(function () {
        return asset.url;
      });
    }

    var cachePromise = window.caches
      ? caches.open(MEDIA_CACHE_NAME).then(function (cache) {
          return cache.match(cacheUrl).then(function (cached) {
            if (cached) return cached;
            if (!navigator.onLine) return null;
            if (typeof window.fetch === "function") {
              var fetchOptions = isSameOriginUrl(cacheUrl) && playState.token
                ? { headers: { Authorization: "Bearer " + playState.token } }
                : {};
              return window.fetch(cacheUrl, fetchOptions).then(function (response) {
                if (!response.ok) return null;
                return cache.put(cacheUrl, response.clone())
                  .then(function () { return response; })
                  .catch(function () { return response; });
              });
            }
            return loadAssetBlob(cacheUrl).then(function (blob) {
              if (typeof window.Response === "function") {
                return cache.put(cacheUrl, new window.Response(blob))
                  .then(function () {
                    return { blob: function () { return Promise.resolve(blob); } };
                  })
                  .catch(function () {
                    return { blob: function () { return Promise.resolve(blob); } };
                  });
              }
              return { blob: function () { return Promise.resolve(blob); } };
            });
          });
        })
      : Promise.resolve(null);

    var boundedCachePromise = Promise.race([
      cachePromise,
      new Promise(function (resolve) {
        setTimeout(function () { resolve(null); }, 3000);
      })
    ]);

    return readStoredAsset(asset)
      .then(function (storedBlob) {
        if (storedBlob) return blobObjectUrl(asset, storedBlob);
        return boundedCachePromise.then(function (response) {
          if (!response) return asset.url;
          return response.blob().then(function (blob) {
            return storeAsset(asset, blob).then(function () {
              return blobObjectUrl(asset, blob);
            });
          });
        });
      })
      .catch(function () {
        return asset.url;
      });
  }

  function prepareItems(items) {
    return Promise.all((items || []).map(function (item) {
      if (!item.assets || !item.assets.length) return Promise.resolve(item);
      return Promise.all(item.assets.map(function (asset) {
        return cacheAsset(asset).then(function (url) {
          return Object.assign({}, asset, { url: url, altUrl: asset.altUrl || asset.url });
        });
      })).then(function (assets) {
        return Object.assign({}, item, { assets: assets });
      });
    }));
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /** Sraf/Hisense often ignore CSS clamp()/vw — size type from viewport height in px. */
  function tvFontPx(fractionOfHeight, minPx, maxPx) {
    var h =
      window.innerHeight ||
      (document.documentElement && document.documentElement.clientHeight) ||
      720;
    var w =
      window.innerWidth ||
      (document.documentElement && document.documentElement.clientWidth) ||
      1280;
    /* Portrait / phone: height-based size overflows width — scale by the shorter axis. */
    var ref = Math.min(Number(h), Number(w) * 1.15);
    var px = Math.round(ref * Number(fractionOfHeight));
    if (!(px > 0)) px = minPx;
    if (px < minPx) px = minPx;
    if (px > maxPx) px = maxPx;
    return px;
  }

  function buildMediaUrl(item) {
    if (item.assets && item.assets.length) return item.assets[0].url;
    if (item.payload && item.payload.url) return item.payload.url;
    return null;
  }

  function assetPixelSize(item) {
    var asset = item.assets && item.assets[0];
    if (!asset) return { w: 0, h: 0 };
    return { w: Number(asset.width) || 0, h: Number(asset.height) || 0 };
  }

  /**
   * JPEG EXIF Orientation (1..8). Returns 1 when missing/unreadable.
   * Hisense Sraf often ignores EXIF — we bake orientation into pixels instead.
   */
  function readJpegExifOrientation(arrayBuffer) {
    try {
      var view = new DataView(arrayBuffer);
      if (view.byteLength < 4 || view.getUint16(0, false) !== 0xffd8) return 1;
      var offset = 2;
      var length = view.byteLength;
      while (offset + 4 <= length) {
        var marker = view.getUint16(offset, false);
        offset += 2;
        if (marker === 0xffda) break;
        if ((marker & 0xff00) !== 0xff00) break;
        if (offset + 2 > length) break;
        var size = view.getUint16(offset, false);
        if (size < 2 || offset + size > length) break;
        if (marker === 0xffe1 && size >= 14) {
          var start = offset + 2;
          if (
            view.getUint32(start, false) === 0x45786966 &&
            view.getUint16(start + 4, false) === 0x0000
          ) {
            var tiff = start + 6;
            var endian = view.getUint16(tiff, false);
            var little = endian === 0x4949;
            if (endian !== 0x4949 && endian !== 0x4d4d) {
              offset += size;
              continue;
            }
            if (view.getUint16(tiff + 2, little) !== 0x002a) {
              offset += size;
              continue;
            }
            var ifd0 = tiff + view.getUint32(tiff + 4, little);
            if (ifd0 + 2 > length) {
              offset += size;
              continue;
            }
            var entries = view.getUint16(ifd0, little);
            var i;
            for (i = 0; i < entries; i++) {
              var entry = ifd0 + 2 + i * 12;
              if (entry + 12 > length) break;
              if (view.getUint16(entry, little) === 0x0112) {
                var ori = view.getUint16(entry + 8, little);
                if (ori >= 1 && ori <= 8) return ori;
                return 1;
              }
            }
          }
        }
        offset += size;
      }
    } catch (e) {
      /* ignore */
    }
    return 1;
  }

  function orientedDisplaySize(nw, nh, orient) {
    if (orient >= 5 && orient <= 8) return { w: nh, h: nw };
    return { w: nw, h: nh };
  }

  /** Draw Image into canvas applying EXIF orientation. Caps max edge for TV RAM. */
  function bakeOrientedImage(img, orient, maxEdge) {
    var nw = img.naturalWidth || img.width || 0;
    var nh = img.naturalHeight || img.height || 0;
    if (nw < 1 || nh < 1) return null;
    var cap = maxEdge > 0 ? maxEdge : 1920;
    var edge = Math.max(nw, nh);
    var scale = edge > cap ? cap / edge : 1;
    var srcW = Math.max(1, Math.round(nw * scale));
    var srcH = Math.max(1, Math.round(nh * scale));
    var canvas = document.createElement("canvas");
    var ctx = canvas.getContext("2d");
    if (!ctx) return null;
    if (orient >= 5 && orient <= 8) {
      canvas.width = srcH;
      canvas.height = srcW;
    } else {
      canvas.width = srcW;
      canvas.height = srcH;
    }
    switch (orient) {
      case 2:
        ctx.setTransform(-1, 0, 0, 1, srcW, 0);
        break;
      case 3:
        ctx.setTransform(-1, 0, 0, -1, srcW, srcH);
        break;
      case 4:
        ctx.setTransform(1, 0, 0, -1, 0, srcH);
        break;
      case 5:
        ctx.setTransform(0, 1, 1, 0, 0, 0);
        break;
      case 6:
        ctx.setTransform(0, 1, -1, 0, srcH, 0);
        break;
      case 7:
        ctx.setTransform(0, -1, -1, 0, srcH, srcW);
        break;
      case 8:
        ctx.setTransform(0, -1, 1, 0, 0, srcW);
        break;
      default:
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        break;
    }
    try {
      ctx.drawImage(img, 0, 0, srcW, srcH);
      return {
        url: canvas.toDataURL("image/jpeg", 0.92),
        w: canvas.width,
        h: canvas.height,
      };
    } catch (e) {
      return null;
    }
  }

  function mountContainedImage(stageHtml, src, nw, nh, alt) {
    setHtml(stageHtml);
    var host = document.getElementById("root");
    if (!host) return;
    var stage = host.querySelector(".slide");
    var img = host.querySelector("img.v360-still");
    if (!stage || !img) return;
    img.alt = alt || "";
    img.onload = function () {
      // Load/decode time must not eat the slide: restart the full display time now.
      var sh = playState.shownHold;
      if (sh && sh.g === playState.generation) {
        playState.shownHold = null;
        hold(sh.d, sh.g);
      }
      var w = nw || img.naturalWidth || img.width;
      var h = nh || img.naturalHeight || img.height;
      if (!placeContained(img, w, h)) {
        img.style.cssText =
          "position:relative;max-width:100%;max-height:100%;width:auto;height:auto;" +
          "object-fit:contain;image-orientation:none";
      }
    };
    img.onerror = function () {
      /* hold() already armed */
    };
    img.src = src;
  }

  function slideDuration(item) {
    var duration = Number(item && item.durationMs);
    if (duration > 0) return duration;
    return 8000;
  }

  function isGifItem(item) {
    var asset = item && item.assets && item.assets[0];
    var mime = asset && asset.mimeType ? String(asset.mimeType) : "";
    var name = asset && asset.fileName ? String(asset.fileName) : "";
    var url = buildMediaUrl(item) || "";
    if (/image\/gif/i.test(mime)) return true;
    if (/\.gif(\?|#|$)/i.test(name)) return true;
    if (/\.gif(\?|#|$)/i.test(url)) return true;
    return false;
  }

  /**
   * Animated GIF decode can stall Sraf/Hisense so setTimeout never arms if
   * hold() runs after inserting <img src="…gif">. Always arm the timer first.
   * Prefer a static first frame (canvas) — never keep an animated GIF in the DOM.
   */
  function renderGifTitleCard(item) {
    setHtml(
      '<div class="slide ' +
        transitionClass(item.transition) +
        '" style="display:flex;flex-direction:column;align-items:center;justify-content:center;' +
        'height:100%;padding:60px;background:#0b1220;text-align:center">' +
        '<p style="font-size:14px;letter-spacing:0.4em;opacity:0.4;margin:0">VITRINE360</p>' +
        '<h1 style="font-size:clamp(2rem,5vw,3.5rem);font-weight:600;margin:32px 0 0;max-width:900px;line-height:1.2">' +
        escapeHtml(item.title || "GIF") +
        "</h1>" +
        '<p style="font-size:16px;margin-top:24px;opacity:0.55">GIF (frame estático · Smart TV)</p>' +
        "</div>"
    );
  }

  function renderImageSlide(item, generation) {
    var imgUrl = buildMediaUrl(item);
    if (!imgUrl) {
      renderNoContent();
      return;
    }
    var duration = slideDuration(item);
    // Arm advance BEFORE any decode / DOM work (safety net so a failed load never
    // freezes the playlist), then restart the full display time on first paint.
    hold(duration + 8000, generation);
    playState.shownHold = { g: generation, d: duration };

    var stageShell =
      '<div class="slide ' +
      transitionClass(item.transition) +
      '" style="position:relative;width:100%;height:100%;background:#000;overflow:hidden">' +
      '<img class="v360-still" alt="" style="opacity:0;image-orientation:none" />' +
      "</div>";

    if (!isGifItem(item)) {
      var assetMeta = assetPixelSize(item);
      var fetchUrl =
        item.assets && item.assets[0] && item.assets[0].offlineUrl
          ? String(item.assets[0].offlineUrl)
          : imgUrl;
      // Already cached locally (blob: URL) → use it directly, never re-download each cycle.
      if (String(imgUrl).indexOf("blob:") === 0) fetchUrl = imgUrl;

      function paintStill(arrayBuffer, blob) {
        if (playState.generation !== generation) return;
        var orient = 1;
        try {
          orient = readJpegExifOrientation(arrayBuffer);
        } catch (eOri) {
          orient = 1;
        }
        var blobUrl = null;
        try {
          blobUrl =
            blob && window.URL && URL.createObjectURL
              ? URL.createObjectURL(blob)
              : null;
        } catch (eBlob) {
          blobUrl = null;
        }
        if (!blobUrl) {
          // Last resort: direct URL + placeContained (no EXIF bake).
          mountContainedImage(
            stageShell,
            imgUrl,
            assetMeta.w,
            assetMeta.h,
            item.title
          );
          return;
        }
        var loader = new Image();
        loader.onload = function () {
          if (playState.generation !== generation) {
            try {
              URL.revokeObjectURL(blobUrl);
            } catch (eR) {
              /* ignore */
            }
            return;
          }
          var baked = null;
          try {
            baked = bakeOrientedImage(loader, orient, 1920);
          } catch (eBake) {
            baked = null;
          }
          try {
            URL.revokeObjectURL(blobUrl);
          } catch (eR2) {
            /* ignore */
          }
          if (baked && baked.url) {
            mountContainedImage(
              stageShell,
              baked.url,
              baked.w,
              baked.h,
              item.title
            );
            return;
          }
          // Bake failed — size box from natural pixels without CSS stretch.
          var nw = loader.naturalWidth || assetMeta.w || 0;
          var nh = loader.naturalHeight || assetMeta.h || 0;
          var disp = orientedDisplaySize(nw, nh, orient);
          mountContainedImage(
            stageShell,
            imgUrl,
            disp.w,
            disp.h,
            item.title
          );
        };
        loader.onerror = function () {
          try {
            URL.revokeObjectURL(blobUrl);
          } catch (eR3) {
            /* ignore */
          }
          if (playState.generation !== generation) return;
          mountContainedImage(
            stageShell,
            imgUrl,
            assetMeta.w,
            assetMeta.h,
            item.title
          );
        };
        loader.src = blobUrl;
      }

      loadAssetBlob(fetchUrl)
        .then(function (blob) {
          if (!blob || playState.generation !== generation) {
            mountContainedImage(
              stageShell,
              imgUrl,
              assetMeta.w,
              assetMeta.h,
              item.title
            );
            return;
          }
          if (blob.arrayBuffer) {
            return blob.arrayBuffer().then(function (buf) {
              paintStill(buf, blob);
            });
          }
          // Legacy: FileReader for ArrayBuffer
          return new Promise(function (resolve) {
            try {
              var reader = new FileReader();
              reader.onload = function () {
                paintStill(reader.result, blob);
                resolve();
              };
              reader.onerror = function () {
                mountContainedImage(
                  stageShell,
                  imgUrl,
                  assetMeta.w,
                  assetMeta.h,
                  item.title
                );
                resolve();
              };
              reader.readAsArrayBuffer(blob);
            } catch (eFr) {
              mountContainedImage(
                stageShell,
                imgUrl,
                assetMeta.w,
                assetMeta.h,
                item.title
              );
              resolve();
            }
          });
        })
        .catch(function () {
          if (playState.generation !== generation) return;
          if (fetchUrl !== imgUrl) {
            loadAssetBlob(imgUrl)
              .then(function (blob) {
                if (!blob) {
                  mountContainedImage(
                    stageShell,
                    imgUrl,
                    assetMeta.w,
                    assetMeta.h,
                    item.title
                  );
                  return;
                }
                if (blob.arrayBuffer) {
                  return blob.arrayBuffer().then(function (buf) {
                    paintStill(buf, blob);
                  });
                }
                mountContainedImage(
                  stageShell,
                  imgUrl,
                  assetMeta.w,
                  assetMeta.h,
                  item.title
                );
              })
              .catch(function () {
                mountContainedImage(
                  stageShell,
                  imgUrl,
                  assetMeta.w,
                  assetMeta.h,
                  item.title
                );
              });
            return;
          }
          mountContainedImage(
            stageShell,
            imgUrl,
            assetMeta.w,
            assetMeta.h,
            item.title
          );
        });
      return;
    }

    if (isGifItem(item)) {
      var assetMeta = assetPixelSize(item);
      mountContainedImage(stageShell, imgUrl, assetMeta.w, assetMeta.h, item.title);
      return;
    }
  }

  function playlistFingerprint(items) {
    var parts = [];
    var i;
    for (i = 0; i < items.length; i++) {
      var item = items[i];
      var asset = item.assets && item.assets[0];
      parts.push(
        [
          item.playlistItemId || "",
          item.contentId || "",
          item.type || "",
          item.durationMs || 0,
          asset ? asset.id || "" : "",
        ].join(":")
      );
    }
    return parts.join("|");
  }

  function hold(ms, generation) {
    if (playState.slideTimer) {
      clearTimeout(playState.slideTimer);
      playState.slideTimer = null;
    }
    playState.slideTimer = setTimeout(function () {
      if (playState.generation !== generation) return;
      advanceSlide();
    }, ms > 0 ? ms : 8000);
  }

  // Sraf paints object-fit:contain in a corner of a full-screen box.
  // Size the element to the contained rectangle and center that box.
  function placeContained(el, nw, nh) {
    nw = Number(nw) || 0;
    nh = Number(nh) || 0;
    if (!el || nw < 1 || nh < 1) return false;
    var stage = el.parentNode;
    var sw = stage && stage.clientWidth ? stage.clientWidth : 0;
    var sh = stage && stage.clientHeight ? stage.clientHeight : 0;
    if (sw < 2) sw = window.innerWidth || document.documentElement.clientWidth || 0;
    if (sh < 2) sh = window.innerHeight || document.documentElement.clientHeight || 0;
    if (sw < 2 || sh < 2) return false;
    var scale = Math.min(sw / nw, sh / nh);
    var w = Math.max(1, Math.round(nw * scale));
    var h = Math.max(1, Math.round(nh * scale));
    el.style.position = "absolute";
    el.style.left = Math.round((sw - w) / 2) + "px";
    el.style.top = Math.round((sh - h) / 2) + "px";
    el.style.right = "auto";
    el.style.bottom = "auto";
    el.style.width = w + "px";
    el.style.height = h + "px";
    el.style.maxWidth = "none";
    el.style.maxHeight = "none";
    el.style.margin = "0";
    el.style.opacity = "1";
    el.style.objectFit = "fill";
    el.style.imageOrientation = "none";
    el.setAttribute("width", String(w));
    el.setAttribute("height", String(h));
    return true;
  }

  function renderSlide(item, generation) {
    if (!item) {
      renderNoContent();
      return;
    }

    var type = item.type || "";

    if (type === "EXPERIENCE") {
      /* EXPERIENCE-09: Legacy must NOT execute Experience packages. */
      var expBrand = tvFontPx(0.028, 20, 36);
      var expTitle = tvFontPx(0.1, 56, 140);
      var expSub = tvFontPx(0.04, 28, 56);
      setHtml(
        '<div class="slide ' + transitionClass(item.transition) + '" style="display:flex;flex-direction:column;align-items:center;justify-content:center;' +
          'height:100%;padding:6vh 8vw;box-sizing:border-box;background:linear-gradient(160deg,#0b1220 0%,#132033 55%,#1a2740 100%);text-align:center">' +
          '<p style="font-size:' + expBrand + 'px;letter-spacing:0.35em;opacity:0.45;margin:0;font-weight:600">VITRINE360</p>' +
          '<h1 style="font-size:' + expTitle + 'px;font-weight:700;margin:' + Math.round(expTitle * 0.35) + 'px 0 0;max-width:92vw;line-height:1.15">' +
            escapeHtml(item.title || "Experience") +
          '</h1>' +
          '<p style="font-size:' + expSub + 'px;margin:' + Math.round(expSub * 0.7) + 'px 0 0;opacity:0.65">EXPERIENCE_UNSUPPORTED</p>' +
        '</div>'
      );
      hold(slideDuration(item), generation);
      return;
    }

    if (type === "IMAGE") {
      renderImageSlide(item, generation);
      return;
    }

    if (type === "VIDEO") {
      showVideo(item, true, generation);
      return;
    }

    if (type === "AUDIO") {
      showAudio(item, generation);
      return;
    }

    if (type === "CLOCK") {
      renderClock(item);
      return;
    }

    // TEXT, NOTICE, EVENT, NEWS, QR_CODE — TV-scale type (no CSS clamp — Sraf drops it)
    var payload = item.payload || {};
    var body = payload.body || payload.message || payload.description || "";
    var brandPx = tvFontPx(0.028, 12, 36);
    var titlePx = tvFontPx(0.09, 28, 160);
    var bodyPx = tvFontPx(0.045, 16, 84);
    setHtml(
      '<div class="slide ' + transitionClass(item.transition) + '" style="display:flex;flex-direction:column;align-items:center;justify-content:center;' +
        'height:100%;width:100%;padding:max(12px,4vh) max(12px,5vw);box-sizing:border-box;background:linear-gradient(160deg,#0b1220 0%,#132033 55%,#1a2740 100%);text-align:center;overflow:hidden">' +
        '<p style="font-size:' + brandPx + 'px;letter-spacing:0.2em;opacity:0.45;margin:0;font-weight:600;max-width:100%">VITRINE360</p>' +
        '<h1 style="font-size:' + titlePx + 'px;font-weight:700;margin:' + Math.round(titlePx * 0.28) + 'px 0 0;max-width:100%;width:100%;line-height:1.15;overflow-wrap:anywhere;word-break:break-word;box-sizing:border-box">' +
          escapeHtml(item.title) +
        '</h1>' +
        (body ? '<p style="font-size:' + bodyPx + 'px;margin:' + Math.round(bodyPx * 0.6) + 'px auto 0;max-width:100%;width:100%;opacity:0.88;line-height:1.35;font-weight:500;overflow-wrap:anywhere;word-break:break-word;white-space:pre-wrap;box-sizing:border-box">' +
          escapeHtml(body) + '</p>' : '') +
      '</div>'
    );
  }

  var preloadedVideo = null;

  function playVideoElement(video) {
    if (!video || !video.play) return;
    function unmute() {
      try {
        video.muted = false;
        video.removeAttribute("muted");
        video.volume = 1;
      } catch (e) { /* ignore */ }
    }
    function remuteAndPlay() {
      try {
        video.muted = true;
        video.setAttribute("muted", "");
        var again = video.play();
        if (again && again.catch) again.catch(function () {});
      } catch (e3) { /* ignore */ }
    }
    function startMuted() {
      try {
        video.muted = true;
        video.setAttribute("muted", "");
        var mutedPlay = video.play();
        if (mutedPlay && mutedPlay.then) {
          mutedPlay
            .then(function () {
              unmute();
              if (video.paused) {
                remuteAndPlay();
              } else {
                setTimeout(function () {
                  if (!video.paused && video.muted) unmute();
                }, 250);
              }
            })
            .catch(function () { /* leave paused only if muted also blocked */ });
        }
      } catch (e2) { /* ignore */ }
    }
    try {
      unmute();
      var attempt = video.play();
      if (attempt && attempt.catch) {
        attempt.catch(function () {
          startMuted();
        });
      }
    } catch (e) {
      startMuted();
    }
  }

  function stopVideoElement(video) {
    if (!video) return;
    video.onended = null;
    video.onerror = null;
    try { video.pause(); } catch (e) { /* already stopped */ }
    try {
      video.removeAttribute("src");
      video.src = "";
      if (video.load) video.load();
    } catch (e2) { /* release the TV video plane */ }
  }

  function stopAudioElement(audio) {
    if (!audio) return;
    audio.onended = null;
    audio.onerror = null;
    try { audio.pause(); } catch (e) { /* already stopped */ }
    try {
      audio.removeAttribute("src");
      audio.src = "";
      if (audio.load) audio.load();
    } catch (e2) { /* release */ }
  }

  function playAudioElement(audio) {
    if (!audio || !audio.play) return;
    function unmute() {
      try {
        audio.muted = false;
        audio.removeAttribute("muted");
        audio.volume = 1;
      } catch (e) { /* ignore */ }
    }
    function remuteAndPlay() {
      try {
        audio.muted = true;
        audio.setAttribute("muted", "");
        var again = audio.play();
        if (again && again.catch) again.catch(function () {});
      } catch (e3) { /* ignore */ }
    }
    function startMuted() {
      try {
        audio.muted = true;
        audio.setAttribute("muted", "");
        var mutedPlay = audio.play();
        if (mutedPlay && mutedPlay.then) {
          mutedPlay
            .then(function () {
              unmute();
              if (audio.paused) {
                remuteAndPlay();
              } else {
                setTimeout(function () {
                  if (!audio.paused && audio.muted) unmute();
                }, 250);
              }
            })
            .catch(function () {});
        }
      } catch (e2) { /* ignore */ }
    }
    try {
      unmute();
      var attempt = audio.play();
      if (attempt && attempt.catch) {
        attempt.catch(function () {
          startMuted();
        });
      }
    } catch (e) {
      startMuted();
    }
  }

  function preloadNextVideo() {
    /* A hidden <video> on Hisense is promoted to a fullscreen white plane
       and covers the slides. The next video is created only when it plays. */
  }

  /* ── Media diagnostics ───────────────────────────────── */

  function recordMediaError(item, reason, detail) {
    try {
      localStorage.setItem(
        "v360-tv-last-media-error",
        JSON.stringify({
          at: new Date().toISOString(),
          contentId: item && item.contentId,
          title: item && item.title,
          type: item && item.type,
          reason: reason,
          detail: String(detail || "").slice(0, 160),
          ua: String(navigator.userAgent || "").slice(0, 120)
        })
      );
    } catch (e) { void e; /* storage may be unavailable */ }
  }

  /** Visible, non-looping fallback: avoids a silent skip / hot loop when media cannot play. */
  function renderMediaProblem(item, reason, generation) {
    var subPx = tvFontPx(0.03, 14, 40);
    var titlePx = tvFontPx(0.06, 24, 90);
    setHtml(
      '<div class="slide fade-in" style="display:flex;flex-direction:column;align-items:center;justify-content:center;' +
        'height:100%;width:100%;background:linear-gradient(160deg,#0b1220 0%,#132033 55%,#1a2740 100%);text-align:center;' +
        'padding:4vh 6vw;box-sizing:border-box">' +
        '<p style="font-size:' + subPx + 'px;letter-spacing:0.25em;opacity:0.5;margin:0;font-weight:600">VITRINE360</p>' +
        '<h1 style="font-size:' + titlePx + 'px;font-weight:700;margin:' + Math.round(titlePx * 0.3) + 'px 0 0;max-width:100%;overflow-wrap:anywhere">' +
          escapeHtml((item && item.title) || "Conteúdo") +
        '</h1>' +
        '<p style="font-size:' + subPx + 'px;margin:' + Math.round(subPx * 0.8) + 'px 0 0;opacity:0.7">' +
          'Não foi possível reproduzir este conteúdo neste ecrã.' +
        '</p>' +
        '<p style="font-size:' + Math.round(subPx * 0.75) + 'px;margin:' + Math.round(subPx * 0.5) + 'px 0 0;opacity:0.4">' +
          escapeHtml(reason || "") +
        '</p>' +
      '</div>'
    );
    hold(4000, generation);
  }

  /**
   * Ordered video sources. The manifest URL may be a presigned link that expired while the
   * TV was off; the authenticated same-origin proxy (HTTP Range / 206) is the durable path.
   */
  function videoCandidates(item) {
    var asset = item.assets && item.assets[0];
    var list = [];
    function push(u) {
      if (u && list.indexOf(u) === -1) list.push(u);
    }
    push(buildMediaUrl(item));
    if (asset) {
      if (asset.offlineUrl) {
        var off = String(asset.offlineUrl);
        if (isSameOriginUrl(off) && playState.token) {
          off += (off.indexOf("?") === -1 ? "?" : "&") + "token=" + encodeURIComponent(playState.token);
        }
        push(off);
      }
      push(asset.altUrl);
    }
    return list;
  }

  function showVideo(item, replaceAll, generation) {
    var candidates = videoCandidates(item);
    if (!candidates.length) { renderNoContent(); return; }
    var host = document.getElementById("root");
    var layer = document.createElement("div");
    layer.className = "slide";
    // Legacy Sraf bug: display:none stops media pipeline. Position off-screen instead.
    layer.style.cssText = "background:#000;z-index:2;position:absolute;left:-10000px;opacity:1;display:flex;align-items:center;justify-content:center";

    var video = document.createElement("video");
    video.id = "v360-video";
    video.muted = true;
    video.setAttribute("muted", "");
    video.autoplay = true;
    video.preload = "auto";
    video.volume = 1;
    video.setAttribute("playsinline", "");
    video.setAttribute("autoplay", "");
    video.style.cssText = "width:100%;height:100%;object-fit:contain;background:#000";
    layer.appendChild(video);

    // item.durationMs: 0 = NATURAL (native "ended" decides), >0 = FIXED window set in the
    // playlist/content (loops the media until the window ends). Never mixed with video.duration.
    var duration = Number(item.durationMs);
    var revealed = false;
    var clockStarted = false;
    var naturalArmed = false;
    var failed = false;
    var candIndex = 0;
    var startedAt = 0;
    var lastProgress = 0;
    var watchdog = null;
    var SOFT_STALL_MS = 15000;   // no sign of life from the current source
    var HARD_START_MS = 60000;   // absolute cap per source

    function nowMs() { return new Date().getTime(); }
    function stopWatchdog() {
      if (watchdog) { clearInterval(watchdog); watchdog = null; }
    }
    function bump() { lastProgress = nowMs(); }

    function armClock() {
      if (clockStarted || playState.generation !== generation) return;
      clockStarted = true;
      if (duration > 0) {
        video.onended = function () {
          if (playState.generation !== generation) return;
          try {
            video.currentTime = 0;
            playVideoElement(video);
          } catch (e) { /* keep the slide until the configured time */ }
        };
        hold(duration, generation);
        return;
      }
      video.onended = function () {
        if (playState.generation !== generation) return;
        advanceSlide();
      };
      video.onerror = function () {
        hold(2000, generation);
      };
      // Safety net in case "ended" never fires: natural duration + margin, armed once.
      function naturalHold() {
        if (naturalArmed || playState.generation !== generation) return;
        var seconds = Number(video.duration);
        if (seconds && isFinite(seconds) && seconds > 0.2) {
          naturalArmed = true;
          hold(Math.round(seconds * 1000) + 1500, generation);
        }
      }
      naturalHold();
      video.addEventListener("loadedmetadata", naturalHold);
      video.addEventListener("durationchange", naturalHold);
    }

    function reveal() {
      if (revealed || failed || playState.generation !== generation) return;
      revealed = true;
      stopWatchdog();
      layer.style.left = "0px";
      if (!replaceAll) {
        var slides = host.getElementsByClassName("slide");
        var i;
        for (i = slides.length - 1; i >= 0; i--) {
          if (slides[i] !== layer) host.removeChild(slides[i]);
        }
      }
      armClock();
    }

    function loadCandidate() {
      startedAt = nowMs();
      lastProgress = startedAt;
      try { video.pause(); } catch (e0) { void e0; }
      video.src = candidates[candIndex];
      try { video.load(); } catch (e) { /* ignore */ }
      playVideoElement(video);
    }

    function fail(reason, detail) {
      if (failed || revealed || playState.generation !== generation) return;
      if (candIndex + 1 < candidates.length) {
        candIndex += 1;
        loadCandidate();
        return;
      }
      failed = true;
      stopWatchdog();
      recordMediaError(item, reason, detail);
      stopVideoElement(video);
      if (layer.parentNode) layer.parentNode.removeChild(layer);
      renderMediaProblem(item, reason, generation);
    }

    if (replaceAll) setHtml("");
    host.appendChild(layer);

    video.addEventListener("playing", reveal);
    video.addEventListener("timeupdate", function () {
      if (video.currentTime > 0) reveal();
    });
    var aliveEvents = ["progress", "loadedmetadata", "loadeddata", "durationchange", "canplay"];
    var ev;
    for (ev = 0; ev < aliveEvents.length; ev++) video.addEventListener(aliveEvents[ev], bump);
    video.addEventListener("error", function () {
      if (revealed || failed || playState.generation !== generation) return;
      var code = video.error && video.error.code ? video.error.code : 0;
      fail("MEDIA_ERR_" + code, candidates[candIndex]);
    });

    watchdog = setInterval(function () {
      if (revealed || failed || playState.generation !== generation) {
        stopWatchdog();
        return;
      }
      var t = nowMs();
      if (t - startedAt > HARD_START_MS || t - lastProgress > SOFT_STALL_MS) {
        fail("TIMEOUT", candidates[candIndex]);
      }
    }, 1000);

    loadCandidate();
  }

  function showAudio(item, generation) {
    var audUrl = buildMediaUrl(item);
    if (!audUrl) { renderNoContent(); return; }
    var brandPx = tvFontPx(0.028, 12, 36);
    var titlePx = tvFontPx(0.08, 28, 120);
    setHtml(
      '<div class="slide ' + transitionClass(item.transition) + '" style="display:flex;flex-direction:column;align-items:center;justify-content:center;' +
        'height:100%;width:100%;padding:max(12px,4vh) max(12px,5vw);box-sizing:border-box;background:linear-gradient(160deg,#0b1220 0%,#132033 55%,#1a2740 100%);text-align:center">' +
        '<p style="font-size:' + brandPx + 'px;letter-spacing:0.2em;opacity:0.45;margin:0;font-weight:600">VITRINE360 · AUDIO</p>' +
        '<h1 style="font-size:' + titlePx + 'px;font-weight:700;margin:' + Math.round(titlePx * 0.28) + 'px 0 0;max-width:100%;line-height:1.15;overflow-wrap:anywhere">' +
          escapeHtml(item.title) +
        '</h1>' +
        '<audio id="v360-audio" autoplay preload="auto" style="width:min(92%,480px);margin-top:28px"></audio>' +
      '</div>'
    );
    var audio = document.getElementById("v360-audio");
    if (!audio) {
      hold(2000, generation);
      return;
    }
    var duration = Number(item.durationMs);
    audio.src = audUrl;
    audio.muted = false;
    audio.volume = 1;

    if (duration > 0) {
      audio.onended = function () {
        if (playState.generation !== generation) return;
        try {
          audio.currentTime = 0;
          playAudioElement(audio);
        } catch (e) { /* keep until hold */ }
      };
      hold(duration, generation);
    } else {
      audio.onended = function () {
        if (playState.generation !== generation) return;
        advanceSlide();
      };
      audio.onerror = function () {
        hold(2000, generation);
      };
      audio.addEventListener("loadedmetadata", function () {
        var seconds = Number(audio.duration);
        if (seconds && isFinite(seconds) && seconds > 0.2) {
          hold(Math.round(seconds * 1000) + 400, generation);
        }
      });
    }
    playAudioElement(audio);
  }

  function transitionClass(value) {
    if (value === "slide-left") return "slide-left";
    if (value === "zoom") return "zoom";
    if (value === "cut") return "cut";
    return "fade-in";
  }

  function clearClockTimer() {
    if (playState.clockTimer) {
      clearInterval(playState.clockTimer);
      playState.clockTimer = null;
    }
  }

  /** Hand angles from local Date — matches React Player (hour follows minutes). */
  function clockHandAngles(now) {
    var h = now.getHours() % 12;
    var m = now.getMinutes();
    var s = now.getSeconds();
    return {
      hour: h * 30 + m * 0.5,
      minute: m * 6 + s * 0.1,
      second: s * 6,
    };
  }

  function pad2Clock(n) {
    var s = String(n);
    return s.length < 2 ? "0" + s : s;
  }

  function formatDigitalClockTime(now, hour12, showSeconds) {
    var h = now.getHours();
    var m = now.getMinutes();
    var sec = now.getSeconds();
    if (hour12) {
      var ampm = h >= 12 ? "PM" : "AM";
      h = h % 12;
      if (h === 0) h = 12;
      return (
        pad2Clock(h) +
        ":" +
        pad2Clock(m) +
        (showSeconds ? ":" + pad2Clock(sec) : "") +
        " " +
        ampm
      );
    }
    return (
      pad2Clock(h) +
      ":" +
      pad2Clock(m) +
      (showSeconds ? ":" + pad2Clock(sec) : "")
    );
  }

  function renderDigitalClockFace(payload) {
    var showSeconds = payload.showSeconds === true;
    var showDate = payload.showDate !== false;
    var showTime = payload.showTime !== false;
    var hour12 = payload.format === "12h";
    var timePx = tvFontPx(0.32, 120, 320);
    var datePx = tvFontPx(0.07, 40, 88);
    var html =
      '<div class="slide clock-digital" style="display:flex;flex-direction:column;align-items:center;justify-content:center;' +
      'height:100%;background:#0b1220;text-align:center;padding:4vh 6vw;box-sizing:border-box">';
    if (showTime) {
      html +=
        '<p id="v360-clock-time" style="font-size:' +
        timePx +
        'px;font-weight:700;margin:0;line-height:1;letter-spacing:0.04em;' +
        'font-variant-numeric:tabular-nums;font-family:ui-monospace,Consolas,monospace"></p>';
    }
    if (showDate) {
      html +=
        '<p id="v360-clock-date" style="font-size:' +
        datePx +
        "px;margin-top:" +
        Math.round(datePx * 0.55) +
        'px;opacity:0.78;font-weight:500"></p>';
    }
    html += "</div>";
    setHtml(html);

    function update() {
      var now = new Date();
      var timeEl = document.getElementById("v360-clock-time");
      var dateEl = document.getElementById("v360-clock-date");
      if (timeEl) {
        timeEl.textContent = formatDigitalClockTime(now, hour12, showSeconds);
      }
      if (dateEl) dateEl.textContent = now.toLocaleDateString();
    }

    update();
    playState.clockTimer = setInterval(update, showSeconds ? 1000 : 30000);
  }

  function renderAnalogClockFace(payload) {
    var showSeconds = payload.showSeconds === true;
    var showDate = payload.showDate !== false;
    var sizePx = Math.min(tvFontPx(0.42, 180, 320), Math.round((window.innerHeight || 720) * 0.42));
    var datePx = tvFontPx(0.05, 28, 64);
    /* Hands: bottom edge anchored at face centre, then rotate. */
    var handCss =
      "position:absolute;left:50%;bottom:50%;transform-origin:bottom center;" +
      "-webkit-transform-origin:bottom center;border-radius:2px;";

    var html =
      '<div class="slide clock-analog" style="display:flex;flex-direction:column;align-items:center;justify-content:center;' +
      'height:100%;background:#0b1220;text-align:center;padding:4vh 6vw;box-sizing:border-box">' +
      '<div class="clock-analog-face" style="position:relative;width:' +
      sizePx +
      "px;height:" +
      sizePx +
      'px;border-radius:50%;border:4px solid rgba(255,255,255,0.4);box-sizing:border-box">' +
      '<div id="v360-hour-hand" style="' +
      handCss +
      'width:4px;height:28%;margin-left:-2px;background:#fff"></div>' +
      '<div id="v360-minute-hand" style="' +
      handCss +
      'width:3px;height:38%;margin-left:-1.5px;background:rgba(255,255,255,0.9)"></div>' +
      (showSeconds
        ? '<div id="v360-second-hand" style="' +
          handCss +
          'width:1px;height:42%;margin-left:-0.5px;background:#34d399"></div>'
        : "") +
      '<div style="position:absolute;left:50%;top:50%;width:10px;height:10px;margin-left:-5px;margin-top:-5px;' +
      'border-radius:50%;background:#fff"></div>' +
      "</div>";
    if (showDate) {
      html +=
        '<p id="v360-clock-date" style="font-size:' +
        datePx +
        "px;margin-top:" +
        Math.round(datePx * 0.7) +
        'px;opacity:0.78;font-weight:500"></p>';
    }
    html += "</div>";
    setHtml(html);

    function applyHands() {
      var now = new Date();
      var angles = clockHandAngles(now);
      var hourEl = document.getElementById("v360-hour-hand");
      var minEl = document.getElementById("v360-minute-hand");
      var secEl = document.getElementById("v360-second-hand");
      var dateEl = document.getElementById("v360-clock-date");
      var rot = function (el, deg) {
        if (!el) return;
        var t = "rotate(" + deg + "deg)";
        el.style.transform = t;
        el.style.webkitTransform = t;
      };
      rot(hourEl, angles.hour);
      rot(minEl, angles.minute);
      if (showSeconds) rot(secEl, angles.second);
      if (dateEl) dateEl.textContent = now.toLocaleDateString();
    }

    applyHands();
    /* No trailing comma in call args — Smart TV ES5 parsers reject setInterval(..., 30000,). */
    playState.clockTimer = setInterval(
      applyHands,
      showSeconds ? 1000 : 30000
    );
  }

  function renderClock(item) {
    clearClockTimer();
    var payload = (item && item.payload) || {};
    try {
      var style = payload.style === "analog" ? "analog" : "digital";
      if (style === "analog") {
        renderAnalogClockFace(payload);
      } else {
        renderDigitalClockFace(payload);
      }
    } catch (e) {
      /* Fail-safe: never crash the playlist on bad CLOCK payload. */
      try {
        renderDigitalClockFace({
          showSeconds: true,
          showDate: true,
          showTime: true,
          format: "24h",
        });
      } catch (e2) {
        renderNoContent();
      }
    }
  }

  function renderNoContent() {
    setHtml(
      '<div class="slide" style="display:flex;flex-direction:column;align-items:center;justify-content:center;' +
        'height:100%;background:#070b14;text-align:center">' +
        '<p style="font-size:14px;letter-spacing:0.35em;opacity:0.4;margin:0">VITRINE360</p>' +
        '<p style="font-size:clamp(1.5rem,4vw,2.5rem);font-weight:600;margin:24px 0 0">SEM CONTEÚDO</p>' +
        '<p style="font-size:16px;opacity:0.5;margin:16px 0 0">Aguardando playlist sincronizada</p>' +
        '<p style="font-size:12px;opacity:0.35;margin:24px 0 0">v' + VERSION +
        ' · ' + (playState.deviceCode || playState.deviceId || '') + '</p>' +
      '</div>'
    );
  }

  function advanceSlide() {
    if (playState.currentSlideItem && playState.currentSlideStartedAt) {
      enqueueTvPop(
        playState.currentSlideItem,
        playState.currentSlideStartedAt,
        "COMPLETED"
      );
      playState.currentSlideItem = null;
      playState.currentSlideStartedAt = 0;
    }
    playState.shownHold = null;
    clearClockTimer();
    if (playState.slideTimer) { clearTimeout(playState.slideTimer); playState.slideTimer = null; }
    
    // Cleanup previous video/audio listeners if any
    var oldVid = document.getElementById("v360-video");
    stopVideoElement(oldVid);
    var oldAud = document.getElementById("v360-audio");
    stopAudioElement(oldAud);
    if (preloadedVideo) {
      stopVideoElement(preloadedVideo);
      if (preloadedVideo.parentNode) preloadedVideo.parentNode.removeChild(preloadedVideo);
      preloadedVideo = null;
    }

    if (!playState.items.length) {
      renderNoContent();
      return;
    }

    playState.generation += 1;
    var generation = playState.generation;
    var item = playState.items[playState.index];
    playState.currentSlideItem = item;
    playState.currentSlideStartedAt = Date.now();
    var previousSlides = document.getElementsByClassName("slide");
    if (item.type === "VIDEO") {
      showVideo(item, previousSlides.length === 0, generation);
    } else if (item.type === "AUDIO") {
      showAudio(item, generation);
    } else {
      renderSlide(item, generation);
      if (item.type !== "IMAGE") hold(slideDuration(item), generation);
    }

    playState.index = (playState.index + 1) % playState.items.length;
    preloadNextVideo();
  }

  function applyPlaylist(items, forceImmediate) {
    if (!items || !items.length) return;
    var fingerprint = playlistFingerprint(items);
    var same = fingerprint === playState.fingerprint && playState.items.length;
    var prevId = null;
    if (playState.items.length) {
      var cur =
        playState.items[
          (playState.index - 1 + playState.items.length) % playState.items.length
        ];
      prevId = cur && cur.contentId ? cur.contentId : null;
    }
    playState.items = items;
    playState.fingerprint = fingerprint;
    if (same && !forceImmediate) return;
    if (forceImmediate) {
      playState.index = 0;
      advanceSlide();
      return;
    }
    // Soft update: keep playing the same content when it still exists.
    var keep = -1;
    if (prevId) {
      var i;
      for (i = 0; i < items.length; i++) {
        if (items[i].contentId === prevId) {
          keep = i;
          break;
        }
      }
    }
    if (keep >= 0) {
      playState.index = keep;
      return;
    }
    playState.index = 0;
    advanceSlide();
  }

  /* ── Sync + Heartbeat ────────────────────────────────── */

  function doSync() {
    if (!playState.token) return;
    fetchGet(
      "/api/device/sync?version=" + playState.manifestVersion,
      playState.token,
      15000
    )
      .then(function (data) {
        if (data.upToDate || !data.manifest) {
          // A previous sync may have persisted only the manifest version
          // before its playlist was written. Force one uncached recovery
          // request instead of accepting an empty local state forever.
          if (
            !playState.items.length &&
            !emptyManifestRecoveryAttempted
          ) {
            emptyManifestRecoveryAttempted = true;
            playState.manifestVersion = -1;
            setTimeout(doSync, 250);
            return;
          }
          if (!playState.items.length) renderNoContent();
          return;
        }
        var manifest = data.manifest;
        playState.manifestVersion = manifest.manifestVersion || 0;
        var isEmergency = !!(manifest.emergency && manifest.emergency.active);
        var prevEmergency = playState.isEmergency;
        playState.isEmergency = isEmergency;
        playState.playlistId =
          manifest.playlist && manifest.playlist.id
            ? manifest.playlist.id
            : null;
        playState.scheduleId =
          manifest.activeSchedule && manifest.activeSchedule.id
            ? manifest.activeSchedule.id
            : null;

        var playlist = manifest.playlist;
        if (playlist && playlist.items && playlist.items.length) {
          writeCachedManifest(manifest);
          // Play remote URLs immediately (Sraf freezes if we block on IDB/Cache).
          // Emergency interrupts immediately; normal updates preserve current slide.
          var forceNow = isEmergency || prevEmergency !== isEmergency;
          applyPlaylist(playlist.items, forceNow);
          prepareItems(playlist.items).then(function (prepared) {
            applyPlaylist(prepared, false);
          }).catch(function () { /* keep remote URLs */ });
        } else {
          // Keep any previously cached playlist when the server temporarily
          // returns an empty manifest during assignment/update.
          if (!playState.items.length && !emptyManifestRecoveryAttempted) {
            emptyManifestRecoveryAttempted = true;
            playState.manifestVersion = -1;
            setTimeout(doSync, 250);
          } else if (!playState.items.length) {
            renderNoContent();
          }
        }
      })
      .catch(function (e) {
        // Never leave a fresh device stuck on the sync screen forever.
        if (!playState.items.length) renderNoContent();
      });
  }

  function doHeartbeat() {
    if (!playState.token) return;
    var currentItem = playState.items.length
      ? playState.items[(playState.index - 1 + playState.items.length) % playState.items.length]
      : null;

    function sendBeat(usageBytes, quotaBytes) {
      var payload = {
        timestamp: new Date().toISOString(),
        playerVersion: VERSION,
        playerState: playState.items.length ? "PLAYING" : "IDLE",
        contentId: currentItem ? currentItem.contentId : undefined,
        resolution: window.innerWidth + "x" + window.innerHeight,
        onlineStatus: navigator.onLine === false ? "OFFLINE" : "ONLINE",
      };
      if (typeof usageBytes === "number") payload.storageUsageBytes = usageBytes;
      if (typeof quotaBytes === "number") payload.storageQuotaBytes = quotaBytes;
      fetchPostAuth(
        "/api/device/heartbeat",
        playState.token,
        payload,
        10000
      )
        .then(function (data) {
          if (data && data.manifestVersion > playState.manifestVersion) {
            doSync();
          }
        })
        .catch(function () {
          /* silent */
        });
    }

    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage
        .estimate()
        .then(function (est) {
          sendBeat(
            est && typeof est.usage === "number" ? est.usage : undefined,
            est && typeof est.quota === "number" ? est.quota : undefined
          );
        })
        .catch(function () {
          sendBeat(undefined, undefined);
        });
    } else {
      sendBeat(undefined, undefined);
    }
  }

  /* ── Playback entry point ────────────────────────────── */

  function enterFullscreen() {
    var el = document.documentElement;
    var fn = el.requestFullscreen || el.webkitRequestFullscreen ||
      el.mozRequestFullScreen || el.msRequestFullscreen;
    if (!fn) return false;
    try {
      var r = fn.call(el);
      if (r && r.catch) r.catch(function () { /* needs a user gesture */ });
      return true;
    } catch (e) {
      void e;
      return false;
    }
  }

  function isFullscreenNow() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement ||
      document.mozFullScreenElement || document.msFullscreenElement);
  }

  var fullscreenArmed = false;
  /** Default full screen: try right away; if the browser demands a gesture, use the first one. */
  function armDefaultFullscreen() {
    if (fullscreenArmed) return;
    fullscreenArmed = true;
    if (isFullscreenNow()) return;
    enterFullscreen();
    var types = ["click", "keydown", "touchstart", "pointerdown", "mousedown"];
    var handler;
    function detach() {
      var i;
      for (i = 0; i < types.length; i++) window.removeEventListener(types[i], handler, true);
    }
    handler = function () {
      if (!isFullscreenNow()) enterFullscreen();
      detach(); // one attempt only — never fight a user who leaves full screen on purpose
    };
    var i;
    for (i = 0; i < types.length; i++) window.addEventListener(types[i], handler, true);
  }

  function startPlayback(cfg) {
    if (bootTick) { clearInterval(bootTick); bootTick = null; }
    if (claimTimer) { clearInterval(claimTimer); claimTimer = null; }
    if (pairingClockTimer) { clearInterval(pairingClockTimer); pairingClockTimer = null; }
    if (playState.onlineHandler) {
      window.removeEventListener("online", playState.onlineHandler);
    }

    playState.token = cfg.deviceToken;
    playState.deviceId = cfg.deviceId;
    playState.deviceCode = cfg.deviceCode || null;

    // Apply full-bleed playback styles (not Fullscreen API)
    document.body.style.margin = "0";
    document.body.style.overflow = "hidden";
    document.body.style.background = "#070b14";
    // Cursor owned by canonical AUTO_HIDE controller on documentElement
    document.body.style.cursor = "";
    document.documentElement.style.cursor = "none";
    root.style.width = "100%";
    root.style.height = "100%";
    root.style.minHeight = "100vh";
    root.style.padding = "0";
    root.style.display = "block";

    // Show loading state
    setHtml(
      '<div style="display:flex;align-items:center;justify-content:center;height:100vh;flex-direction:column">' +
        '<p class="muted" style="font-size:24px;margin:0">A sincronizar conteúdo…</p>' +
        '<p class="muted" style="font-size:12px;margin-top:16px">v' + VERSION + '</p>' +
      '</div>'
    );

    var cached = readCachedManifest();
    if (cached && cached.playlist && cached.playlist.items && cached.playlist.items.length) {
      playState.manifestVersion = cached.manifestVersion || 0;
      playState.playlistId = cached.playlist.id || null;
      playState.scheduleId =
        cached.activeSchedule && cached.activeSchedule.id
          ? cached.activeSchedule.id
          : null;
      playState.isEmergency = !!(cached.emergency && cached.emergency.active);
      applyPlaylist(cached.playlist.items, false);
      prepareItems(cached.playlist.items).then(function (prepared) {
        applyPlaylist(prepared, false);
      }).catch(function () { /* keep cached remote URLs */ });
    }

    // Initial sync
    doSync();
    playState.onlineHandler = function () {
      doSync();
      flushTvPopQueue();
    };
    window.addEventListener("online", playState.onlineHandler);

    // Periodic sync every 60s
    if (playState.syncTimer) clearInterval(playState.syncTimer);
    playState.syncTimer = setInterval(doSync, 60000);

    // Heartbeat every 30s
    if (playState.heartbeatTimer) clearInterval(playState.heartbeatTimer);
    playState.heartbeatTimer = setInterval(doHeartbeat, 30000);

    // Proof of Play batch flush every 2 minutes
    if (playState.popTimer) clearInterval(playState.popTimer);
    playState.popTimer = setInterval(flushTvPopQueue, 120000);

    // First heartbeat after 3s + initial PoP flush after 8s
    setTimeout(doHeartbeat, 3000);
    setTimeout(flushTvPopQueue, 8000);

    armDefaultFullscreen();
  }

  /* ── Cursor Idle Interaction (RUNTIME-POLICY-02) ─────────
   * Canonical target: document.documentElement
   * AUTO_HIDE: hidden → input visible → 3000ms idle → hidden
   * Single timer; Pointer Events preferred over mouse when available.
   */

  var CURSOR_IDLE_TIMEOUT_MS = 3000;
  var cursorTimeout = null;
  var cursorAttached = false;
  var cursorHandler = null;
  var cursorEventTypes = null;

  function cursorTarget() {
    return document.documentElement;
  }

  function setCursorHidden() {
    cursorTarget().style.cursor = "none";
  }

  function setCursorVisible() {
    cursorTarget().style.cursor = "auto";
  }

  function clearCursorTimer() {
    if (cursorTimeout) {
      clearTimeout(cursorTimeout);
      cursorTimeout = null;
    }
  }

  function showCursorTemporarily() {
    setCursorVisible();
    clearCursorTimer();
    cursorTimeout = setTimeout(function () {
      cursorTimeout = null;
      setCursorHidden();
    }, CURSOR_IDLE_TIMEOUT_MS);
  }

  function cursorEventList() {
    var types = ["touchstart", "keydown"];
    if (typeof window.PointerEvent === "function") {
      types.push("pointermove", "pointerdown");
    } else {
      types.push("mousemove", "mousedown");
    }
    return types;
  }

  function attachCursorIdle() {
    if (cursorAttached) return;
    cursorHandler = function () {
      showCursorTemporarily();
    };
    cursorEventTypes = cursorEventList();
    for (var i = 0; i < cursorEventTypes.length; i++) {
      window.addEventListener(cursorEventTypes[i], cursorHandler, false);
    }
    cursorAttached = true;
    document.body.style.cursor = "";
    setCursorHidden();
  }

  function detachCursorIdle() {
    clearCursorTimer();
    if (!cursorAttached || !cursorHandler || !cursorEventTypes) return;
    for (var i = 0; i < cursorEventTypes.length; i++) {
      window.removeEventListener(cursorEventTypes[i], cursorHandler, false);
    }
    cursorAttached = false;
    cursorHandler = null;
    cursorEventTypes = null;
  }

  attachCursorIdle();

  if (typeof window.addEventListener === "function") {
    window.addEventListener("pagehide", detachCursorIdle, false);
  }

  /* ── Capability Probe (RUNTIME-POLICY-03) — diagnostics only ─
   * Minimal ES5 mirror of React probeRuntimeCapabilities.
   * Does NOT call requestFullscreen / orientation.lock / open IDB / register SW.
   * remote always false without vendor evidence.
   */
  function probeLegacyCapabilities() {
    var caps = {
      video: false,
      image: false,
      gif: false,
      touch: false,
      pointer: false,
      keyboard: false,
      remote: false,
      fullscreen: false,
      orientation: false,
      network: false,
      serviceWorker: false,
      indexedDB: false,
    };
    try {
      caps.image = typeof window.HTMLImageElement !== "undefined";
      caps.gif = caps.image;
      caps.pointer = typeof window.PointerEvent !== "undefined";
      caps.keyboard = typeof window.addEventListener === "function";
      caps.touch =
        typeof navigator.maxTouchPoints === "number" &&
        navigator.maxTouchPoints > 0;
      caps.network = typeof navigator.onLine === "boolean";
      caps.serviceWorker = "serviceWorker" in navigator;
      caps.indexedDB = "indexedDB" in window;
      try {
        var v = document.createElement("video");
        if (v && typeof v.canPlayType === "function") {
          var t =
            v.canPlayType("video/mp4") ||
            v.canPlayType('video/mp4; codecs="avc1.42E01E"');
          caps.video = t === "probably" || t === "maybe" || !!window.HTMLVideoElement;
        } else {
          caps.video = typeof window.HTMLVideoElement !== "undefined";
        }
      } catch (eVid) {
        caps.video = false;
      }
      var de = document.documentElement;
      caps.fullscreen = !!(
        de &&
        (typeof de.requestFullscreen === "function" ||
          typeof de.webkitRequestFullscreen === "function" ||
          typeof de.msRequestFullscreen === "function")
      );
      caps.orientation = !!(
        typeof screen !== "undefined" && screen.orientation
      );
      caps.remote = false;
    } catch (eProbe) {
      /* keep defaults */
    }
    var ua = (navigator.userAgent || "").slice(0, 240);
    window.__v360_runtime_capabilities = {
      capabilities: caps,
      environment: {
        userAgent: ua,
        fragileSmartTv:
          /Sraf|Web0S|Tizen|SmartTV|NetRange|HbbTV|Maple|Viera|Hisense|VIDAA/i.test(ua),
        secureContext: window.isSecureContext === true,
        language: navigator.language || "",
      },
      probedAt: new Date().toISOString(),
      ok: true,
      error: null,
      source: "legacy-tv.js",
    };
  }
  try {
    probeLegacyCapabilities();
  } catch (eCap) {
    /* non-fatal */
  }

  /* ── Boot ─────────────────────────────────────────────── */

  bootTick = setInterval(function () {
    bootSec += 1;
    var ver = document.getElementById("boot-ver");
    if (ver) ver.textContent = bootSec + "s · v" + VERSION;
  }, 1000);

  showBoot("A iniciar…");

  var existing = readConfig();
  if (existing && existing.deviceToken) {
    startPlayback(existing);
    return;
  }
  if (existing && existing.deviceId && existing.pairingSecret && !existing.deviceToken) {
    if (existing.expiresAt && new Date(existing.expiresAt).getTime() <= Date.now()) {
      writeConfig(null);
      setTimeout(startPairing, 0);
      return;
    }
    showPairing(existing.activationCode || "———", existing.expiresAt);
    startClaim(existing);
    return;
  }

  // First boot — start pairing
  setTimeout(startPairing, 0);
})();
