"use client";

import { useCallback, useEffect, useState } from "react";
import { Cloud, Link2Off, Loader2, RefreshCw } from "lucide-react";

type DriveStatus = {
  enabled: boolean;
  provider: string;
  status: string;
  googleAccountEmail: string | null;
  googleFolderId: string | null;
  connectedAt: string | null;
  lastError: string | null;
  folderPickerRequired: boolean;
  folderMode?: "app_created" | "none";
};

function messageFromQuery(): string | null {
  if (typeof window === "undefined") return null;
  const drive = new URLSearchParams(window.location.search).get("drive");
  if (drive === "connected") {
    return "Google Drive ligado. Pasta dedicada criada automaticamente.";
  }
  if (drive === "state_mismatch") return "Falha CSRF/state — tente novamente.";
  if (drive === "connect_failed") {
    return "Falha ao ligar Drive (scopes, identidade ou criação da pasta).";
  }
  if (drive === "disabled") return "TENANT_DRIVE_ENABLED está desligado.";
  return null;
}

export function DriveConnectPanel() {
  const [status, setStatus] = useState<DriveStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(() => messageFromQuery());

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/storage/drive/status", {
      credentials: "include",
    });
    if (!res.ok) {
      setStatus(null);
      return;
    }
    setStatus((await res.json()) as DriveStatus);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function syncFolder() {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/storage/drive/sync", {
        method: "POST",
        credentials: "include",
      });
      const data = (await res.json()) as {
        imported?: number;
        scanned?: number;
        skipped?: number;
        error?: string;
      };
      if (!res.ok) {
        setMessage(data.error || "Falha ao sincronizar pasta do Google Drive.");
        return;
      }
      setMessage(
        `Pasta sincronizada: ${data.imported ?? 0} novo(s) ficheiro(s) importado(s) de ${data.scanned ?? 0} analisado(s).`,
      );
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await fetch("/api/admin/storage/drive/disconnect", {
        method: "POST",
        credentials: "include",
      });
      setMessage(
        "Drive desligado. Assets Drive existentes não foram migrados — a reprodução desses ficheiros devolve erro até religar ou reenviar para o armazenamento da plataforma.",
      );
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (!status) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4 text-sm text-[var(--color-muted-foreground)]">
        A carregar estado do Google Drive…
      </div>
    );
  }

  if (!status.enabled) {
    return (
      <div className="rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4">
        <p className="text-sm font-semibold text-[var(--color-foreground)]">
          Google Drive (por tenant)
        </p>
        <p className="mt-1 text-[13px] text-[var(--color-muted-foreground)]">
          Desactivado. Defina <code className="text-xs">TENANT_DRIVE_ENABLED=true</code>{" "}
          em desenvolvimento local para ligar. Pastas existentes no Drive do
          utilizador não são importadas — a app cria uma pasta dedicada.
        </p>
      </div>
    );
  }

  const connected = status.status === "CONNECTED";

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4 shadow-[var(--shadow-subtle)]">
      <div className="flex items-start gap-4">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
          <Cloud className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <p className="text-sm font-semibold text-[var(--color-foreground)]">
              Google Drive (workspace)
            </p>
            <p className="mt-0.5 text-[13px] text-[var(--color-muted-foreground)]">
              Scope <code className="text-xs">drive.file</code>. Após OAuth, a
              Vitrine360 cria automaticamente uma pasta dedicada na conta
              autorizada. Ficheiros privados; o player usa o proxy autenticado.
              Assets locais/R2 existentes não são migrados.
            </p>
          </div>

          <dl className="grid gap-1 text-[13px] sm:grid-cols-2">
            <div>
              <dt className="text-[var(--color-muted-foreground)]">Estado</dt>
              <dd className="font-medium">{status.status}</dd>
            </div>
            <div>
              <dt className="text-[var(--color-muted-foreground)]">Conta</dt>
              <dd className="font-medium truncate">
                {status.googleAccountEmail ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--color-muted-foreground)]">Pasta (app)</dt>
              <dd className="font-mono text-xs truncate">
                {status.googleFolderId ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--color-muted-foreground)]">Modo</dt>
              <dd className="font-medium">
                {status.folderMode === "app_created"
                  ? "Pasta criada pela app"
                  : "—"}
              </dd>
            </div>
          </dl>

          {status.lastError && (
            <p className="text-xs text-amber-700">{status.lastError}</p>
          )}
          {message && (
            <p className="text-xs text-[var(--color-primary)]">{message}</p>
          )}

          <div className="flex flex-wrap gap-2">
            {!connected ? (
              <a
                href="/api/admin/storage/drive/connect"
                className="inline-flex items-center gap-2 rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-medium text-white"
              >
                Ligar Google Drive
              </a>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void syncFolder()}
                  className="inline-flex items-center gap-2 rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-medium text-white disabled:opacity-60"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCw className="h-4 w-4" />
                  )}
                  Sincronizar Pasta
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void disconnect()}
                  className="inline-flex items-center gap-2 rounded-md border border-[var(--color-border)] px-3 py-2 text-sm"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Link2Off className="h-4 w-4" />
                  )}
                  Desligar
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
