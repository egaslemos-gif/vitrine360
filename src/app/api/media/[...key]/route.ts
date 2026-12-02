import { NextRequest } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { enforceRateLimit, jsonError } from "@/lib/api";
import { getSession } from "@/lib/auth";
import { db } from "@/db";
import { mediaAssets } from "@/db/schema";
import { authenticateDevice } from "@/services/devices";
import {
  resolveMediaRoot,
  resolveMediaStorageForAsset,
  resolveUnderRoot,
} from "@/services/media";
import {
  MEDIA_RANGE_MAX_CHUNK,
  contentRangeHeader,
  parseRangeHeader,
} from "@/lib/http-range";

/**
 * Media GET requires either:
 * - Admin session whose tenant owns the asset, or
 * - Device Bearer token whose tenant owns the asset.
 * Unauthenticated public media access is denied.
 *
 * Paths:
 * - local/R2 keys as stored in media_assets.storage_key
 * - drive/<fileId> for google_drive private assets
 */
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ key: string[] }> },
) {
  const limited = enforceRateLimit(req, "media-get", 300, 60_000);
  if (limited) return limited;

  const { key } = await ctx.params;
  const segments = key.map(decodeURIComponent);
  const isDrivePath = segments[0] === "drive" && segments.length >= 2;
  const storageKey = isDrivePath
    ? segments.slice(1).join("/")
    : segments.join("/");

  let allowedTenantId: string | null = null;
  const session = await getSession();
  if (session) {
    allowedTenantId = session.tenantId;
  } else {
    const device = await authenticateDevice(
      req.headers.get("authorization"),
    );
    if (device?.tenantId) allowedTenantId = device.tenantId;
  }
  if (!allowedTenantId) {
    return jsonError("Unauthorized", 401);
  }

  const [asset] = await db
    .select()
    .from(mediaAssets)
    .where(
      and(
        eq(mediaAssets.storageKey, storageKey),
        eq(mediaAssets.tenantId, allowedTenantId),
      ),
    )
    .limit(1);
  if (!asset) {
    return jsonError("Not found", 404);
  }

  // Drive / R2 / non-local: stream via provider (tenant-scoped)
  if (asset.storageProvider !== "local" || isDrivePath) {
    try {
      const storage = await resolveMediaStorageForAsset(asset);
      const total =
        Number(asset.fileSize) > 0
          ? Number(asset.fileSize)
          : (await storage.headObject?.(asset.storageKey))?.contentLength ?? 0;

      if (typeof storage.getObjectRange === "function" && total > 0) {
        const range = parseRangeHeader(req.headers.get("range"), total);
        if (range.type === "unsatisfiable") {
          return new Response(null, {
            status: 416,
            headers: { "Content-Range": `bytes */${total}` },
          });
        }
        if (range.type === "range") {
          const end = Math.min(
            range.end,
            range.start + MEDIA_RANGE_MAX_CHUNK - 1,
            total - 1,
          );
          const buf = await storage.getObjectRange(
            asset.storageKey,
            range.start,
            end,
          );
          return new Response(new Uint8Array(buf), {
            status: 206,
            headers: {
              "Content-Type": asset.mimeType || "application/octet-stream",
              "Content-Range": contentRangeHeader(
                range.start,
                range.start + buf.byteLength - 1,
                total,
              ),
              "Content-Length": String(buf.byteLength),
              "Accept-Ranges": "bytes",
              "Cache-Control": "private, max-age=3600",
            },
          });
        }
        // No Range: serve first chunk via ranged read (avoid full getObject for Drive)
        if (
          (asset.storageProvider === "google_drive" ||
            storage.name === "google_drive") &&
          typeof storage.getObjectRange === "function"
        ) {
          const end = Math.min(MEDIA_RANGE_MAX_CHUNK - 1, total - 1);
          const buf = await storage.getObjectRange(asset.storageKey, 0, end);
          return new Response(new Uint8Array(buf), {
            status: total > buf.byteLength ? 206 : 200,
            headers: {
              "Content-Type": asset.mimeType || "application/octet-stream",
              ...(total > buf.byteLength
                ? {
                    "Content-Range": contentRangeHeader(0, buf.byteLength - 1, total),
                  }
                : {}),
              "Content-Length": String(buf.byteLength),
              "Accept-Ranges": "bytes",
              "Cache-Control": "private, max-age=3600",
            },
          });
        }
      }

      if (
        asset.storageProvider === "google_drive" ||
        storage.name === "google_drive"
      ) {
        return jsonError("Media unavailable", 502);
      }

      const obj = await storage.getObject(asset.storageKey);
      return new Response(new Uint8Array(obj.body), {
        headers: {
          "Content-Type":
            asset.mimeType || obj.contentType || "application/octet-stream",
          "Content-Length": String(obj.contentLength),
          "Accept-Ranges": "bytes",
          "Cache-Control": "private, max-age=3600",
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("[media] provider read failed", message.slice(0, 200));
      return jsonError("Media unavailable", 502);
    }
  }

  try {
    const filePath = resolveUnderRoot(resolveMediaRoot(), storageKey);
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const mime =
      ext === ".png"
        ? "image/png"
        : ext === ".jpg" || ext === ".jpeg"
          ? "image/jpeg"
          : ext === ".webp"
            ? "image/webp"
            : ext === ".gif"
              ? "image/gif"
              : ext === ".mp4"
                ? "video/mp4"
                : ext === ".webm"
                  ? "video/webm"
                  : asset.mimeType || "application/octet-stream";
    return new Response(data, {
      headers: {
        "Content-Type": mime,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return jsonError("Not found", 404);
  }
}
