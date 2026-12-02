import { NextRequest } from "next/server";
import { handleApiError, jsonError, jsonOk } from "@/lib/api";
import {
  DEFAULT_OFFLINE_ALERT_MINUTES,
  runOfflineHealthScan,
} from "@/services/device-alerts";

function isAuthorizedCron(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    // Allow local dev invocation without CRON_SECRET; fail-closed in production.
    return process.env.NODE_ENV !== "production";
  }
  const auth = req.headers.get("authorization") ?? "";
  return auth === `Bearer ${secret}`;
}

export async function GET(req: NextRequest) {
  try {
    if (!isAuthorizedCron(req)) {
      return jsonError("Unauthorized", 401);
    }
    const minsParam = Number(req.nextUrl.searchParams.get("thresholdMinutes"));
    const threshold =
      Number.isFinite(minsParam) && minsParam >= 5
        ? minsParam
        : DEFAULT_OFFLINE_ALERT_MINUTES;

    const summary = await runOfflineHealthScan(threshold);
    return jsonOk({ ok: true, thresholdMinutes: threshold, ...summary });
  } catch (e) {
    return handleApiError(e);
  }
}

export const POST = GET;
