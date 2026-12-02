import Link from "next/link";
import { AccessDenied } from "@/components/access-denied";
import { requireAdminPage } from "@/lib/admin-access";
import { listMediaAssetsWithUsage } from "@/services/contents";
import { listPlaylists } from "@/services/playlists";
import { listDeviceGroups } from "@/services/device-groups";
import { MediaLibrary } from "@/features/media/media-library";
import { QuickPublishPanel } from "@/features/media/quick-publish-panel";
import { PageHeader } from "@/components/ui/page-header";

export default async function MediaPage() {
  const session = await requireAdminPage("manage_contents");
  if (!session) return <AccessDenied />;

  const [assets, playlists, groups] = await Promise.all([
    listMediaAssetsWithUsage(session.tenantId),
    listPlaylists(session.tenantId),
    listDeviceGroups(session.tenantId),
  ]);

  return (
    <div className="mx-auto w-full space-y-8">
      <PageHeader
        title="Media & Publicação Rápida"
        description="Envie imagens, vídeos ou avisos e publique directamente nos ecrãs em 1 passo."
        actions={
          <Link
            href="/admin/contents/new"
            className="inline-flex h-9 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 text-sm font-semibold text-[var(--color-foreground)] transition-colors hover:bg-[var(--color-muted)]"
          >
            Studio Avançado / Templates
          </Link>
        }
      />

      <QuickPublishPanel
        playlists={playlists.map((p) => ({ id: p.id, name: p.name }))}
        groups={groups.map((g) => ({ id: g.id, name: g.name }))}
      />

      <MediaLibrary
        canDelete
        assets={assets.map((a) => ({
          id: a.id,
          fileName: a.fileName,
          mimeType: a.mimeType,
          fileSize: a.fileSize,
          url: a.url,
          checksum: a.checksum,
          createdAt: a.createdAt,
          storageProvider: a.storageProvider,
          usageCount: a.usageCount,
        }))}
      />
    </div>
  );
}
