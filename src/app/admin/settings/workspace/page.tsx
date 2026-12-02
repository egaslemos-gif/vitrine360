import Link from "next/link";
import { AccessDenied } from "@/components/access-denied";
import { WorkspaceSettingsForm } from "@/features/workspace/workspace-settings-form";
import { requireAdminPage } from "@/lib/admin-access";
import { getTenantById } from "@/services/tenants";
import { parseOperatingHours } from "@/services/device-alerts";
import { PageHeader } from "@/components/ui/page-header";

export default async function WorkspaceSettingsPage() {
  const session = await requireAdminPage("manage_users");
  if (!session) return <AccessDenied />;
  const tenant = await getTenantById(session.activeTenantId);
  if (!tenant) return <AccessDenied title="Workspace não encontrado" />;
  const operatingHours = parseOperatingHours(tenant.operatingHoursJson);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8">
      <PageHeader
        title="Workspace"
        description={`Identidade, sector, timezone e janela de operação · /${tenant.slug}`}
      />
      <WorkspaceSettingsForm
        initialName={tenant.name}
        initialTimezone={tenant.timezone}
        initialSector={tenant.sector ?? "GENERAL"}
        initialOperatingStart={operatingHours?.start ?? ""}
        initialOperatingEnd={operatingHours?.end ?? ""}
      />
      <Link
        href="/admin/settings"
        className="inline-block text-sm text-[var(--color-primary)] underline-offset-2 hover:underline"
      >
        Definições do sistema
      </Link>
    </div>
  );
}
