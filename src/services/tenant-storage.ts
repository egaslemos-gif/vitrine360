/**
 * Per-tenant storage config + Drive OAuth (Option B: app-created folder).
 * Tokens never leave the server. Existing assets are never migrated.
 * CONNECTED is only set after identity + scope + folder create + verify succeed.
 */
import { eq } from "drizzle-orm";
import { db, ensureSchema } from "@/db";
import { tenantStorageConfigs, tenants } from "@/db/schema";
import {
  decryptDriveSecret,
  encryptDriveSecret,
} from "@/lib/drive-token-crypto";
import {
  assertDriveFileScope,
  exchangeDriveCode,
  fetchDriveAccountIdentity,
  isTenantDriveEnabled,
  refreshDriveAccessToken,
  revokeGoogleToken,
} from "@/lib/google-drive-oauth";
import {
  createTenantDriveFolder,
  GoogleDriveTenantProvider,
  verifyDriveFolderAccess,
} from "@/services/media/google-drive-tenant-provider";
import type { MediaStorageProvider } from "@/services/media/types";
import { logActivity } from "@/services/activity-log";

export type TenantStorageStatus = {
  enabled: boolean;
  provider: string;
  status: string;
  googleAccountEmail: string | null;
  googleFolderId: string | null;
  connectedAt: string | null;
  lastError: string | null;
  /** Always false — Option B creates the folder; no Picker/manual ID. */
  folderPickerRequired: boolean;
  folderMode: "app_created" | "none";
};

/** Cap in-process access-token lifetime so revocation is detected sooner. */
const ACCESS_TOKEN_CACHE_MAX_MS = 5 * 60 * 1000;

const accessTokenCache = new Map<
  string,
  { accessToken: string; expiresAt: number }
>();

export function invalidateTenantDriveAccessCache(tenantId: string): void {
  accessTokenCache.delete(tenantId);
}

export async function getTenantStorageConfig(tenantId: string) {
  await ensureSchema();
  const [row] = await db
    .select()
    .from(tenantStorageConfigs)
    .where(eq(tenantStorageConfigs.tenantId, tenantId))
    .limit(1);
  return row ?? null;
}

export async function getTenantStorageStatus(
  tenantId: string,
): Promise<TenantStorageStatus> {
  const enabled = isTenantDriveEnabled();
  const row = await getTenantStorageConfig(tenantId);
  const hasFolder = Boolean(row?.googleFolderId);
  return {
    enabled,
    provider: row?.provider ?? "platform",
    status: row?.status ?? "DISCONNECTED",
    googleAccountEmail: row?.googleAccountEmail ?? null,
    googleFolderId: row?.googleFolderId ?? null,
    connectedAt: row?.connectedAt ?? null,
    lastError: row?.lastError ?? null,
    folderPickerRequired: false,
    folderMode: hasFolder ? "app_created" : "none",
  };
}

async function upsertConfig(
  tenantId: string,
  patch: Partial<typeof tenantStorageConfigs.$inferInsert>,
) {
  await ensureSchema();
  const existing = await getTenantStorageConfig(tenantId);
  const now = new Date().toISOString();
  if (existing) {
    await db
      .update(tenantStorageConfigs)
      .set({ ...patch, updatedAt: now })
      .where(eq(tenantStorageConfigs.tenantId, tenantId));
    return;
  }
  await db.insert(tenantStorageConfigs).values({
    id: crypto.randomUUID(),
    tenantId,
    provider: "platform",
    status: "DISCONNECTED",
    createdAt: now,
    updatedAt: now,
    ...patch,
  });
}

