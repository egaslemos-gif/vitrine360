import type { DeviceManifest } from "@/services/manifest";
import {
  getConfig,
  getCurrentManifest,
  setMeta,
  cleanStaleAssets,
  prepareNextManifest,
  activateNextManifest,
  type LocalManifest,
} from "@/player/cache/indexed-db";
import {
  canCacheMediaSize,
  ensurePersistentStorage,
  getStorageEstimate,
  hasCachedMedia,
  putCachedMedia,
} from "@/player/cache/media-cache";
import {
  assetsRequiringDownload,
  checksumMatches,
  shouldAttachDeviceBearer,
} from "@/player/sync/atomic";
import { applyServerDeviceConfig } from "@/player/runtime/device-config";
import {
  runtimeStateForHeartbeat,
  updateRuntimeState,
} from "@/player/runtime/state";
import { getPlayerSessionStore } from "@/player/session/player-session-store";

const PLAYER_VERSION = "0.1.2-smarttv";

function noteSyncState(
  syncState: "IDLE" | "SYNCING" | "READY" | "ERROR",
): void {
  try {
    updateRuntimeState({ syncState });
  } catch {
    /* observational — never break sync */
  }
  try {
    getPlayerSessionStore().noteSync(syncState, syncState === "READY");
  } catch {
    /* telemetry failure isolation */
  }
}

async function authHeaders() {
  const config = await getConfig();
  if (!config?.deviceToken) return null;
  return {
    Authorization: `Bearer ${config.deviceToken}`,
    "Content-Type": "application/json",
  };
}

export async function sendHeartbeat(extra?: {
  playlistId?: string;
  contentId?: string;
  playerState?: string;
  resolution?: string;
  sessionId?: string;
  storageQuotaBytes?: number | null;
  storageUsageBytes?: number | null;
  onlineStatus?: boolean;
  /** Compact observed playback — never treated as command authority. */
  playback?: Record<string, unknown>;
  runtimeState?: Record<string, unknown>;
  policy?: {
    policySource?: string;
    requested?: Record<string, unknown>;
    resolved?: Record<string, unknown>;
  };
  diagnostics?: Array<{
    code: string;
    severity?: "INFO" | "WARNING" | "ERROR";
    message?: string;
  }>;
  observedAt?: string;
}) {
  const headers = await authHeaders();
  if (!headers) return null;
  try {
    let policy = extra?.policy;
    let diagnostics = extra?.diagnostics;
    if (typeof window !== "undefined" && (!policy || !diagnostics)) {
      try {
        const snap = (
          window as unknown as {
            __v360_runtime_state?: {
              policy?: {
                policySource?: string;
                requested?: Record<string, unknown>;
                resolved?: Record<string, unknown>;
              };
              policyActualDiagnostics?: Array<{
                code: string;
                severity?: "INFO" | "WARNING" | "ERROR";
                message?: string;
              }>;
            };
          }
        ).__v360_runtime_state;
        if (!policy && snap?.policy) {
          policy = {
            policySource: snap.policy.policySource,
            requested: snap.policy.requested,
            resolved: snap.policy.resolved,
          };
        }
        if (!diagnostics && snap?.policyActualDiagnostics) {
          diagnostics = snap.policyActualDiagnostics;
        }
      } catch {
        /* ignore */
      }
    }
    const storageEst = await getStorageEstimate().catch(() => ({
      usageBytes: null,
      quotaBytes: null,
      availableBytes: null,
    }));
    const res = await fetch("/api/device/heartbeat", {
      method: "POST",
      headers,
      body: JSON.stringify({
        timestamp: new Date().toISOString(),
        playerVersion: PLAYER_VERSION,
        runtimeState: extra?.runtimeState ?? runtimeStateForHeartbeat(),
        observedAt: extra?.observedAt ?? new Date().toISOString(),
        storageQuotaBytes:
          extra?.storageQuotaBytes ?? storageEst.quotaBytes ?? undefined,
        storageUsageBytes:
          extra?.storageUsageBytes ?? storageEst.usageBytes ?? undefined,
        onlineStatus:
          extra?.onlineStatus ??
          (typeof navigator !== "undefined" ? navigator.onLine : true),
        ...(policy ? { policy } : {}),
        ...(diagnostics ? { diagnostics } : {}),
        ...extra,
      }),
    });
    if (!res.ok) {
      if (res.status === 401) throw new Error("UNAUTHORIZED");
      return null;
    }
    const data = (await res.json()) as {
      manifestVersion: number;
      deviceConfig?: {
        tenantId: string | null;
        deviceId: string;
        displayType: string;
        interactionMode: string;
        orientation: string;
        timezone: string | null;
        status: string;
      };
    };
    if (data.deviceConfig) {
      await applyServerDeviceConfig(data.deviceConfig);
    }
    return data;
  } catch (e) {
    if (e instanceof Error && e.message === "UNAUTHORIZED") throw e;
    return null;
  }
}

