"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, HardDrive, Tv } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

export type DeviceAlertItem = {
  id: string;
  alertType: string;
  status: string;
  message: string;
  openedAt: string;
  resolvedAt: string | null;
};

function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function DeviceAlertsAndStorage({
  deviceCode,
  hardwareInfo,
  storageUsageBytes,
  storageQuotaBytes,
  alerts,
}: {
  deviceCode: string | null;
  hardwareInfo: string | null;
  storageUsageBytes: number | null;
  storageQuotaBytes: number | null;
  alerts: DeviceAlertItem[];
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const openAlerts = alerts.filter((a) => a.status === "OPEN");
  const usagePct =
    storageUsageBytes != null &&
    storageQuotaBytes != null &&
    storageQuotaBytes > 0
      ? Math.min(100, Math.round((storageUsageBytes / storageQuotaBytes) * 100))
      : null;

  async function resolveAlert(alertId: string) {
    setBusyId(alertId);
    setError(null);
    try {
      const res = await fetch("/api/admin/alerts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alertId, action: "resolve" }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "Erro ao resolver alerta");
        return;
      }
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="border border-[var(--color-border)] bg-[var(--color-surface)] shadow-none">
        <CardContent className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-foreground)]">
              <HardDrive className="h-4 w-4 text-[var(--color-primary)]" />
              Armazenamento Offline &amp; Hardware
            </div>
            {usagePct !== null ? (
              <Badge
                variant={
                  usagePct >= 90
                    ? "danger"
                    : usagePct >= 75
                      ? "warning"
                      : "success"
                }
              >
                {usagePct}% usado
              </Badge>
            ) : (
              <Badge variant="muted">Sem telemetria</Badge>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[var(--color-muted-foreground)]">
              <span>Cache local: {formatBytes(storageUsageBytes)}</span>
              <span>Quota total: {formatBytes(storageQuotaBytes)}</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-surface-muted)]">
              <div
                className={`h-full rounded-full transition-all ${
                  usagePct !== null && usagePct >= 90
                    ? "bg-red-500"
                    : usagePct !== null && usagePct >= 75
                      ? "bg-amber-500"
                      : "bg-emerald-500"
                }`}
                style={{ width: `${usagePct ?? 0}%` }}
              />
            </div>
          </div>

          {hardwareInfo ? (
            <p className="text-xs text-[var(--color-muted-foreground)]">
              <strong className="text-[var(--color-foreground)]">Hardware:</strong>{" "}
              {hardwareInfo}
            </p>
          ) : null}

          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 p-3 text-xs space-y-1.5">
            <div className="flex items-center gap-1.5 font-medium text-[var(--color-foreground)]">
              <Tv className="h-3.5 w-3.5 text-[var(--color-primary)]" />
              Modos de ligação para este ecrã
            </div>
            <p className="text-[var(--color-muted-foreground)]">
              <strong>Android TV Box / Chrome Kiosk (Offline Full + USB):</strong>{" "}
              <code className="rounded bg-[var(--color-surface)] px-1 py-0.5">/player</code>
            </p>
            <p className="text-[var(--color-muted-foreground)]">
              <strong>Smart TVs Hisense Vidaa / WebOS / Tizen (Modo Lite):</strong>{" "}
              <code className="rounded bg-[var(--color-surface)] px-1 py-0.5">/tv.html</code>
            </p>
            {deviceCode ? (
              <p className="text-[var(--color-muted-foreground)]">
                Código do dispositivo:{" "}
                <code className="rounded bg-[var(--color-surface)] px-1.5 py-0.5 font-semibold text-[var(--color-foreground)]">
                  {deviceCode}
                </code>
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card className="border border-[var(--color-border)] bg-[var(--color-surface)] shadow-none">
        <CardContent className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-foreground)]">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              Alertas de Saúde ({openAlerts.length} activos)
            </div>
            {openAlerts.length === 0 ? (
              <Badge variant="success" className="gap-1">
                <CheckCircle2 className="h-3 w-3" />
                Saudável
              </Badge>
            ) : (
              <Badge variant="danger">{openAlerts.length} em aberto</Badge>
            )}
          </div>

          {error ? (
            <p className="text-xs text-[var(--color-destructive)]">{error}</p>
          ) : null}

          {openAlerts.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--color-muted-foreground)]">
              Nenhum alerta activo para este ecrã. Quedas durante o horário de
              operação ou falta de espaço aparecerão aqui automaticamente e
              fecham-se sozinhas quando o ecrã recuperar (Self-Healing).
            </p>
          ) : (
            <ul className="space-y-2">
              {openAlerts.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-200">
                      <Badge variant="danger" className="text-[10px]">
                        {a.alertType}
                      </Badge>
                      <span>
                        {new Date(a.openedAt).toLocaleString("pt-PT")}
                      </span>
                    </div>
                    <p className="text-[var(--color-foreground)]">{a.message}</p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-[11px]"
                    disabled={busyId === a.id}
                    onClick={() => resolveAlert(a.id)}
                  >
                    {busyId === a.id ? "A fechar…" : "Resolver"}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
