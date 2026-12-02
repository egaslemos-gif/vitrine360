import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/ui/page-header";
import { PopReportPanel } from "@/features/reports/pop-report-panel";
import { requireAdminPage } from "@/lib/admin-access";
import { listDevicesWithPresence } from "@/services/devices";

export default async function ProofOfPlayReportPage() {
  const session = await requireAdminPage("view_pop_reports");
  if (!session) return <AccessDenied />;

  const deviceList = await listDevicesWithPresence(session.tenantId);

  return (
    <div className="mx-auto w-full space-y-8">
      <PageHeader
        title="Auditoria Proof of Play"
        description="Evidência certificada de exibições enviadas pelos ecrãs (com deduplicação offline e exportação CSV)."
      />
      <PopReportPanel
        devices={deviceList.map((d) => ({
          id: d.id,
          name: d.name,
          deviceCode: d.deviceCode,
        }))}
      />
    </div>
  );
}
