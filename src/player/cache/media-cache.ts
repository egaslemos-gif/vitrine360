/**
 * PRD Mestre v2.0 §4.3 — Unified Media Cache API (`vitrine-media-cache-v1`) +
 * persistent storage quota management for low-cost Android TV Boxes (USB storage) & Smart TVs.
 *
 * Strategy:
 * 1. Prefer Cache API (`vitrine-media-cache-v1`) served via Service Worker `/v360-media-cache/<id>`
 *    with local HTTP 206 Partial Content Range support (no full-file RAM blob OOM!).
 * 2. Fall back to IndexedDB blobs transparently when Cache API is unavailable.
 */

import { isFragileSmartTvBrowser } from "@/player/device/fragile-tv";
import {
  createObjectUrl,
  getAssetBlob,
  hasAsset as hasIdbAsset,
  putAssetBlob,
  putAssetMetaOnly,
} from "@/player/cache/indexed-db";

export const MEDIA_CACHE_NAME = "vitrine-media-cache-v1";
export const MEDIA_CACHE_PREFIX = "/v360-media-cache/";

/** Keep at least 64 MiB free on device storage so OS/browser stays healthy. */
const STORAGE_SAFETY_MARGIN_BYTES = 64 * 1024 * 1024;
/** Fallback cap when Cache API is unavailable and we must store blobs in IDB. */
const IDB_FALLBACK_MAX_BYTES = 16 * 1024 * 1024;
/** Hard sanity ceiling per single media file when storage.estimate() is absent. */
const CACHE_API_DEFAULT_MAX_BYTES = 250 * 1024 * 1024;

let persistRequested = false;

export function mediaCacheUrl(assetId: string): string {
  return `${MEDIA_CACHE_PREFIX}${encodeURIComponent(assetId)}`;
}

export function isMediaCacheApiAvailable(): boolean {
  if (typeof window === "undefined") return false;
  if (isFragileSmartTvBrowser()) return false;
  return typeof caches !== "undefined" && typeof caches.open === "function";
}

export function isSwControllingPage(): boolean {
  if (typeof navigator === "undefined") return false;
  return Boolean(navigator.serviceWorker?.controller);
}

/** Request durable storage so Android/Chrome won't evict offline media caches. */
export async function ensurePersistentStorage(): Promise<boolean> {
  if (persistRequested) return true;
  persistRequested = true;
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.storage &&
      typeof navigator.storage.persist === "function"
    ) {
      return await navigator.storage.persist();
    }
  } catch {
    /* best effort */
  }
  return false;
}

export type StorageEstimateSnapshot = {
  usageBytes: number | null;
  quotaBytes: number | null;
  availableBytes: number | null;
};

export async function getStorageEstimate(): Promise<StorageEstimateSnapshot> {
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.storage &&
      typeof navigator.storage.estimate === "function"
    ) {
      const est = await navigator.storage.estimate();
      const usageBytes =
        typeof est.usage === "number" && Number.isFinite(est.usage)
          ? Math.round(est.usage)
          : null;
      const quotaBytes =
        typeof est.quota === "number" && Number.isFinite(est.quota)
          ? Math.round(est.quota)
          : null;
      const availableBytes =
        usageBytes != null && quotaBytes != null
          ? Math.max(0, quotaBytes - usageBytes)
          : null;
      return { usageBytes, quotaBytes, availableBytes };
    }
  } catch {
    /* ignore */
  }
  return { usageBytes: null, quotaBytes: null, availableBytes: null };
}

/** Decide whether an asset of `byteLength` can safely be stored offline. */
export async function canCacheMediaSize(byteLength: number): Promise<boolean> {
  if (byteLength <= 0) return true;
  if (!isMediaCacheApiAvailable()) {
    return byteLength <= IDB_FALLBACK_MAX_BYTES;
  }
  const est = await getStorageEstimate();
  if (est.availableBytes != null) {
    return byteLength + STORAGE_SAFETY_MARGIN_BYTES <= est.availableBytes;
  }
  return byteLength <= CACHE_API_DEFAULT_MAX_BYTES;
}

