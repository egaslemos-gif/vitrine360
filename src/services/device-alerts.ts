/**
 * PRD Mestre v2.0 §4.5 — Proactive Device Health Alerts & Self-Healing.
 *
 * - Opens OFFLINE_CRITICAL / STORAGE_LOW / SYNC_ERROR alerts (deduplicated while OPEN).
 * - Respects tenant operating hours (`operating_hours_json`) so nocturnal power-offs
 *   in universities/schools do not trigger false offline alarms.
 * - Automatically resolves open alerts when heartbeats recover (Self-Healing).
 */

import { and, desc, eq, inArray } from "drizzle-orm";
import { format, toZonedTime } from "date-fns-tz";
import { db, ensureSchema } from "@/db";
import { deviceAlerts, devices, tenants } from "@/db/schema";
import { isWithinDailyWindow } from "@/domain/schedule-time";
import type { DeviceAlertType } from "@/domain/types";

export const DEFAULT_OFFLINE_ALERT_MINUTES = 90;
const STORAGE_LOW_MIN_FREE_BYTES = 100 * 1024 * 1024; // 100 MiB
const STORAGE_LOW_USAGE_RATIO = 0.92;

export type OperatingHours = {
  start?: string | null;
  end?: string | null;
};

export function parseOperatingHours(raw: string | null | undefined): OperatingHours | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as OperatingHours;
    if (parsed && (parsed.start || parsed.end)) {
      return { start: parsed.start ?? null, end: parsed.end ?? null };
    }
  } catch {
    /* ignore malformed json */
  }
  return null;
}

export function isWithinOperatingHours(
  operatingHoursJson: string | null | undefined,
  timezone: string | null | undefined,
  now: Date = new Date(),
): boolean {
  const hours = parseOperatingHours(operatingHoursJson);
  if (!hours || (!hours.start && !hours.end)) return true;
  const tz = timezone || "UTC";
  try {
    const zoned = toZonedTime(now, tz);
    const hhmm = format(zoned, "HH:mm");
    return isWithinDailyWindow(hhmm, hours.start ?? null, hours.end ?? null);
  } catch {
    return true;
  }
}

