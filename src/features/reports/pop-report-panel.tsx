"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type PopEventRow = {
  id: string;
  eventUuid: string | null;
  deviceId: string;
  deviceName: string | null;
  deviceCode: string | null;
  contentId: string | null;
  contentTitle: string | null;
  contentType: string | null;
  contentCategory: string | null;
  advertiserName: string | null;
  playlistName: string | null;
  startedAt: string;
  durationMs: number | null;
  expectedDurationMs: number | null;
  completionRatio: number | null;
  status: string;
};

type PopSummary = {
  totalEvents: number;
  totalPlayed: number;
  totalDurationSec: number;
  avgCompletionPct: number;
  uniqueDevices: number;
  uniqueContents: number;
  byCategory: Record<string, number>;
};

export function PopReportPanel({
  devices,
}: {
  devices: Array<{ id: string; name: string | null; deviceCode: string | null }>;
}) {
  const [deviceId, setDeviceId] = useState("");
  const [category, setCategory] = useState("");
  const [days, setDays] = useState("7");
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<PopSummary | null>(null);
  const [events, setEvents] = useState<PopEventRow[]>([]);

  const buildQuery = useCallback(() => {
    const qs = new URLSearchParams();
    if (deviceId) qs.set("deviceId", deviceId);
    if (category) qs.set("category", category);
    const d = Number(days);
    if (Number.isFinite(d) && d > 0) {
      const from = new Date(Date.now() - d * 86_400_000).toISOString();
      qs.set("from", from);
    }
    return qs;
  }, [deviceId, category, days]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQuery();
      const res = await fetch(`/api/admin/pop?${qs.toString()}`, {
        credentials: "include",
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        summary: PopSummary;
        events: PopEventRow[];
      };
      setSummary(data.summary);
      setEvents(data.events);
    } finally {
      setLoading(false);
    }
  }, [buildQuery]);

  useEffect(() => {
    void load();
  }, [load]);

  function exportCsv() {
    const qs = buildQuery();
    qs.set("format", "csv");
    window.location.href = `/api/admin/pop?${qs.toString()}`;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
        <div className="flex flex-wrap gap-3">
          <div>
            <label className="block text-xs font-medium text-[var(--color-muted-foreground)]">
              Período
            </label>
            <select
              value={days}
              onChange={(e) => setDays(e.target.value)}
              className="mt-1 h-9 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 text-sm"
            >
              <option value="1">Últimas 24 horas</option>
              <option value="7">Últimos 7 dias</option>
              <option value="30">Últimos 30 dias</option>
              <option value="90">Últimos 90 dias</option>
              <option value="0">Todo o histórico</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--color-muted-foreground)]">
              Ecrã
            </label>
            <select
              value={deviceId}
              onChange={(e) => setDeviceId(e.target.value)}
              className="mt-1 h-9 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 text-sm"
            >
              <option value="">Todos os ecrãs</option>
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name || d.deviceCode || d.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--color-muted-foreground)]">
              Categoria
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-1 h-9 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 text-sm"
            >
              <option value="">Todas</option>
              <option value="INSTITUTIONAL">Institucional</option>
              <option value="COMMERCIAL">Comercial (DOOH)</option>
              <option value="EMERGENCY">Emergência</option>
            </select>
          </div>
        </div>

        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void load()}
            disabled={loading}
            className="gap-1.5"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Actualizar
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={exportCsv}
            className="gap-1.5"
          >
            <Download className="h-4 w-4" />
            Exportar CSV
          </Button>
        </div>
      </div>

      {summary && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Exibições Auditadas
            </p>
            <p className="mt-1 text-2xl font-semibold text-[var(--color-foreground)]">
              {summary.totalPlayed.toLocaleString("pt-PT")}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--color-muted-foreground)]">
              {summary.totalEvents} eventos totais
            </p>
          </div>

          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Taxa Média de Conclusão
            </p>
            <p className="mt-1 text-2xl font-semibold text-emerald-700">
              {summary.avgCompletionPct}%
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--color-muted-foreground)]">
              Tempo total: {Math.round(summary.totalDurationSec / 60)} min
            </p>
          </div>

          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Ecrãs com Evidência
            </p>
            <p className="mt-1 text-2xl font-semibold text-[var(--color-foreground)]">
              {summary.uniqueDevices}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--color-muted-foreground)]">
              {summary.uniqueContents} conteúdos distintos
            </p>
          </div>

          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Distribuição Híbrida
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
              <Badge variant="muted">
                Inst: {summary.byCategory.INSTITUTIONAL ?? 0}
              </Badge>
              <Badge variant="muted">
                Com: {summary.byCategory.COMMERCIAL ?? 0}
              </Badge>
              {(summary.byCategory.EMERGENCY ?? 0) > 0 && (
                <Badge variant="muted">
                  Emerg: {summary.byCategory.EMERGENCY}
                </Badge>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--color-border)] bg-[var(--color-muted)]/30 text-xs uppercase text-[var(--color-muted-foreground)]">
            <tr>
              <th className="px-4 py-3">Data/Hora (UTC)</th>
              <th className="px-4 py-3">Ecrã</th>
              <th className="px-4 py-3">Conteúdo</th>
              <th className="px-4 py-3">Categoria</th>
              <th className="px-4 py-3">Duração</th>
              <th className="px-4 py-3">Conclusão</th>
              <th className="px-4 py-3">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-border)]">
            {events.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-10 text-center text-sm text-[var(--color-muted-foreground)]"
                >
                  {loading
                    ? "A carregar registos de Proof of Play…"
                    : "Ainda não existem exibições auditadas para este filtro."}
                </td>
              </tr>
            ) : (
              events.map((ev) => (
                <tr key={ev.id} className="hover:bg-[var(--color-muted)]/15">
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs">
                    {ev.startedAt.replace("T", " ").slice(0, 19)}
                  </td>
                  <td className="px-4 py-2.5 font-medium">
                    {ev.deviceName || ev.deviceCode || ev.deviceId.slice(0, 8)}
                  </td>
                  <td className="px-4 py-2.5">
                    <div>{ev.contentTitle || "—"}</div>
                    {ev.advertiserName && (
                      <div className="text-xs text-[var(--color-muted-foreground)]">
                        Anunciante: {ev.advertiserName}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-xs">
                    {ev.contentCategory || "INSTITUTIONAL"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                    {ev.durationMs != null
                      ? `${(ev.durationMs / 1000).toFixed(1)}s`
                      : "—"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                    {ev.completionRatio != null
                      ? `${Math.round(ev.completionRatio * 100)}%`
                      : "—"}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge variant="muted" className="text-[11px]">
                      {ev.status}
                    </Badge>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
