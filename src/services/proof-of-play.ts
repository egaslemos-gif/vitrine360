/**
 * Proof of Play — ingest + tenant-scoped queries.
 * tenant_id / device_id are ALWAYS taken from the authenticated device.
 */

import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  contents,
  mediaAssets,
  playlists,
  proofOfPlayEvents,
  schedules,
} from "@/db/schema";
import {
  POP_BATCH_MAX,
  type ProofOfPlayStatus,
} from "@/domain/proof-of-play";

export class ProofOfPlayError extends Error {
  constructor(
    public code:
      | "TENANT_REQUIRED"
      | "BATCH_TOO_LARGE"
      | "EMPTY_BATCH"
      | "CROSS_TENANT_REF",
    message?: string,
  ) {
    super(message ?? code);
    this.name = "ProofOfPlayError";
  }
}

export type PopEventInput = {
  eventUuid?: string | null;
  contentId?: string | null;
  playlistId?: string | null;
  playlistItemId?: string | null;
  scheduleId?: string | null;
  campaignId?: string | null;
  mediaAssetId?: string | null;
  startedAt: string;
  endedAt?: string | null;
  durationMs?: number | null;
  expectedDurationMs?: number | null;
  completionRatio?: number | null;
  status: ProofOfPlayStatus;
  errorCode?: string | null;
  manifestVersion?: number | null;
  playerVersion?: string | null;
  sessionId?: string | null;
  checksum?: string | null;
  rawObservation?: Record<string, unknown> | null;
};

export type PopIngestResult = {
  accepted: number;
  duplicates: number;
  rejected: Array<{ index: number; reason: string }>;
  /** Client eventUuids safely persisted (or already deduplicated) that the player may clear from IndexedDB. */
  acknowledgedEventUuids: string[];
};

/**
 * Verify optional FK refs belong to the authenticated device's tenant.
 * Returns the set of ids that are safe to persist (others become reject reasons).
 */
