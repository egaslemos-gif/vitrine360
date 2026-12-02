import { asc, eq } from "drizzle-orm";
import { db, ensureSchema } from "@/db";
import { tenants } from "@/db/schema";

export const DEFAULT_TENANT_SLUG = "demo";

/**
 * @deprecated Prefer `listPlatformTenantsMetadata` from platform-tenants (paginated).
 * Kept for non-platform callers that need a full metadata scan in tests/tools.
 */
export async function listTenantsMetadata() {
  return db
    .select({
      id: tenants.id,
      name: tenants.name,
      slug: tenants.slug,
      status: tenants.status,
      createdAt: tenants.createdAt,
    })
    .from(tenants)
    .orderBy(asc(tenants.createdAt), asc(tenants.id));
}

export async function createTenant(params: {
  name: string;
  slug: string;
}) {
  await ensureSchema();
  const id = crypto.randomUUID();
  await db.insert(tenants).values({
    id,
    name: params.name,
    slug: params.slug.toLowerCase(),
    status: "ACTIVE",
  });
  return id;
}

export async function getTenantById(id: string) {
  await ensureSchema();
  const [row] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, id))
    .limit(1);
  return row ?? null;
}

export async function getTenantBySlug(slug: string) {
  await ensureSchema();
  const [row] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, slug.toLowerCase()))
    .limit(1);
  return row ?? null;
}

export async function ensureDefaultTenant() {
  const existing = await getTenantBySlug(DEFAULT_TENANT_SLUG);
  if (existing) return existing.id;
  return createTenant({ name: "Demo Organization", slug: DEFAULT_TENANT_SLUG });
}
