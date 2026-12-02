"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

/**
 * Desativa / reativa um ecrã. Ecrãs DISABLED saem da monitorização de saúde
 * (o scanner só considera status ACTIVE) e deixam de gerar alertas OFFLINE.
 */
export function DeviceStatusToggle({
  deviceId,
  status,
}: {
  deviceId: string;
  status: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isDisabled = status === "DISABLED";
  const nextStatus = isDisabled ? "ACTIVE" : "DISABLED";

  async function handleClick() {
    const message = isDisabled
      ? "Reativar este ecrã? Voltará a ser monitorizado."
      : "Desativar este ecrã? Deixa de ser monitorizado e não gera alertas OFFLINE.";
    if (!window.confirm(message)) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/devices/${deviceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_status", status: nextStatus }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Não foi possível alterar o estado do ecrã.");
      }
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Ocorreu um erro desconhecido.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Button
        type="button"
        variant={isDisabled ? "secondary" : "outline"}
        onClick={handleClick}
        disabled={loading}
      >
        {loading
          ? "A guardar…"
          : isDisabled
            ? "Reativar ecrã"
            : "Desativar ecrã"}
      </Button>
      {error ? (
        <p role="alert" className="text-xs text-[var(--color-destructive)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