/** Store verified media bytes into Cache API (preferred) or IndexedDB fallback. */
export async function putCachedMedia(params: {
  assetId: string;
  blob: Blob;
  checksum: string;
  mimeType?: string;
}): Promise<"cache-api" | "indexed-db"> {
  const mime =
    params.mimeType || params.blob.type || "application/octet-stream";

  if (isMediaCacheApiAvailable()) {
    try {
      const cache = await caches.open(MEDIA_CACHE_NAME);
      const response = new Response(params.blob, {
        status: 200,
        statusText: "OK",
        headers: {
          "Content-Type": mime,
          "Content-Length": String(params.blob.size),
          "Accept-Ranges": "bytes",
          "X-V360-Checksum": params.checksum,
        },
      });
      await cache.put(mediaCacheUrl(params.assetId), response);
      await putAssetMetaOnly(
        params.assetId,
        params.checksum,
        params.blob.size,
      ).catch(() => undefined);
      return "cache-api";
    } catch (err) {
      console.warn(
        "[v360-cache] Cache API write failed, falling back to IDB",
        params.assetId,
        err,
      );
    }
  }

  await putAssetBlob(params.assetId, params.blob, params.checksum);
  return "indexed-db";
}

/** Check whether an asset exists locally (Cache API or IDB) with matching checksum. */
export async function hasCachedMedia(
  assetId: string,
  checksum: string,
): Promise<boolean> {
  if (isMediaCacheApiAvailable()) {
    try {
      const cache = await caches.open(MEDIA_CACHE_NAME);
      const match = await cache.match(mediaCacheUrl(assetId));
      if (match) {
        const storedChecksum = match.headers.get("X-V360-Checksum") ?? "";
        if (!checksum || !storedChecksum || storedChecksum === checksum) {
          return true;
        }
      }
    } catch {
      /* fall through to IDB */
    }
  }
  return hasIdbAsset(assetId, checksum).catch(() => false);
}

/**
 * Resolve the best offline playback URL for an asset:
 * 1. `/v360-media-cache/<id>` when in Cache API + SW active (supports HTTP 206 Range!).
 * 2. Object URL from Cache API blob if SW isn't controlling yet.
 * 3. Object URL from IndexedDB blob.
 */
export async function resolveCachedMediaUrl(
  assetId: string,
  expectedMimeType?: string,
): Promise<{ url: string; isObjectUrl: boolean } | null> {
  if (isMediaCacheApiAvailable()) {
    try {
      const cache = await caches.open(MEDIA_CACHE_NAME);
      const path = mediaCacheUrl(assetId);
      const match = await cache.match(path);
      if (match) {
        if (isSwControllingPage()) {
          return { url: path, isObjectUrl: false };
        }
        let blob = await match.blob();
        if (
          expectedMimeType &&
          (!blob.type || blob.type === "application/octet-stream")
        ) {
          blob = new Blob([blob], { type: expectedMimeType });
        }
        return { url: URL.createObjectURL(blob), isObjectUrl: true };
      }
    } catch {
      /* fallback to IDB */
    }
  }

  const objUrl = await createObjectUrl(assetId, expectedMimeType).catch(
    () => null,
  );
  if (objUrl) {
    return { url: objUrl, isObjectUrl: true };
  }

  // Last resort check if IDB had a raw blob
  const rawBlob = await getAssetBlob(assetId).catch(() => null);
  if (rawBlob) {
    return { url: URL.createObjectURL(rawBlob), isObjectUrl: true };
  }
  return null;
}

/** Garbage collect obsolete media files from Cache API (`vitrine-media-cache-v1`). */
export async function cleanStaleMediaCache(
  requiredAssetIds: Set<string>,
): Promise<number> {
  if (!isMediaCacheApiAvailable()) return 0;
  try {
    const cache = await caches.open(MEDIA_CACHE_NAME);
    const requests = await cache.keys();
    let removed = 0;
    for (const req of requests) {
      let pathname: string;
      try {
        pathname = new URL(req.url).pathname;
      } catch {
        continue;
      }
      if (!pathname.startsWith(MEDIA_CACHE_PREFIX)) continue;
      const encodedId = pathname.slice(MEDIA_CACHE_PREFIX.length);
      let assetId: string;
      try {
        assetId = decodeURIComponent(encodedId);
      } catch {
        assetId = encodedId;
      }
      if (!requiredAssetIds.has(assetId)) {
        await cache.delete(req);
        removed++;
      }
    }
    if (removed > 0) {
      console.log(
        `[v360-gc] Cleaned ${removed} stale media assets from ${MEDIA_CACHE_NAME}`,
      );
    }
    return removed;
  } catch (err) {
    console.warn("[v360-gc] Cache API cleanup failed", err);
    return 0;
  }
}

/** Wipe media Cache API during explicit diagnostic reset. */
export async function clearMediaCacheApi(): Promise<void> {
  if (!isMediaCacheApiAvailable()) return;
  try {
    await caches.delete(MEDIA_CACHE_NAME);
  } catch {
    /* ignore */
  }
}
