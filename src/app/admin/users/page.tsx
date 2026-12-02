import { AccessDenied } from "@/components/access-denied";
import { MembersManager } from "@/features/users/members-manager";
import { requireAdminPage } from "@/lib/admin-access";
import { listWorkspaceMembers } from "@/services/members";
import { listDeviceGroups } from "@/services/device-groups";
import { PageHeader } from "@/components/ui/page-header";

export default async function MembersPage() {
  const session = await requireAdminPage("manage_users");
  if (!session) return <AccessDenied />;

  const [members, deviceGroups] = await Promise.all([
    listWorkspaceMembers(session.activeTenantId),
    listDeviceGroups(session.activeTenantId),
  ]);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Membros"
        description="Roles, anunciantes externos, editores institucionais e grupos de ecrãs permitidos."
      />
      <MembersManager
        members={members}
        deviceGroups={deviceGroups.map((g) => ({ id: g.id, name: g.name }))}
        currentUserId={session.id}
        operatorRole={session.role}
      />
    </div>
  );
}
