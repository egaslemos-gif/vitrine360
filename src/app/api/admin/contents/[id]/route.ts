import { NextRequest } from "next/server";
import { requireSession } from "@/lib/auth";
import { handleApiError, jsonError, jsonOk } from "@/lib/api";
import {
  getContent,
  updateContent,
  deleteContent,
  updateContentSchema,
} from "@/services/contents";

const APPROVER_ROLES = new Set(["SUPER_ADMIN", "ADMIN", "OPERATOR"]);

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession("manage_contents");
    const id = (await params).id;
    const body = updateContentSchema.parse(await req.json());

    if (session.role === "ADVERTISER") {
      const existing = await getContent(id, session.tenantId);
      if (!existing || existing.uploadedByUserId !== session.id) {
        return jsonError("Só pode editar conteúdos submetidos por si.", 403);
      }
      // Advertisers cannot self-approve or escalate category out of COMMERCIAL
      body.approvalStatus = "PENDING";
      body.category = "COMMERCIAL";
    } else if (
      body.approvalStatus !== undefined &&
      !APPROVER_ROLES.has(session.role)
    ) {
      return jsonError(
        "Apenas administradores ou operadores podem aprovar/rejeitar conteúdos.",
        403,
      );
    }

    await updateContent(id, body, session.tenantId, session.id);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession("manage_contents");
    const id = (await params).id;
    if (session.role === "ADVERTISER") {
      const existing = await getContent(id, session.tenantId);
      if (!existing || existing.uploadedByUserId !== session.id) {
        return jsonError("Só pode eliminar conteúdos submetidos por si.", 403);
      }
    }

    await deleteContent(id, session.tenantId, session.id);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleApiError(e);
  }
}
