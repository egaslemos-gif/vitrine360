import { db, type AllocationTx } from "@/db";
import { activityLogs } from "@/db/schema";

/**
 * Regista um evento de auditoria.
 *
 * Semântica transaccional (PLAYLIST-ATOMICITY):
 * - Com `tx`: o insert corre na transacção do chamador → auditoria ATÓMICA
 *   com a alteração (commit juntos, rollback juntos).
 * - Sem `tx`: o insert corre na ligação principal → melhor-esforço, pode
 *   divergir da alteração (p. ex. alteração commitada sem linha de auditoria
 *   se o processo falhar entre as duas escritas).
 */
export async function logActivity(
  params: {
    userId?: string | null;
    tenantId?: string | null;
    action: string;
    resource: string;
    resourceId?: string | null;
    ip?: string | null;
    metadata?: Record<string, unknown>;
  },
  tx?: AllocationTx,
) {
  await (tx ?? db).insert(activityLogs).values({
    id: crypto.randomUUID(),
    userId: params.userId ?? null,
    tenantId: params.tenantId ?? null,
    action: params.action,
    resource: params.resource,
    resourceId: params.resourceId ?? null,
    ip: params.ip ?? null,
    metadata: JSON.stringify(params.metadata ?? {}),
  });
}