async function resolveTenantOwnedRefs(
  tenantId: string,
  events: PopEventInput[],
): Promise<{
  contentOk: Set<string>;
  playlistOk: Set<string>;
  scheduleOk: Set<string>;
  mediaOk: Set<string>;
}> {
  const contentIds = [
    ...new Set(
      events
        .map((e) => e.contentId)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
  const playlistIds = [
    ...new Set(
      events
        .map((e) => e.playlistId)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
  const scheduleIds = [
    ...new Set(
      events
        .map((e) => e.scheduleId)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
  const mediaIds = [
    ...new Set(
      events
        .map((e) => e.mediaAssetId)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];

  const contentOk = new Set<string>();
  const playlistOk = new Set<string>();
  const scheduleOk = new Set<string>();
  const mediaOk = new Set<string>();

  if (contentIds.length) {
    const rows = await db
      .select({ id: contents.id })
      .from(contents)
      .where(
        and(eq(contents.tenantId, tenantId), inArray(contents.id, contentIds)),
      );
    for (const r of rows) contentOk.add(r.id);
  }
  if (playlistIds.length) {
    const rows = await db
      .select({ id: playlists.id })
      .from(playlists)
      .where(
        and(
          eq(playlists.tenantId, tenantId),
          inArray(playlists.id, playlistIds),
        ),
      );
    for (const r of rows) playlistOk.add(r.id);
  }
  if (scheduleIds.length) {
    const rows = await db
      .select({ id: schedules.id })
      .from(schedules)
      .where(
        and(
          eq(schedules.tenantId, tenantId),
          inArray(schedules.id, scheduleIds),
        ),
      );
    for (const r of rows) scheduleOk.add(r.id);
  }
  if (mediaIds.length) {
    const rows = await db
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(
        and(
          eq(mediaAssets.tenantId, tenantId),
          inArray(mediaAssets.id, mediaIds),
        ),
      );
    for (const r of rows) mediaOk.add(r.id);
  }

  return { contentOk, playlistOk, scheduleOk, mediaOk };
}

function refViolation(
  event: PopEventInput,
  owned: Awaited<ReturnType<typeof resolveTenantOwnedRefs>>,
): string | null {
  if (event.contentId && !owned.contentOk.has(event.contentId)) {
    return "CROSS_TENANT_OR_UNKNOWN_CONTENT";
  }
  if (event.playlistId && !owned.playlistOk.has(event.playlistId)) {
    return "CROSS_TENANT_OR_UNKNOWN_PLAYLIST";
  }
  if (event.scheduleId && !owned.scheduleOk.has(event.scheduleId)) {
    return "CROSS_TENANT_OR_UNKNOWN_SCHEDULE";
  }
  if (event.mediaAssetId && !owned.mediaOk.has(event.mediaAssetId)) {
    return "CROSS_TENANT_OR_UNKNOWN_MEDIA";
  }
  return null;
}

/**
 * Ingest a batch of PoP events for an authenticated device.
 * Ignores any client-supplied tenantId/deviceId.
 */
export async function ingestProofOfPlayBatch(params: {
  tenantId: string;
  deviceId: string;
  events: PopEventInput[];
}): Promise<PopIngestResult> {
  const { tenantId, deviceId, events } = params;

  if (!tenantId) {
    throw new ProofOfPlayError("TENANT_REQUIRED");
  }
  if (!events.length) {
    throw new ProofOfPlayError("EMPTY_BATCH");
  }
  if (events.length > POP_BATCH_MAX) {
    throw new ProofOfPlayError(
      "BATCH_TOO_LARGE",
      `Max ${POP_BATCH_MAX} events per batch`,
    );
  }

  const owned = await resolveTenantOwnedRefs(tenantId, events);
  const rejected: Array<{ index: number; reason: string }> = [];
  const toInsert: Array<typeof proofOfPlayEvents.$inferInsert> = [];
  const acknowledgedEventUuids: string[] = [];

  for (let i = 0; i < events.length; i++) {
    const event = events[i]!;
    const violation = refViolation(event, owned);
    if (violation) {
      rejected.push({ index: i, reason: violation });
      continue;
    }

    const cleanEventUuid =
      typeof event.eventUuid === "string" && event.eventUuid.trim().length > 0
        ? event.eventUuid.trim().slice(0, 80)
        : null;
    if (cleanEventUuid) {
      acknowledgedEventUuids.push(cleanEventUuid);
    }

    // Coalesce nullable dedupe keys to "" so SQLite UNIQUE treats retries as conflicts
    // (NULL ≠ NULL in UNIQUE indexes).
    toInsert.push({
      id: crypto.randomUUID(),
      eventUuid: cleanEventUuid,
      tenantId,
      deviceId,
      contentId: event.contentId ?? null,
      playlistId: event.playlistId ?? null,
      playlistItemId: event.playlistItemId ?? "",
      scheduleId: event.scheduleId ?? null,
      campaignId: event.campaignId ?? null,
      mediaAssetId: event.mediaAssetId ?? null,
      startedAt: event.startedAt,
      endedAt: event.endedAt ?? null,
      durationMs: event.durationMs ?? null,
      expectedDurationMs: event.expectedDurationMs ?? null,
      completionRatio: event.completionRatio ?? null,
      status: event.status,
      errorCode: event.errorCode ?? null,
      manifestVersion: event.manifestVersion ?? null,
      playerVersion: event.playerVersion ?? null,
      sessionId: event.sessionId ?? "",
      checksum: event.checksum ?? null,
      rawObservation: JSON.stringify(event.rawObservation ?? {}),
    });
  }

  let accepted = 0;
  let duplicates = 0;

  if (toInsert.length) {
    // INSERT OR IGNORE → unique pop_event_uuid_uidx / pop_dedupe_uidx skips retries from offline queue
    const result = await db
      .insert(proofOfPlayEvents)
      .values(toInsert)
      .onConflictDoNothing();
    const changes =
      typeof (result as { rowsAffected?: number }).rowsAffected === "number"
        ? (result as { rowsAffected: number }).rowsAffected
        : toInsert.length;
    accepted = changes;
    duplicates = Math.max(0, toInsert.length - changes);
  }

  return { accepted, duplicates, rejected, acknowledgedEventUuids };
}

/**
 * Tenant-scoped listing for admin / reporting. Always filters by tenantId.
 */
export async function listProofOfPlayEvents(params: {
  tenantId: string;
  deviceId?: string;
  contentId?: string;
  startedFrom?: string;
  startedTo?: string;
  limit?: number;
}) {
  const limit = Math.min(Math.max(params.limit ?? 100, 1), 500);
  const conditions = [eq(proofOfPlayEvents.tenantId, params.tenantId)];

  if (params.deviceId) {
    conditions.push(eq(proofOfPlayEvents.deviceId, params.deviceId));
  }
  if (params.contentId) {
    conditions.push(eq(proofOfPlayEvents.contentId, params.contentId));
  }
  if (params.startedFrom) {
    conditions.push(gte(proofOfPlayEvents.startedAt, params.startedFrom));
  }
  if (params.startedTo) {
    conditions.push(lte(proofOfPlayEvents.startedAt, params.startedTo));
  }

  return db
    .select()
    .from(proofOfPlayEvents)
    .where(and(...conditions))
    .orderBy(sql`${proofOfPlayEvents.startedAt} DESC`)
    .limit(limit);
}
