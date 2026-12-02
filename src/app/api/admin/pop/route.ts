import { NextRequest } from "next/server";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { db, ensureSchema } from "@/db";
import { contents, devices, playlists, proofOfPlayEvents } from "@/db/schema";
import { handleApiError, jsonOk } from "@/lib/api";
import { requireSession } from "@/lib/auth";

function csvCell(value: unknown): string {
  const s = value == null ? "" : String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession("view_pop_reports");
    await ensureSchema();

    const sp = req.nextUrl.searchParams;
    const deviceId = sp.get("deviceId") || undefined;
    const contentId = sp.get("contentId") || undefined;
    const category = sp.get("category") || undefined;
    const from = sp.get("from") || undefined;
    const to = sp.get("to") || undefined;
    const format = sp.get("format") || "json";
    const limit = Math.min(
      Math.max(Number(sp.get("limit") ?? 250) || 250, 1),
      2000,
    );

    const conditions = [eq(proofOfPlayEvents.tenantId, session.tenantId)];
    if (deviceId) conditions.push(eq(proofOfPlayEvents.deviceId, deviceId));
    if (contentId) conditions.push(eq(proofOfPlayEvents.contentId, contentId));
    if (from) conditions.push(gte(proofOfPlayEvents.startedAt, from));
    if (to) conditions.push(lte(proofOfPlayEvents.startedAt, to));
    if (category) conditions.push(eq(contents.category, category));
    // ADVERTISER role sees ONLY Proof of Play for their own uploaded contents
    if (session.role === "ADVERTISER") {
      conditions.push(eq(contents.uploadedByUserId, session.id));
    }

    const rows = await db
      .select({
        id: proofOfPlayEvents.id,
        eventUuid: proofOfPlayEvents.eventUuid,
        deviceId: proofOfPlayEvents.deviceId,
        deviceName: devices.name,
        deviceCode: devices.deviceCode,
        deviceLocation: devices.location,
        contentId: proofOfPlayEvents.contentId,
        contentTitle: contents.title,
        contentType: contents.type,
        contentCategory: contents.category,
        advertiserName: contents.advertiserName,
        playlistId: proofOfPlayEvents.playlistId,
        playlistName: playlists.name,
        startedAt: proofOfPlayEvents.startedAt,
        endedAt: proofOfPlayEvents.endedAt,
        durationMs: proofOfPlayEvents.durationMs,
        expectedDurationMs: proofOfPlayEvents.expectedDurationMs,
        completionRatio: proofOfPlayEvents.completionRatio,
        status: proofOfPlayEvents.status,
        errorCode: proofOfPlayEvents.errorCode,
      })
      .from(proofOfPlayEvents)
      .leftJoin(devices, eq(devices.id, proofOfPlayEvents.deviceId))
      .leftJoin(contents, eq(contents.id, proofOfPlayEvents.contentId))
      .leftJoin(playlists, eq(playlists.id, proofOfPlayEvents.playlistId))
      .where(and(...conditions))
      .orderBy(desc(proofOfPlayEvents.startedAt))
      .limit(limit);

    if (format === "csv") {
      const header = [
        "event_uuid",
        "started_at",
        "ended_at",
        "device_name",
        "device_code",
        "location",
        "content_title",
        "category",
        "advertiser",
        "playlist",
        "duration_ms",
        "expected_duration_ms",
        "completion_ratio",
        "status",
      ];
      const lines = [
        header.join(","),
        ...rows.map((r) =>
          [
            r.eventUuid ?? r.id,
            r.startedAt,
            r.endedAt ?? "",
            r.deviceName ?? "",
            r.deviceCode ?? "",
            r.deviceLocation ?? "",
            r.contentTitle ?? "",
            r.contentCategory ?? "",
            r.advertiserName ?? "",
            r.playlistName ?? "",
            r.durationMs ?? 0,
            r.expectedDurationMs ?? 0,
            r.completionRatio ?? 0,
            r.status,
          ]
            .map(csvCell)
            .join(","),
        ),
      ];
      return new Response(lines.join("\n"), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="proof-of-play-${new Date().toISOString().slice(0, 10)}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    // Aggregate KPIs
    let totalPlayed = 0;
    let totalDurationMs = 0;
    let completionSum = 0;
    let completionCount = 0;
    const uniqueDevices = new Set<string>();
    const uniqueContents = new Set<string>();
    const byCategory: Record<string, number> = {};

    for (const r of rows) {
      if (r.status === "PLAYED" || r.status === "PARTIAL") totalPlayed++;
      totalDurationMs += r.durationMs ?? 0;
      if (typeof r.completionRatio === "number") {
        completionSum += r.completionRatio;
        completionCount++;
      }
      uniqueDevices.add(r.deviceId);
      if (r.contentId) uniqueContents.add(r.contentId);
      const cat = r.contentCategory || "INSTITUTIONAL";
      byCategory[cat] = (byCategory[cat] ?? 0) + 1;
    }

    return jsonOk({
      summary: {
        totalEvents: rows.length,
        totalPlayed,
        totalDurationSec: Math.round(totalDurationMs / 1000),
        avgCompletionPct:
          completionCount > 0
            ? Math.round((completionSum / completionCount) * 100)
            : 0,
        uniqueDevices: uniqueDevices.size,
        uniqueContents: uniqueContents.size,
        byCategory,
      },
      events: rows,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