export async function openAlertIfMissing(params: {
  tenantId: string;
  deviceId: string;
  alertType: DeviceAlertType;
  message: string;
}): Promise<{ opened: boolean; id: string }> {
  await ensureSchema();
  const [existing] = await db
    .select({ id: deviceAlerts.id })
    .from(deviceAlerts)
    .where(
      and(
        eq(deviceAlerts.deviceId, params.deviceId),
        eq(deviceAlerts.alertType, params.alertType),
        eq(deviceAlerts.status, "OPEN"),
      ),
    )
    .limit(1);

  if (existing) {
    return { opened: false, id: existing.id };
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db.insert(deviceAlerts).values({
    id,
    tenantId: params.tenantId,
    deviceId: params.deviceId,
    alertType: params.alertType,
    status: "OPEN",
    message: params.message,
    openedAt: now,
  });
  return { opened: true, id };
}

export async function resolveOpenAlerts(
  deviceId: string,
  alertTypes: DeviceAlertType[],
): Promise<number> {
  if (!alertTypes.length) return 0;
  await ensureSchema();
  const now = new Date().toISOString();
  const res = await db
    .update(deviceAlerts)
    .set({
      status: "RESOLVED",
      resolvedAt: now,
    })
    .where(
      and(
        eq(deviceAlerts.deviceId, deviceId),
        eq(deviceAlerts.status, "OPEN"),
        inArray(deviceAlerts.alertType, alertTypes),
      ),
    );
  return typeof (res as { rowsAffected?: number }).rowsAffected === "number"
    ? (res as { rowsAffected: number }).rowsAffected
    : 0;
}

export async function evaluateStorageHealth(params: {
  tenantId: string;
  deviceId: string;
  usageBytes?: number | null;
  quotaBytes?: number | null;
}): Promise<void> {
  const { usageBytes, quotaBytes } = params;
  if (
    typeof usageBytes !== "number" ||
    typeof quotaBytes !== "number" ||
    quotaBytes <= 0
  ) {
    return;
  }
  const freeBytes = Math.max(0, quotaBytes - usageBytes);
  const ratio = usageBytes / quotaBytes;
  if (freeBytes < STORAGE_LOW_MIN_FREE_BYTES || ratio >= STORAGE_LOW_USAGE_RATIO) {
    const freeMb = Math.round(freeBytes / (1024 * 1024));
    const pct = Math.round(ratio * 100);
    await openAlertIfMissing({
      tenantId: params.tenantId,
      deviceId: params.deviceId,
      alertType: "STORAGE_LOW",
      message: `Armazenamento quase cheio (${pct}% usado, ~${freeMb} MB livres).`,
    });
  } else {
    await resolveOpenAlerts(params.deviceId, ["STORAGE_LOW"]);
  }
}

/**
 * Cron worker scan: inspects ACTIVE devices across ACTIVE tenants and opens
 * OFFLINE_CRITICAL alerts for devices exceeding `thresholdMinutes` during
 * their tenant's configured operating hours.
 */
export async function runOfflineHealthScan(
  thresholdMinutes = DEFAULT_OFFLINE_ALERT_MINUTES,
  now: Date = new Date(),
): Promise<{
  scanned: number;
  opened: number;
  skippedOutsideHours: number;
}> {
  await ensureSchema();
  const thresholdMs = Math.max(5, thresholdMinutes) * 60_000;
  const nowMs = now.getTime();

  const rows = await db
    .select({
      device: devices,
      tenant: tenants,
    })
    .from(devices)
    .innerJoin(tenants, eq(tenants.id, devices.tenantId))
    .where(and(eq(devices.status, "ACTIVE"), eq(tenants.status, "ACTIVE")));

  let opened = 0;
  let skippedOutsideHours = 0;

  for (const { device, tenant } of rows) {
    if (!device.tenantId) continue;
    const tz = device.timezone || tenant.timezone || "UTC";
    if (!isWithinOperatingHours(tenant.operatingHoursJson, tz, now)) {
      skippedOutsideHours++;
      continue;
    }

    const lastSeenMs = device.lastSeenAt ? Date.parse(device.lastSeenAt) : NaN;
    const elapsedMs = Number.isNaN(lastSeenMs)
      ? Infinity
      : Math.max(0, nowMs - lastSeenMs);

    if (elapsedMs > thresholdMs) {
      const mins = Number.isFinite(elapsedMs)
        ? Math.round(elapsedMs / 60_000)
        : null;
      const label = device.name || device.deviceCode || device.id.slice(0, 8);
      const res = await openAlertIfMissing({
        tenantId: device.tenantId,
        deviceId: device.id,
        alertType: "OFFLINE_CRITICAL",
        message:
          mins != null
            ? `Ecrã "${label}" sem comunicação há ${mins} minutos.`
            : `Ecrã "${label}" nunca enviou heartbeat após activação.`,
      });
      if (res.opened) opened++;
    }
  }

  return { scanned: rows.length, opened, skippedOutsideHours };
}

export async function listTenantAlerts(
  tenantId: string,
  status?: "OPEN" | "RESOLVED",
  limit = 100,
) {
  await ensureSchema();
  const conds = [eq(deviceAlerts.tenantId, tenantId)];
  if (status) conds.push(eq(deviceAlerts.status, status));

  return db
    .select({
      alert: deviceAlerts,
      deviceName: devices.name,
      deviceCode: devices.deviceCode,
      deviceLocation: devices.location,
    })
    .from(deviceAlerts)
    .leftJoin(devices, eq(devices.id, deviceAlerts.deviceId))
    .where(and(...conds))
    .orderBy(desc(deviceAlerts.openedAt))
    .limit(Math.min(Math.max(limit, 1), 200));
}

export async function resolveTenantAlertById(
  tenantId: string,
  alertId: string,
): Promise<boolean> {
  await ensureSchema();
  const res = await db
    .update(deviceAlerts)
    .set({ status: "RESOLVED", resolvedAt: new Date().toISOString() })
    .where(
      and(
        eq(deviceAlerts.id, alertId),
        eq(deviceAlerts.tenantId, tenantId),
        eq(deviceAlerts.status, "OPEN"),
      ),
    );
  const affected =
    typeof (res as { rowsAffected?: number }).rowsAffected === "number"
      ? (res as { rowsAffected: number }).rowsAffected
      : 0;
  return affected > 0;
}
