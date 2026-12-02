import { NextRequest } from "next/server";
import { z } from "zod";
import {
  enforceRateLimit,
  handleApiError,
  jsonError,
  jsonOk,
} from "@/lib/api";
import {
  POP_BATCH_MAX,
  PROOF_OF_PLAY_STATUSES,
} from "@/domain/proof-of-play";
import { authenticateDevice } from "@/services/devices";
import {
  ingestProofOfPlayBatch,
  ProofOfPlayError,
} from "@/services/proof-of-play";
import { ensureSchema } from "@/db";

const eventSchema = z.object({
  /** Client UUID v4 for idempotent offline queue acknowledgement. */
  eventUuid: z.string().min(8).max(80).nullable().optional(),
  /** Ignored if present — tenant/device come from the Bearer token only. */
  tenantId: z.string().optional(),
  deviceId: z.string().optional(),
  contentId: z.string().nullable().optional(),
  playlistId: z.string().nullable().optional(),
  playlistItemId: z.string().nullable().optional(),
  scheduleId: z.string().nullable().optional(),
  campaignId: z.string().nullable().optional(),
  mediaAssetId: z.string().nullable().optional(),
  startedAt: z.string().min(1).max(64),
  endedAt: z.string().max(64).nullable().optional(),
  durationMs: z.number().int().nonnegative().nullable().optional(),
  expectedDurationMs: z.number().int().nonnegative().nullable().optional(),
  completionRatio: z.number().min(0).max(1).nullable().optional(),
  status: z.enum(PROOF_OF_PLAY_STATUSES),
  errorCode: z.string().max(80).nullable().optional(),
  manifestVersion: z.number().int().nullable().optional(),
  playerVersion: z.string().max(64).nullable().optional(),
  sessionId: z.string().max(80).nullable().optional(),
  checksum: z.string().max(128).nullable().optional(),
  rawObservation: z.record(z.string(), z.unknown()).nullable().optional(),
});

const bodySchema = z.object({
  events: z.array(eventSchema).min(1).max(POP_BATCH_MAX),
});

export async function POST(req: NextRequest) {
  try {
    const limited = enforceRateLimit(req, "device-pop", 60, 60_000);
    if (limited) return limited;

    const device = await authenticateDevice(req.headers.get("authorization"));
    if (!device || !device.tenantId) {
      return jsonError("Unauthorized", 401);
    }

    await ensureSchema();

    const body = bodySchema.parse(await req.json());
    const result = await ingestProofOfPlayBatch({
      tenantId: device.tenantId,
      deviceId: device.id,
      events: body.events,
    });

    return jsonOk(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    if (e instanceof ProofOfPlayError) {
      const status =
        e.code === "BATCH_TOO_LARGE" || e.code === "EMPTY_BATCH"
          ? 400
          : e.code === "TENANT_REQUIRED"
            ? 401
            : 400;
      return jsonError(e.code, status);
    }
    return handleApiError(e);
  }
}
