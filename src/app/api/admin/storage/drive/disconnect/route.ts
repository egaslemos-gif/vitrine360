import { handleApiError, jsonOk } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { disconnectTenantDrive } from "@/services/tenant-storage";

export async function POST() {
  try {
    const session = await requireSession("manage_contents");
    await disconnectTenantDrive({
      tenantId: session.tenantId,
      userId: session.id,
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}