export async function fetchSync(clientVersion: number) {
  const headers = await authHeaders();
  if (!headers) return null;
  try {
    const res = await fetch(`/api/device/sync?version=${clientVersion}`, {
      headers,
    });
    if (!res.ok) {
      if (res.status === 401) throw new Error("UNAUTHORIZED");
      return null;
    }
    return (await res.json()) as {
      upToDate: boolean;
      manifest: DeviceManifest | null;
      changedAssetIds: string[];
    };
  } catch (e) {
    if (e instanceof Error && e.message === "UNAUTHORIZED") throw e;
    return null;
  }
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Download asset with device auth, validate SHA-256 checksum, and persist into
 * Cache API (`vitrine-media-cache-v1`) or IndexedDB fallback.
 * Uses dynamic storage quota check instead of a hardcoded 12 MB ceiling so
 * 1080p MP4 videos cache cleanly on Android TV Boxes with USB expanded storage.
 */
export async function downloadAsset(asset: {
  id: string;
  url: string;
  offlineUrl?: string;
  checksum: string;
  mimeType?: string;
}): Promise<{ cached: boolean; skipped?: boolean }> {
  if (await hasCachedMedia(asset.id, asset.checksum)) {
    return { cached: true };
  }

  const headers = await authHeaders();
  // Signed R2/S3 URLs reject an extra Authorization header; only attach Bearer for app media routes.
  const origin =
    typeof window !== "undefined" ? window.location.origin : undefined;
  const downloadUrl = asset.offlineUrl ?? asset.url;
  const res = await fetch(downloadUrl, {
    headers:
      shouldAttachDeviceBearer(downloadUrl, origin) && headers
        ? { Authorization: headers.Authorization }
        : undefined,
  });
  if (!res.ok) throw new Error(`Failed download ${asset.id} (${res.status})`);

  const declared = Number(res.headers.get("content-length") || 0);
  if (declared > 0 && !(await canCacheMediaSize(declared))) {
    return { cached: false, skipped: true };
  }

  let blob = await res.blob();
  if (!(await canCacheMediaSize(blob.size))) {
    return { cached: false, skipped: true };
  }

  // Preserve explicit or declared MIME type (avoid application/octet-stream fallback)
  const resolvedMime = asset.mimeType || res.headers.get("content-type");
  if (resolvedMime && (!blob.type || blob.type === "application/octet-stream")) {
    blob = new Blob([blob], { type: resolvedMime.split(";")[0].trim() });
  }

  const buffer = await blob.arrayBuffer();
  const actual = await sha256Hex(buffer);

  if (!checksumMatches(asset.checksum, actual)) {
    throw new Error(`Checksum mismatch for ${asset.id}`);
  }

  await putCachedMedia({
    assetId: asset.id,
    blob,
    checksum: asset.checksum,
    mimeType: resolvedMime?.split(";")[0].trim() || blob.type || undefined,
  });
  return { cached: true };
}

type ManifestItem = {
  assets: {
    id: string;
    url: string;
    offlineUrl?: string;
    checksum: string;
    mimeType?: string;
  }[];
  [key: string]: unknown;
};

function playlistItemCount(manifest: LocalManifest | null) {
  if (!manifest?.playlist || typeof manifest.playlist !== "object") return 0;
  const items = (manifest.playlist as { items?: unknown[] }).items;
  return Array.isArray(items) ? items.length : 0;
}

/**
 * PRD Mestre v2.0 §4.3 — Atomic Swap sync cycle.
 *
 * When the screen already has a valid `CURRENT_MANIFEST` playing, downloads &
 * SHA-256 validates all new assets in the background BEFORE promoting `NEXT_MANIFEST`
 * (except for `EMERGENCY`, which promotes immediately).
 * On first boot with an empty cache, allows soft-online fallback so the screen
 * never stays blank while large assets finish caching.
 */
export async function runSyncCycle(options?: {
  /** Test hook: abort after N successful downloads */
  abortAfterDownloads?: number;
  /** When false, require full offline cache before activate (strict atomic). */
  softOnlineActivate?: boolean;
}): Promise<{
  activated: boolean;
  manifest: LocalManifest | null;
  error?: string;
}> {
  void ensurePersistentStorage();
  noteSyncState("SYNCING");
  const current = await getCurrentManifest();
  const hasPlayingCurrent = playlistItemCount(current) > 0;
  // Empty cache must not look "up to date" at version 0 — that left the
  // player on "Aguardando playlist sincronizada" after pairing.
  const clientVersion = hasPlayingCurrent ? (current?.manifestVersion ?? -1) : -1;
  const delta = await fetchSync(clientVersion);

  // Offline / transport failure → keep last valid CURRENT
  if (!delta) {
    noteSyncState("ERROR");
    return { activated: false, manifest: current, error: "sync unavailable" };
  }

  // Idempotent poll: no manifest body and no asset walk / HTTP
  if (delta.upToDate || !delta.manifest) {
    noteSyncState("READY");
    return { activated: false, manifest: current };
  }

  const remote = delta.manifest;
  const rawItems = (remote.playlist?.items ?? []) as ManifestItem[];
  if (!rawItems.length) {
    const msg = "Sync produced empty playlist";
    await setMeta("LAST_SYNC_ERROR", {
      at: new Date().toISOString(),
      msg,
    }).catch(() => undefined);
    noteSyncState("ERROR");
    return { activated: false, manifest: current, error: msg };
  }

  const isEmergency = remote.effectivePlayback?.source === "EMERGENCY";
  // Strict background download when CURRENT is already playing (unless caller forced soft or EMERGENCY)
  const softOnline =
    options?.softOnlineActivate !== undefined
      ? options.softOnlineActivate
      : !hasPlayingCurrent || isEmergency;

  const assets = rawItems.flatMap((i) => i.assets ?? []);
  const requiredIds = assets.map((a) => a.id);

  const next: LocalManifest = {
    manifestVersion: remote.manifestVersion,
    playlist: remote.playlist
      ? { ...remote.playlist, items: rawItems }
      : null,
    effectivePlayback: remote.effectivePlayback,
    schedules: remote.schedules,
    generatedAt: remote.generatedAt,
    assetIds: requiredIds,
  };

  try {
    await prepareNextManifest(next);

    // Promote immediately ONLY on first boot (empty screen) or EMERGENCY interrupt.
    let activatedManifest: LocalManifest | null = null;
    if (softOnline && (!hasPlayingCurrent || isEmergency)) {
      activatedManifest = await activateNextManifest({ allowIncomplete: true });
    }

    const presentSync = new Map<string, boolean>();
    const isPresent = (id: string, checksum: string) => {
      const key = `${id}|${checksum}`;
      return presentSync.get(key) === true;
    };

    for (const asset of assets) {
      const key = `${asset.id}|${asset.checksum}`;
      if (presentSync.has(key)) continue;
      presentSync.set(key, await hasCachedMedia(asset.id, asset.checksum));
    }

    const queue = assetsRequiringDownload(assets, isPresent);

    let downloaded = 0;
    let skippedByQuota = false;
    for (const asset of queue) {
      if (
        options?.abortAfterDownloads != null &&
        downloaded >= options.abortAfterDownloads
      ) {
        throw new Error("Simulated download interruption");
      }
      try {
        const result = await downloadAsset(asset);
        if (result.cached) {
          presentSync.set(`${asset.id}|${asset.checksum}`, true);
          downloaded++;
        } else if (result.skipped) {
          skippedByQuota = true;
        }
      } catch (err) {
        if (!softOnline) {
          // Strict atomic swap: abort promotion and preserve CURRENT_MANIFEST
          throw err;
        }
        console.warn("[v360-sync] asset cache skipped", asset.id, err);
      }
    }

    if (!activatedManifest) {
      activatedManifest = await activateNextManifest({
        allowIncomplete: softOnline || skippedByQuota,
      });
    }

    if (!activatedManifest) {
      throw new Error("Incomplete sync: activation returned null");
    }

    await cleanStaleAssets().catch((err) => console.error("GC failed:", err));
    await setMeta("LAST_SYNC_ERROR", null).catch(() => undefined);

    noteSyncState("READY");
    try {
      updateRuntimeState({
        currentManifestVersion: activatedManifest.manifestVersion,
      });
    } catch {
      /* ignore */
    }
    return { activated: true, manifest: activatedManifest };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "sync failed";
    console.error("Sync failed — keeping current manifest", e);
    await setMeta("NEXT_MANIFEST", null).catch(() => undefined);
    await setMeta("LAST_SYNC_ERROR", {
      at: new Date().toISOString(),
      msg,
    }).catch(() => undefined);
    noteSyncState("ERROR");
    const kept = await getCurrentManifest().catch(() => current);
    return { activated: false, manifest: kept ?? current, error: msg };
  }
}

export { PLAYER_VERSION };
