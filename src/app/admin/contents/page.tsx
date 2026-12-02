import Link from "next/link";
import { AccessDenied } from "@/components/access-denied";
import { requireAdminPage } from "@/lib/admin-access";
import { listContentsWithUsage } from "@/services/contents";
import { ContentListManager } from "@/features/contents/content-list-manager";
import { PageHeader } from "@/components/ui/page-header";

export default async function ContentsPage() {
  const session = await requireAdminPage("manage_contents");
  if (!session) return <AccessDenied />;
  const allContents = await listContentsWithUsage(session.tenantId);
  const contents =
    session.role === "ADVERTISER"
      ? allContents.filter((c) => c.uploadedByUserId === session.id)
      : allContents;
  const canApprove =
    session.role === "SUPER_ADMIN" ||
    session.role === "ADMIN" ||
    session.role === "OPERATOR";

  return (
    <div className="space-y-8">
      <PageHeader
        title="Conteúdos"
        description={
          session.role === "ADVERTISER"
            ? "As suas peças comerciais submetidas e estado de aprovação."
            : "Conteúdos institucionais, comerciais e de emergência do workspace."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/media"
              className="inline-flex h-10 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 text-sm font-medium text-[var(--color-foreground)] transition-colors hover:bg-[var(--color-surface-muted)] sm:h-9"
            >
              Publicar Rápido
            </Link>
            <Link
              href="/admin/contents/new"
              className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-[var(--color-primary)] px-4 text-sm font-semibold text-[var(--color-primary-foreground)] transition-colors hover:bg-[var(--color-primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ring)] sm:h-9 sm:w-auto"
            >
              + Criar Conteúdo
            </Link>
          </div>
        }
      />
      <ContentListManager contents={contents} canApprove={canApprove} />
    </div>
  );
}
