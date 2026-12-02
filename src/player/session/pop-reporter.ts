/**
 * PRD Mestre v2.0 §4.4 — Offline-First Proof of Play (PoP) client reporter.
 *
 * - Records every completed/partial/skipped/error playback slot into IndexedDB (`pop_queue`)
 *   with a client-generated UUID v4 (`eventUuid`) for server idempotency.
 * - Flushes batches to `POST /api/device/pop` every 2 minutes OR whenever the queue reaches
 *   20 events (and immediately on `online` recovery).
 * - Never blocks playback and only deletes `eventUuid`s explicitly acknowledged by the server.
 */

import {
  ackPopEvents,
  countPendingPopEvents,
  enqueuePopEvent,
  getConfig,
  listPendingPopEvents,
  type QueuedPopEvent,
} from "@/player/cache/indexed-db";

export const POP_FLUSH_THRESHOLD = 20;
export const POP_FLUSH_INTERVAL_MS = 120_000;
const POP_BATCH_SIZE = 50;

function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `pop-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

let flushInFlight = false;

export async function recordProofOfPlay(params: {
  contentId: string | null;
  playlistId: string | null;
  playlistItemId: string | null;
  scheduleId?: string | null;
  mediaAssetId?: string | null;
  startedAtMs: number;
  endedAtMs: number;
  expectedDurationMs: number;
  status?: "PLAYED" | "PARTIAL" | "SKIPPED" | "ERROR";
  errorCode?: string | null;
  manifestVersion?: number | null;
  playerVersion?: string | null;
  sessionId?: string | null;
  checksum?: string | null;
}): Promise<void> {
  try {
    const durationMs = Math.max(0, Math.round(params.endedAtMs - params.startedAtMs));
    const expected = Math.max(0, Math.round(params.expectedDurationMs || 0));
    const rawRatio =
      expected > 0 ? Math.min(1, Math.max(0, durationMs / expected)) : 1;
    const completionRatio = Math.round(rawRatio * 1000) / 1000;

    const derivedStatus: QueuedPopEvent["status"] =
      params.status ??
      (expected > 0 && completionRatio < 0.8 ? "PARTIAL" : "PLAYED");

    const event: QueuedPopEvent = {
      eventUuid: generateUuid(),
      contentId: params.contentId,
      playlistId: params.playlistId,
      playlistItemId: params.playlistItemId,
      scheduleId: params.scheduleId ?? null,
      mediaAssetId: params.mediaAssetId ?? null,
      startedAt: new Date(params.startedAtMs).toISOString(),
      endedAt: new Date(params.endedAtMs).toISOString(),
      durationMs,
      expectedDurationMs: expected || durationMs,
      completionRatio,
      status: derivedStatus,
      errorCode: params.errorCode ?? null,
      manifestVersion: params.manifestVersion ?? null,
      playerVersion: params.playerVersion ?? null,
      sessionId: params.sessionId ?? null,
      checksum: params.checksum ?? null,
    };

    await enqueuePopEvent(event);

    if (typeof navigator !== "undefined" && navigator.onLine) {
      const pending = await countPendingPopEvents();
      if (pending >= POP_FLUSH_THRESHOLD) {
        void flushProofOfPlayQueue();
      }
    }
  } catch {
    /* failure isolation — PoP must never break playback */
  }
}

export async function flushProofOfPlayQueue(): Promise<{
  sent: number;
  acknowledged: number;
}> {
  if (flushInFlight) return { sent: 0, acknowledged: 0 };
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { sent: 0, acknowledged: 0 };
  }

  flushInFlight = true;
  try {
    const config = await getConfig();
    if (!config?.deviceToken) return { sent: 0, acknowledged: 0 };

    const pending = await listPendingPopEvents(POP_BATCH_SIZE);
    if (!pending.length) return { sent: 0, acknowledged: 0 };

    const res = await fetch("/api/device/pop", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.deviceToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ events: pending }),
    });

    if (!res.ok) {
      return { sent: pending.length, acknowledged: 0 };
    }

    const data = (await res.json()) as {
      acknowledgedEventUuids?: string[];
      rejected?: Array<{ index: number; reason: string }>;
    };

    const toAck = new Set<string>(data.acknowledgedEventUuids ?? []);
    // Permanently rejected events (e.g. deleted content/playlist) must also be evicted
    // so they don't block the queue forever.
    for (const rej of data.rejected ?? []) {
      const item = pending[rej.index];
      if (item?.eventUuid) toAck.add(item.eventUuid);
    }

    const ackList = Array.from(toAck);
    if (ackList.length) {
      await ackPopEvents(ackList);
    }

    return { sent: pending.length, acknowledged: ackList.length };
  } catch {
    return { sent: 0, acknowledged: 0 };
  } finally {
    flushInFlight = false;
  }
}
