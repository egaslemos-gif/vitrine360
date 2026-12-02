import { handleApiError, jsonError, jsonOk } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { syncTenantDriveFolder } from "@/services/tenant-storage";

export async function POST() {
  try {
    const session = await requireSession("manage_contents");
    const summary = await syncTenantDriveFolder({
      tenantId: session.tenantId,
      userId: session.id,
    });
    return jsonOk({ ok: true, ...summary });
  } catch (e) {
    if (e instanceof Error && e.message === "DRIVE_NOT_CONNECTED") {
      return jsonError("Google Drive não está conectado para este workspace.", 400);
    }
    return handleApiError(e);
  }
}