async function tenantFolderDisplayName(tenantId: string): Promise<string> {
  const [t] = await db
    .select({ name: tenants.name, slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  const label = t?.name || t?.slug || tenantId.slice(0, 8);
  return `Vitrine360 — ${label}`.slice(0, 120);
}

/**
 * OAuth callback completion (Option B).
 * Failures leave status ERROR/DISCONNECTED — never CONNECTED without a verified folder.
 */
export async function completeDriveOAuthConnect(params: {
  tenantId: string;
  userId: string;
  code: string;
  redirectUri: string;
  verifier: string;
}) {
  if (!isTenantDriveEnabled()) {
    throw new Error("TENANT_DRIVE_DISABLED");
  }

  const tokens = await exchangeDriveCode({
    code: params.code,
    redirectUri: params.redirectUri,
    verifier: params.verifier,
  });

  // P1 — fail closed on omitted / insufficient scopes
  assertDriveFileScope(tokens.scope);

  if (!tokens.refreshToken) {
    throw new Error(
      "No refresh_token returned. Revoke prior grant and reconnect with prompt=consent.",
    );
  }

  // P1 — identity via Drive about.get (drive.file compatible)
  let identity;
  try {
    identity = await fetchDriveAccountIdentity(tokens.accessToken);
  } catch (err) {
    await revokeGoogleToken(tokens.refreshToken).catch(() => undefined);
    await upsertConfig(params.tenantId, {
      status: "ERROR",
      lastError:
        err instanceof Error ? err.message.slice(0, 200) : "identity_failed",
      provider: "platform",
      googleRefreshTokenEnc: null,
      googleFolderId: null,
      googleAccountEmail: null,
    });
    invalidateTenantDriveAccessCache(params.tenantId);
    throw err;
  }

  const enc = encryptDriveSecret(tokens.refreshToken);
  const cacheTtl = Math.min(
    tokens.expiresIn * 1000 - 60_000,
    ACCESS_TOKEN_CACHE_MAX_MS,
  );
  accessTokenCache.set(params.tenantId, {
    accessToken: tokens.accessToken,
    expiresAt: Date.now() + Math.max(30_000, cacheTtl),
  });

  // Persist tokens temporarily as ERROR until folder is verified
  await upsertConfig(params.tenantId, {
    provider: "google_drive",
    googleRefreshTokenEnc: enc,
    googleAccountEmail: identity.email,
    googleFolderId: null,
    status: "ERROR",
    lastError: "Provisioning app folder…",
    disconnectedAt: null,
  });

  let folderId: string;
  let folderName: string;
  try {
    const folderLabel = await tenantFolderDisplayName(params.tenantId);
    const created = await createTenantDriveFolder({
      accessToken: tokens.accessToken,
      tenantId: params.tenantId,
      folderName: folderLabel,
    });
    const check = await verifyDriveFolderAccess(
      tokens.accessToken,
      created.folderId,
    );
    if (!check.ok) {
      throw new Error(check.reason);
    }
    folderId = created.folderId;
    folderName = check.name;
  } catch (err) {
    invalidateTenantDriveAccessCache(params.tenantId);
    await revokeGoogleToken(tokens.refreshToken).catch(() => undefined);
    await upsertConfig(params.tenantId, {
      status: "ERROR",
      lastError:
        err instanceof Error
          ? `Folder provisioning failed: ${err.message}`.slice(0, 240)
          : "folder_failed",
      provider: "platform",
      googleRefreshTokenEnc: null,
      googleFolderId: null,
      googleAccountEmail: identity.email,
    });
    throw err;
  }

  await upsertConfig(params.tenantId, {
    provider: "google_drive",
    googleRefreshTokenEnc: enc,
    googleAccountEmail: identity.email,
    googleFolderId: folderId,
    status: "CONNECTED",
    lastError: null,
    connectedAt: new Date().toISOString(),
    disconnectedAt: null,
  });

  await logActivity({
    userId: params.userId,
    tenantId: params.tenantId,
    action: "DRIVE_CONNECTED",
    resource: "tenant_storage",
    resourceId: params.tenantId,
    metadata: {
      email: identity.email,
      folderId,
      folderName,
      folderMode: "app_created",
    },
  }).catch(() => undefined);
}

/**
 * Manual folderId paste is disabled (Option B).
 * Kept only to return a clear error if called.
 */
export async function setTenantDriveFolder(_args: {
  tenantId: string;
  userId: string;
  folderId: string;
}): Promise<never> {
  void _args;
  throw new Error(
    "DRIVE_FOLDER_MANUAL_DISABLED — Vitrine360 creates a dedicated folder automatically (Option B). Existing Drive folders are not supported without Google Picker (out of scope).",
  );
}

export async function disconnectTenantDrive(params: {
  tenantId: string;
  userId: string;
}) {
  const row = await getTenantStorageConfig(params.tenantId);
  if (row?.googleRefreshTokenEnc) {
    try {
      const plain = decryptDriveSecret(row.googleRefreshTokenEnc);
      await revokeGoogleToken(plain);
    } catch {
      /* wipe local state even if revoke fails */
    }
  }
  invalidateTenantDriveAccessCache(params.tenantId);
  await upsertConfig(params.tenantId, {
    provider: "platform",
    googleRefreshTokenEnc: null,
    googleFolderId: null,
    googleAccountEmail: null,
    status: "DISCONNECTED",
    lastError: null,
    disconnectedAt: new Date().toISOString(),
  });
  await logActivity({
    userId: params.userId,
    tenantId: params.tenantId,
    action: "DRIVE_DISCONNECTED",
    resource: "tenant_storage",
    resourceId: params.tenantId,
    metadata: {
      note: "Existing google_drive media_assets rows are not migrated; playback returns 502 until reconnected or assets re-uploaded to platform storage.",
    },
  }).catch(() => undefined);
}

export async function getTenantDriveAccessToken(
  tenantId: string,
): Promise<string> {
  const cached = accessTokenCache.get(tenantId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.accessToken;
  }
  const row = await getTenantStorageConfig(tenantId);
  if (!row?.googleRefreshTokenEnc) {
    throw new Error("DRIVE_NOT_CONNECTED");
  }
  let refresh: string;
  try {
    refresh = decryptDriveSecret(row.googleRefreshTokenEnc);
  } catch {
    invalidateTenantDriveAccessCache(tenantId);
    await upsertConfig(tenantId, {
      status: "ERROR",
      lastError: "Token decrypt failed — reconnect Drive",
      googleRefreshTokenEnc: null,
      provider: "platform",
    });
    throw new Error("DRIVE_TOKEN_CORRUPT");
  }
  try {
    const next = await refreshDriveAccessToken(refresh);
    const ttl = Math.min(
      next.expiresIn * 1000 - 60_000,
      ACCESS_TOKEN_CACHE_MAX_MS,
    );
    accessTokenCache.set(tenantId, {
      accessToken: next.accessToken,
      expiresAt: Date.now() + Math.max(30_000, ttl),
    });
    return next.accessToken;
  } catch (err) {
    const status = (err as Error & { status?: number; temporary?: boolean })
      .status;
    const temporary = (err as Error & { temporary?: boolean }).temporary;
    invalidateTenantDriveAccessCache(tenantId);
    if (temporary || (status != null && status >= 500)) {
      // Transient upstream — do not mark REVOKED
      throw err;
    }
    if (status === 400 || status === 401) {
      await upsertConfig(tenantId, {
        status: "REVOKED",
        lastError: "Refresh token revoked — reconnect Drive",
        provider: "platform",
        googleRefreshTokenEnc: null,
        googleFolderId: row.googleFolderId,
      });
    }
    throw err;
  }
}

export async function tryTenantGoogleDriveProvider(
  tenantId: string,
): Promise<MediaStorageProvider | null> {
  if (!isTenantDriveEnabled()) return null;
  const row = await getTenantStorageConfig(tenantId);
  if (
    !row ||
    row.status !== "CONNECTED" ||
    row.provider !== "google_drive" ||
    !row.googleFolderId ||
    !row.googleRefreshTokenEnc
  ) {
    return null;
  }
  return new GoogleDriveTenantProvider({
    folderId: row.googleFolderId,
    getAccessToken: async () => {
      try {
        return await getTenantDriveAccessToken(tenantId);
      } catch (err) {
        invalidateTenantDriveAccessCache(tenantId);
        throw err;
      }
    },
  });
}

export async function resolveProviderForAsset(asset: {
  storageProvider: string;
  tenantId: string;
}): Promise<"platform" | "google_drive_tenant" | "google_drive_legacy"> {
  if (asset.storageProvider === "google_drive") {
    const row = await getTenantStorageConfig(asset.tenantId);
    if (row?.status === "CONNECTED" && row.googleRefreshTokenEnc) {
      return "google_drive_tenant";
    }
    return "google_drive_legacy";
  }
  return "platform";
}

const SUPPORTED_DRIVE_SYNC_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/mp4",
]);

