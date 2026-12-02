import { GoogleDriveProvider } from "./google-drive-provider";
import { LocalFsProvider } from "./local-fs-provider";
import { R2StorageProvider } from "./r2-provider";
import { resolveMediaRoot } from "./paths";
import type { MediaStorageProvider } from "./types";

let cached: MediaStorageProvider | null = null;

/**
 * Platform-default singleton from MEDIA_STORAGE_PROVIDER.
 * Kept for backward compatibility. Prefer resolveMediaStorage* helpers
 * for asset-aware / tenant-aware paths.
 */
export function getMediaStorage(): MediaStorageProvider {
  if (cached) return cached;
  const provider = process.env.MEDIA_STORAGE_PROVIDER ?? "local";
  if (provider === "r2") {
    cached = new R2StorageProvider();
  } else if (provider === "google_drive") {
    cached = new GoogleDriveProvider();
  } else {
    cached = new LocalFsProvider(resolveMediaRoot());
  }
  return cached;
}

/** Test/helper: clear singleton (isolated tests). */
export function resetMediaStorageCache() {
  cached = null;
}

export function getMediaStorageByName(
  name: string,
): MediaStorageProvider {
  if (name === "r2") return new R2StorageProvider();
  if (name === "google_drive") return new GoogleDriveProvider();
  if (name === "local") return new LocalFsProvider(resolveMediaRoot());
  return getMediaStorage();
}

/**
 * Resolve storage for an existing media_assets row.
 * Never migrates bytes — uses asset.storageProvider as source of truth.
 *
 * Critical: never fall back to the global MEDIA_STORAGE_PROVIDER (often R2)
 * for google_drive rows. That mismatch caused Preview 502s when Drive file
 * IDs were looked up in R2 (coldplay / device-media regression).
 */
export async function resolveMediaStorageForAsset(asset: {
  storageProvider: string;
  tenantId: string;
  storageKey: string;
}): Promise<MediaStorageProvider> {
  if (asset.storageProvider === "google_drive") {
    const { tryTenantGoogleDriveProvider } = await import(
      "@/services/tenant-storage"
    );
    const tenantDrive = await tryTenantGoogleDriveProvider(asset.tenantId);
    if (tenantDrive) return tenantDrive;
    // Fallback: legacy service-account Drive (env) if configured
    if ((process.env.MEDIA_STORAGE_PROVIDER ?? "local") === "google_drive") {
      return getMediaStorageByName("google_drive");
    }
    // Last resort: still construct SA provider if credentials exist
    if (
      process.env.GOOGLE_DRIVE_CLIENT_EMAIL &&
      process.env.GOOGLE_DRIVE_PRIVATE_KEY
    ) {
      return new GoogleDriveProvider();
    }
    // Do NOT return getMediaStorage() here — that would wrongly use R2/local
    // for a Drive file id and surface as MediaError / "Unsupported media format".
    throw new Error(
      "Asset is on google_drive but tenant Drive is disconnected and no legacy credentials are configured",
    );
  }
  if (asset.storageProvider === "r2") {
    return getMediaStorageByName("r2");
  }
  if (asset.storageProvider === "local") {
    return getMediaStorageByName("local");
  }
  // Unknown provider name → platform default (compat)
  return getMediaStorage();
}

/**
 * Storage for NEW uploads in a tenant.
 * Connected Drive+folder → google_drive; else platform default.
 * Existing assets are never rewritten.
 */
export async function resolveMediaStorageForUpload(
  tenantId: string,
): Promise<MediaStorageProvider> {
  const { tryTenantGoogleDriveProvider } = await import(
    "@/services/tenant-storage"
  );
  const tenantDrive = await tryTenantGoogleDriveProvider(tenantId);
  if (tenantDrive) return tenantDrive;
  return getMediaStorage();
}

export type {
  MediaStorageProvider,
  ObjectHead,
  PresignedUpload,
  StoredObject,
  StoredObjectBytes,
} from "./types";
export {
  resolveMediaRoot,
  resolveUnderRoot,
  safeFileExtension,
  sniffMime,
} from "./paths";
