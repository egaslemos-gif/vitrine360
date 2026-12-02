import { handleApiError, jsonOk } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { getTenantStorageStatus } from "@/services/tenant-storage";

export async function GET() {
  try {
    const session = await requireSession("manage_contents");
    const status = await getTenantStorageStatus(session.tenantId);
    return jsonOk(status);
  } catch (e) {
    return handleApiError(e);
  }
}