/**
 * PRD Mestre v2.0 §4.6 — Sync supported media files from the tenant's dedicated
 * Google Drive folder into `media_assets` (idempotent by external storageKey / checksum).
 */
export async function syncTenantDriveFolder(params: {
  tenantId: string;
  userId: string;
}): Promise<{
  scanned: number;
  imported: number;
  skipped: number;
}> {
  const row = await getTenantStorageConfig(params.tenantId);
  if (
    !row ||
    row.status !== "CONNECTED" ||
    row.provider !== "google_drive" ||
    !row.googleFolderId
  ) {
    throw new Error("DRIVE_NOT_CONNECTED");
  }

  const accessToken = await getTenantDriveAccessToken(params.tenantId);
  const q = encodeURIComponent(
    `'${row.googleFolderId}' in parents and trashed = false`,
  );
  const fields = encodeURIComponent(
    "files(id,name,mimeType,size,sha256Checksum,md5Checksum,modifiedTime)",
  );

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=${fields}&pageSize=100`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    },
  );
  if (!res.ok) {
    throw new Error(`Drive list failed (${res.status})`);
  }

  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      sha256Checksum?: string;
      md5Checksum?: string;
    }>;
  };
  const files = data.files ?? [];

  const { mediaAssets } = await import("@/db/schema");
  const existing = await db
    .select({
      storageKey: mediaAssets.storageKey,
      checksum: mediaAssets.checksum,
    })
    .from(mediaAssets)
    .where(eq(mediaAssets.tenantId, params.tenantId));

  const existingKeys = new Set(existing.map((e) => e.storageKey));
  const existingChecksums = new Set(existing.map((e) => e.checksum));

  let imported = 0;
  let skipped = 0;

  for (const file of files) {
    if (!SUPPORTED_DRIVE_SYNC_MIMES.has(file.mimeType)) {
      skipped++;
      continue;
    }
    const checksum = file.sha256Checksum
      ? `sha256:${file.sha256Checksum}`
      : `gdrive:${file.id}:${file.md5Checksum ?? file.size ?? "0"}`;

    if (existingKeys.has(file.id) || existingChecksums.has(checksum)) {
      skipped++;
      continue;
    }

    await db.insert(mediaAssets).values({
      id: crypto.randomUUID(),
      fileName: file.name,
      mimeType: file.mimeType,
      fileSize: Number(file.size ?? 0) || 0,
      storageProvider: "google_drive",
      storageKey: file.id,
      url: `/api/media/drive/${encodeURIComponent(file.id)}`,
      checksum,
      tenantId: params.tenantId,
    });
    existingKeys.add(file.id);
    existingChecksums.add(checksum);
    imported++;
  }

  await logActivity({
    userId: params.userId,
    tenantId: params.tenantId,
    action: "DRIVE_FOLDER_SYNCED",
    resource: "tenant_storage",
    resourceId: params.tenantId,
    metadata: { scanned: files.length, imported, skipped },
  }).catch(() => undefined);

  return { scanned: files.length, imported, skipped };
}
