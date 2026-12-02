import { NextRequest } from "next/server";
import { z } from "zod";
import { handleApiError, jsonError, jsonOk } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import {
  listTenantAlerts,
  resolveTenantAlertById,
} from "@/services/device-alerts";

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession("view_dashboard");
    const statusParam = req.nextUrl.searchParams.get("status");
    const status =
      statusParam === "OPEN" || statusParam === "RESOLVED"
        ? statusParam
        : undefined;
    const rows = await listTenantAlerts(session.tenantId, status);
    return jsonOk({
      alerts: rows.map((r) => ({
        ...r.alert,
        deviceName: r.deviceName,
        deviceCode: r.deviceCode,
        deviceLocation: r.deviceLocation,
      })),
    });
  } catch (e) {
    return handleApiError(e);
  }
}

const patchSchema = z.object({
  alertId: z.string().min(1),
  action: z.literal("resolve"),
});

export async function PATCH(req: NextRequest) {
  try {
    const session = await requireSession("manage_devices");
    const body = patchSchema.parse(await req.json());
    const resolved = await resolveTenantAlertById(
      session.tenantId,
      body.alertId,
    );
    if (!resolved) {
      return jsonError("Alert not found or already resolved", 404);
    }
    return jsonOk({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}
