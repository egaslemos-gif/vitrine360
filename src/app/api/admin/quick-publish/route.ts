import { NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, ensureSchema } from "@/db";
import { mediaAssets } from "@/db/schema";
import { CONTENT_CATEGORIES } from "@/domain/types";
import { handleApiError, jsonError, jsonOk } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { createContent, createContentSchema } from "@/services/contents";
import { getOrCreateDefaultPlaylistId } from "@/services/devices";
import { addPlaylistItem } from "@/services/playlists";
import { createSchedule } from "@/services/schedules";

const mediaQuickSchema = z.object({
  mode: z.literal("media"),
  mediaAssetId: z.string().min(1),
  title: z.string().min(1).max(200).optional(),
  category: z.enum(CONTENT_CATEGORIES).default("INSTITUTIONAL"),
  advertiserName: z.string().max(160).nullable().optional(),
  durationSec: z.number().min(0).max(600).optional(),
  /** Playlist ID, "DEFAULT" (workspace default playlist), or null/empty (library only). */
  playlistId: z.string().nullable().optional(),
  transition: z.enum(["fade", "slide-left", "zoom", "cut"]).default("fade"),
});

const noticeQuickSchema = z.object({
  mode: z.literal("notice"),
  title: z.string().min(1).max(200),
  message: z.string().min(1).max(2000),
  category: z.enum(CONTENT_CATEGORIES).default("INSTITUTIONAL"),
  durationSec: z.number().min(5).max(300).default(15),
  /** When true, creates an active EMERGENCY schedule interrupting target screens immediately. */
  isEmergency: z.boolean().default(false),
  emergencyDurationMinutes: z.number().int().min(1).max(1440).default(30),
  targetType: z.enum(["ALL", "GROUP", "DEVICE"]).default("ALL"),
  targetId: z.string().nullable().optional(),
  playlistId: z.string().nullable().optional(),
});

const bodySchema = z.discriminatedUnion("mode", [
  mediaQuickSchema,
  noticeQuickSchema,
]);

export async function POST(req: NextRequest) {
  try {
    const session = await requireSession("manage_contents");
    await ensureSchema();
    const body = bodySchema.parse(await req.json());

    if (body.mode === "media") {
      const [asset] = await db
        .select()
        .from(mediaAssets)
        .where(
          and(
            eq(mediaAssets.id, body.mediaAssetId),
            eq(mediaAssets.tenantId, session.tenantId),
          ),
        )
        .limit(1);

      if (!asset) {
        return jsonError("Ficheiro de media não encontrado.", 404);
      }

      const contentType = asset.mimeType.startsWith("video/")
        ? "VIDEO"
        : asset.mimeType.startsWith("audio/")
          ? "AUDIO"
          : "IMAGE";

      const defaultTitle = asset.fileName.replace(/\.[^.]+$/, "").slice(0, 180) || asset.fileName;
      const durationMs =
        contentType === "VIDEO" || contentType === "AUDIO"
          ? 0
          : Math.round((body.durationSec ?? 10) * 1000);

      const isAdvertiser = session.role === "ADVERTISER";

      const contentId = await createContent(
        createContentSchema.parse({
          type: contentType,
          title: body.title?.trim() || defaultTitle,
          category: isAdvertiser ? "COMMERCIAL" : body.category,
          advertiserName: body.advertiserName ?? null,
          approvalStatus: isAdvertiser ? "PENDING" : "APPROVED",
          durationMs,
          status: "ACTIVE",
          payload: {},
          mediaAssetId: asset.id,
        }),
        session.tenantId,
        session.id,
      );

      let targetPlaylistId: string | null = null;
      let playlistItemId: string | null = null;

      if (!isAdvertiser && body.playlistId) {
        targetPlaylistId =
          body.playlistId === "DEFAULT"
            ? await getOrCreateDefaultPlaylistId(session.tenantId)
            : body.playlistId;

        const addedId = await addPlaylistItem({
          playlistId: targetPlaylistId,
          contentId,
          tenantId: session.tenantId,
          transition: body.transition,
          userId: session.id,
        });
        playlistItemId = addedId;
      }

      return jsonOk({
        ok: true,
        contentId,
        playlistId: targetPlaylistId,
        playlistItemId,
        pendingApproval: isAdvertiser,
      });
    }

    // mode === "notice"
    const isEmergency = body.isEmergency || body.category === "EMERGENCY";
    const contentId = await createContent(
      createContentSchema.parse({
        type: "NOTICE",
        title: body.title.trim(),
        category: isEmergency ? "EMERGENCY" : body.category,
        approvalStatus: session.role === "ADVERTISER" ? "PENDING" : "APPROVED",
        durationMs: Math.round(body.durationSec * 1000),
        status: "ACTIVE",
        payload: {
          message: body.message.trim(),
          variant: isEmergency ? "urgent" : "info",
        },
      }),
      session.tenantId,
      session.id,
    );

    if (isEmergency && session.role !== "ADVERTISER") {
      const now = new Date();
      const end = new Date(
        now.getTime() + body.emergencyDurationMinutes * 60_000,
      );
      const scheduleId = await createSchedule(
        {
          name: `EMERGÊNCIA: ${body.title.trim()}`.slice(0, 180),
          contentId,
          priority: "EMERGENCY",
          startAt: now.toISOString(),
          endAt: end.toISOString(),
          daysOfWeek: [],
          active: true,
          targets: [
            {
              targetType: body.targetType,
              targetId: body.targetType === "ALL" ? null : (body.targetId ?? null),
            },
          ],
        },
        session.tenantId,
        session.id,
      );
      return jsonOk({
        ok: true,
        contentId,
        scheduleId,
        emergency: true,
      });
    }

    let targetPlaylistId: string | null = null;
    let playlistItemId: string | null = null;
    if (session.role !== "ADVERTISER" && body.playlistId) {
      targetPlaylistId =
        body.playlistId === "DEFAULT"
          ? await getOrCreateDefaultPlaylistId(session.tenantId)
          : body.playlistId;

      const addedId = await addPlaylistItem({
        playlistId: targetPlaylistId,
        contentId,
        tenantId: session.tenantId,
        userId: session.id,
      });
      playlistItemId = addedId;
    }

    return jsonOk({
      ok: true,
      contentId,
      playlistId: targetPlaylistId,
      playlistItemId,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
