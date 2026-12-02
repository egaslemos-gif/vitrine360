"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import {
  fieldStackClass,
  formShellClass,
  nativeSelectClass,
} from "@/components/ui/field";
import { TENANT_SECTORS } from "@/domain/types";

const COMMON_TIMEZONES = [
  "Africa/Maputo",
  "UTC",
  "Africa/Johannesburg",
  "Europe/Lisbon",
  "Europe/London",
  "America/Sao_Paulo",
  "America/New_York",
];

const SECTOR_LABELS: Record<string, string> = {
  GENERAL: "Geral / Multissetor",
  UNIVERSITY: "Universidade / Instituição de Ensino",
  CLINIC: "Clínica / Hospital",
  RETAIL: "Retalho / Loja / Supermercado",
  CORPORATE: "Corporativo / Escritórios",
};

export function WorkspaceSettingsForm({
  initialName,
  initialTimezone,
  initialSector = "GENERAL",
  initialOperatingStart = "",
  initialOperatingEnd = "",
}: {
  initialName: string;
  initialTimezone: string;
  initialSector?: string;
  initialOperatingStart?: string;
  initialOperatingEnd?: string;
}) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [timezone, setTimezone] = useState(initialTimezone);
  const [sector, setSector] = useState(initialSector);
  const [opStart, setOpStart] = useState(initialOperatingStart);
  const [opEnd, setOpEnd] = useState(initialOperatingEnd);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);

  const zones = COMMON_TIMEZONES.includes(initialTimezone)
    ? COMMON_TIMEZONES
    : [initialTimezone, ...COMMON_TIMEZONES];

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    setSaved(false);
    const operatingHours =
      opStart || opEnd
        ? { start: opStart || null, end: opEnd || null }
        : null;
    const res = await fetch("/api/admin/workspace", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, timezone, sector, operatingHours }),
    });
    setPending(false);
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setError(data.error ?? "Erro ao guardar");
      return;
    }
    setSaved(true);
    router.refresh();
  }

  return (
    <Card className={formShellClass}>
      <CardContent className="block w-full p-6">
        <form onSubmit={onSubmit} className="block w-full min-w-0 space-y-5">
          <div className={fieldStackClass}>
            <Label htmlFor="ws-name">Nome do workspace</Label>
            <Input
              id="ws-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              required
              autoComplete="organization"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className={fieldStackClass}>
              <Label htmlFor="ws-sector">Sector da organização</Label>
              <select
                id="ws-sector"
                className={nativeSelectClass}
                value={sector}
                onChange={(e) => setSector(e.target.value)}
              >
                {TENANT_SECTORS.map((s) => (
                  <option key={s} value={s}>
                    {SECTOR_LABELS[s] ?? s}
                  </option>
                ))}
              </select>
            </div>
            <div className={fieldStackClass}>
              <Label htmlFor="ws-tz">Timezone</Label>
              <select
                id="ws-tz"
                className={nativeSelectClass}
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
              >
                {zones.map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 p-4 space-y-3">
            <div>
              <Label className="text-sm font-semibold">
                Horário de operação dos ecrãs (opcional)
              </Label>
              <p className="mt-0.5 text-xs text-[var(--color-muted-foreground)]">
                Fora desta janela (ex.: noite em universidades ou clínicas), os
                alertas de ecrã offline são suspensos para evitar falsos
                positivos quando as TVs são desligadas da tomada. Deixe vazio
                para monitorização 24h.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className={fieldStackClass}>
                <Label htmlFor="ws-op-start">Início do expediente</Label>
                <Input
                  id="ws-op-start"
                  type="time"
                  value={opStart}
                  onChange={(e) => setOpStart(e.target.value)}
                />
              </div>
              <div className={fieldStackClass}>
                <Label htmlFor="ws-op-end">Fim do expediente</Label>
                <Input
                  id="ws-op-end"
                  type="time"
                  value={opEnd}
                  onChange={(e) => setOpEnd(e.target.value)}
                />
              </div>
            </div>
            {(opStart || opEnd) ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setOpStart("");
                  setOpEnd("");
                }}
              >
                Limpar horário (monitorizar 24h)
              </Button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button type="submit" disabled={pending}>
              {pending ? "A guardar…" : "Guardar"}
            </Button>
            {saved ? (
              <p className="text-sm text-[var(--color-success)]">Guardado.</p>
            ) : null}
            {error ? (
              <p className="text-sm text-[var(--color-destructive)]">{error}</p>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
