"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Megaphone,
  Sparkles,
  UploadCloud,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { uploadMediaFile } from "@/features/media/direct-upload";

type SimplePlaylist = { id: string; name: string };
type SimpleGroup = { id: string; name: string };

type QueueResult = {
  fileName: string;
  ok: boolean;
  message: string;
  warning?: string;
};

function inspectFileForTvCompatibility(file: File): string | null {
  const lower = file.name.toLowerCase();
  if (file.type.startsWith("video/") || /\.(mp4|mov|mkv|webm|avi)$/i.test(lower)) {
    if (!lower.endsWith(".mp4") && file.type !== "video/mp4") {
      return "Dica TV: prefira MP4 (H.264 + AAC) para máxima compatibilidade em Smart TVs e TV Boxes.";
    }
    if (file.size > 45 * 1024 * 1024) {
      return "Vídeo grande (>45 MB): certifique-se de que o dispositivo possui espaço livre em cache/USB.";
    }
  }
  return null;
}

export function QuickPublishPanel({
  playlists,
  groups,
}: {
  playlists: SimplePlaylist[];
  groups: SimpleGroup[];
}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<"media" | "notice">("media");
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<QueueResult[]>([]);

  // Media options
  const [playlistId, setPlaylistId] = useState<string>(
    playlists[0]?.id ?? "DEFAULT",
  );
  const [category, setCategory] = useState<"INSTITUTIONAL" | "COMMERCIAL">(
    "INSTITUTIONAL",
  );
  const [advertiserName, setAdvertiserName] = useState("");
  const [durationSec, setDurationSec] = useState(10);

  // Notice / Emergency options
  const [noticeTitle, setNoticeTitle] = useState("");
  const [noticeMessage, setNoticeMessage] = useState("");
  const [isEmergency, setIsEmergency] = useState(false);
  const [emergencyMinutes, setEmergencyMinutes] = useState(30);
  const [targetGroupId, setTargetGroupId] = useState<string>("ALL");
  const [noticeFeedback, setNoticeFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0 || busy) return;
    const files = Array.from(fileList);
    setBusy(true);
    setResults([]);

    const outcome: QueueResult[] = [];
    for (const file of files) {
      const warning = inspectFileForTvCompatibility(file) ?? undefined;
      try {
        const uploaded = await uploadMediaFile(file);
        const res = await fetch("/api/admin/quick-publish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            mode: "media",
            mediaAssetId: uploaded.id,
            category,
            advertiserName:
              category === "COMMERCIAL" ? advertiserName.trim() || null : null,
            durationSec,
            playlistId: playlistId === "NONE" ? null : playlistId,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          playlistId?: string | null;
          pendingApproval?: boolean;
        };
        if (!res.ok) {
          throw new Error(data.error || "Falha ao publicar conteúdo");
        }
        outcome.push({
          fileName: file.name,
          ok: true,
          warning,
          message: data.pendingApproval
            ? "Enviado e submetido para aprovação."
            : data.playlistId
              ? "Enviado, convertido em Conteúdo e publicado na Playlist!"
              : "Enviado e salvo na biblioteca como Conteúdo pronto.",
        });
      } catch (err) {
        outcome.push({
          fileName: file.name,
          ok: false,
          warning,
          message: err instanceof Error ? err.message : "Erro ao enviar",
        });
      }
      setResults([...outcome]);
    }

    setBusy(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
    router.refresh();
  }

  async function handlePublishNotice(e: React.FormEvent) {
    e.preventDefault();
    if (!noticeTitle.trim() || !noticeMessage.trim() || busy) return;
    setBusy(true);
    setNoticeFeedback(null);
    try {
      const res = await fetch("/api/admin/quick-publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          mode: "notice",
          title: noticeTitle.trim(),
          message: noticeMessage.trim(),
          category: isEmergency ? "EMERGENCY" : category,
          durationSec: 15,
          isEmergency,
          emergencyDurationMinutes: emergencyMinutes,
          targetType: targetGroupId === "ALL" ? "ALL" : "GROUP",
          targetId: targetGroupId === "ALL" ? null : targetGroupId,
          playlistId: isEmergency
            ? null
            : playlistId === "NONE"
              ? null
              : playlistId,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        emergency?: boolean;
      };
      if (!res.ok) {
        throw new Error(data.error || "Não foi possível publicar o aviso.");
      }
      setNoticeTitle("");
      setNoticeMessage("");
      setNoticeFeedback({
        ok: true,
        text: data.emergency
          ? "Alerta de Emergência activado! Os ecrãs alvo vão interromper a programação no próximo ciclo."
          : "Aviso criado e publicado com sucesso!",
      });
      router.refresh();
    } catch (err) {
      setNoticeFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "Erro ao publicar aviso.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-subtle)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] pb-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--color-primary)]/10 text-[var(--color-primary)]">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[var(--color-foreground)]">
              Publicação Rápida (1 Passo)
            </h2>
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Arraste imagens ou vídeos para criar e publicar directamente nos ecrãs — ou emita um aviso imediato.
            </p>
          </div>
        </div>

        <div className="flex rounded-lg border border-[var(--color-border)] bg-[var(--color-muted)]/40 p-1">
          <button
            type="button"
            onClick={() => setTab("media")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === "media"
                ? "bg-[var(--color-primary)] text-white"
                : "text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
            }`}
          >
            <UploadCloud className="h-3.5 w-3.5" />
            Enviar Mídia
          </button>
          <button
            type="button"
            onClick={() => setTab("notice")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === "notice"
                ? "bg-[var(--color-primary)] text-white"
                : "text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
            }`}
          >
            <Megaphone className="h-3.5 w-3.5" />
            Aviso / Emergência
          </button>
        </div>
      </div>

      {tab === "media" ? (
        <div className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="qp-playlist" className="text-xs">
                Publicar na Playlist
              </Label>
              <select
                id="qp-playlist"
                value={playlistId}
                onChange={(e) => setPlaylistId(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 text-sm"
              >
                <option value="DEFAULT">Playlist Padrão (Automática)</option>
                {playlists.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
                <option value="NONE">Apenas guardar na Biblioteca</option>
              </select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="qp-category" className="text-xs">
                Categoria do Conteúdo
              </Label>
              <select
                id="qp-category"
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as "INSTITUTIONAL" | "COMMERCIAL")
                }
                className="h-9 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 text-sm"
              >
                <option value="INSTITUTIONAL">Institucional (Avisos / Campus)</option>
                <option value="COMMERCIAL">Comercial (Anúncio DOOH)</option>
              </select>
            </div>

            {category === "COMMERCIAL" ? (
              <div className="space-y-1">
                <Label htmlFor="qp-adv" className="text-xs">
                  Anunciante (Opcional)
                </Label>
                <Input
                  id="qp-adv"
                  placeholder="Ex: Café Central"
                  value={advertiserName}
                  onChange={(e) => setAdvertiserName(e.target.value)}
                  className="h-9"
                />
              </div>
            ) : (
              <div className="space-y-1">
                <Label htmlFor="qp-dur" className="text-xs">
                  Duração para Imagens (seg)
                </Label>
                <Input
                  id="qp-dur"
                  type="number"
                  min={3}
                  max={120}
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value) || 10)}
                  className="h-9"
                />
              </div>
            )}

            <div className="flex items-end">
              <Button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="h-9 w-full gap-2"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <UploadCloud className="h-4 w-4" />
                )}
                {busy ? "A publicar…" : "Escolher Ficheiros"}
              </Button>
            </div>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              void handleFiles(e.dataTransfer.files);
            }}
            onClick={() => !busy && fileInputRef.current?.click()}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-7 text-center transition-colors ${
              dragOver
                ? "border-[var(--color-primary)] bg-[var(--color-primary)]/5"
                : "border-[var(--color-border)] bg-[var(--color-muted)]/20 hover:border-[var(--color-primary)]/50"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,audio/mpeg,audio/mp4"
              className="hidden"
              onChange={(e) => void handleFiles(e.target.files)}
            />
            <UploadCloud className="h-7 w-7 text-[var(--color-primary)]" />
            <p className="mt-2 text-sm font-medium text-[var(--color-foreground)]">
              Arraste imagens (JPG, PNG, WebP, GIF) ou vídeos (MP4 H.264) para aqui
            </p>
            <p className="mt-0.5 text-xs text-[var(--color-muted-foreground)]">
              Vídeos usam automaticamente a sua duração real · Suporta múltiplos ficheiros de uma vez
            </p>
          </div>

          {results.length > 0 && (
            <div className="space-y-2">
              {results.map((r, i) => (
                <div
                  key={`${r.fileName}-${i}`}
                  className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                    r.ok
                      ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                      : "border-red-200 bg-red-50/70 text-red-900"
                  }`}
                >
                  <div className="flex items-center gap-2 font-medium">
                    {r.ok ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                    )}
                    <span className="truncate">{r.fileName}</span>
                    <span className="font-normal opacity-90">— {r.message}</span>
                  </div>
                  {r.warning && (
                    <p className="mt-1 pl-6 text-[11px] text-amber-800">
                      {r.warning}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={handlePublishNotice} className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="qn-title" className="text-xs">
                Título do Aviso
              </Label>
              <Input
                id="qn-title"
                required
                placeholder="Ex: Alteração de Sala — Exame de Cálculo"
                value={noticeTitle}
                onChange={(e) => setNoticeTitle(e.target.value)}
              />
            </div>

            <div className="flex items-end gap-3">
              <label className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-red-200 bg-red-50/60 px-3 text-xs font-semibold text-red-800">
                <input
                  type="checkbox"
                  checked={isEmergency}
                  onChange={(e) => setIsEmergency(e.target.checked)}
                />
                Modo Emergência (Interromper ecrãs imediatamente)
              </label>
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="qn-msg" className="text-xs">
              Mensagem a exibir no ecrã
            </Label>
            <textarea
              id="qn-msg"
              required
              rows={3}
              placeholder="Escreva o comunicado de forma clara e legível à distância…"
              value={noticeMessage}
              onChange={(e) => setNoticeMessage(e.target.value)}
              className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-2.5 text-sm"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {isEmergency ? (
              <>
                <div className="space-y-1">
                  <Label htmlFor="qn-target" className="text-xs">
                    Ecrãs Alvo
                  </Label>
                  <select
                    id="qn-target"
                    value={targetGroupId}
                    onChange={(e) => setTargetGroupId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 text-sm"
                  >
                    <option value="ALL">Todos os ecrãs da organização</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        Grupo: {g.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="qn-mins" className="text-xs">
                    Vigência da Emergência (min)
                  </Label>
                  <Input
                    id="qn-mins"
                    type="number"
                    min={1}
                    max={1440}
                    value={emergencyMinutes}
                    onChange={(e) =>
                      setEmergencyMinutes(Number(e.target.value) || 30)
                    }
                    className="h-9"
                  />
                </div>
              </>
            ) : (
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="qn-pl" className="text-xs">
                  Adicionar à Playlist
                </Label>
                <select
                  id="qn-pl"
                  value={playlistId}
                  onChange={(e) => setPlaylistId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 text-sm"
                >
                  <option value="DEFAULT">Playlist Padrão (Automática)</option>
                  {playlists.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                  <option value="NONE">Guardar apenas em Conteúdos</option>
                </select>
              </div>
            )}

            <div className="flex items-end">
              <Button
                type="submit"
                disabled={busy}
                className={`h-9 w-full gap-2 ${
                  isEmergency ? "bg-red-600 hover:bg-red-700 text-white" : ""
                }`}
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {isEmergency ? "Emitir Emergência Agora" : "Publicar Aviso"}
              </Button>
            </div>
          </div>

          {noticeFeedback && (
            <p
              className={`rounded-lg border px-3.5 py-2 text-xs font-medium ${
                noticeFeedback.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : "border-red-200 bg-red-50 text-red-900"
              }`}
            >
              {noticeFeedback.text}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
