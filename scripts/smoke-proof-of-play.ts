/**
 * Smoke: migration 0010 + PoP ingest with tenant isolation.
 * Isolated file DB — never Production Turso.
 * Run: npx tsx scripts/smoke-proof-of-play.ts
 */
import { config } from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";

config({ path: ".env.local" });
config({ path: ".env" });

const POP_DB = path.join(process.cwd(), "data", "smoke-proof-of-play.db");
fs.mkdirSync(path.dirname(POP_DB), { recursive: true });
if (fs.existsSync(POP_DB)) fs.unlinkSync(POP_DB);

process.env.DATABASE_URL = `file:${POP_DB.replace(/\\/g, "/")}`;
delete process.env.DATABASE_AUTH_TOKEN;
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;

async function applyLocalMigrations(dbFile: string) {
  const { createClient } = await import("@libsql/client");
  const client = createClient({ url: `file:${dbFile.replace(/\\/g, "/")}` });
  const migDir = path.join(process.cwd(), "drizzle");
  const files = fs
    .readdirSync(migDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    const raw = fs.readFileSync(path.join(migDir, file), "utf8");
    const statements = raw
      .split("--> statement-breakpoint")
      .map((s) =>
        s
          .split("\n")
          .filter((l) => !l.trim().startsWith("-->"))
          .join("\n")
          .trim(),
      )
      .filter(Boolean);
    for (const stmt of statements) {
      try {
        await client.execute(stmt);
      } catch (err) {
        const msg = String(err).toLowerCase();
        if (msg.includes("already exists") || msg.includes("duplicate")) continue;
        throw err;
      }
    }
  }
  client.close();
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

async function main() {
  await applyLocalMigrations(POP_DB);

  const { ensureSchema, client, db } = await import("../src/db/client");
  await ensureSchema();

  const {
    contents,
    devices,
    proofOfPlayEvents,
    tenants,
  } = await import("../src/db/schema");
  const { ingestProofOfPlayBatch } = await import(
    "../src/services/proof-of-play"
  );

  const table = await client.execute(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='proof_of_play_events'",
  );
  assert(table.rows.length === 1, "proof_of_play_events table exists");

  const suffix = Date.now().toString(36);
  const tenantA = `t-pop-a-${suffix}`;
  const tenantB = `t-pop-b-${suffix}`;
  const deviceA = `d-pop-a-${suffix}`;
  const contentB = `c-pop-b-${suffix}`;

  await db.insert(tenants).values([
    { id: tenantA, name: "PoP A", slug: `pop-a-${suffix}` },
    { id: tenantB, name: "PoP B", slug: `pop-b-${suffix}` },
  ]);
  await db.insert(devices).values({
    id: deviceA,
    tenantId: tenantA,
    status: "ACTIVE",
    name: "PoP Device A",
    deviceCode: `POP-A-${suffix}`,
  });
  await db.insert(contents).values({
    id: contentB,
    tenantId: tenantB,
    type: "TEXT",
    title: "Foreign",
    payload: "{}",
    durationMs: 5000,
  });

  const ok = await ingestProofOfPlayBatch({
    tenantId: tenantA,
    deviceId: deviceA,
    events: [
      {
        startedAt: "2026-10-16T10:00:00.000Z",
        status: "PLAYED",
        sessionId: "sess-1",
        playlistItemId: "item-1",
        durationMs: 5000,
        completionRatio: 1,
      },
    ],
  });
  assert(ok.accepted === 1, `accepted=1 got ${ok.accepted}`);
  assert(ok.rejected.length === 0, "no rejects on clean event");

  const dup = await ingestProofOfPlayBatch({
    tenantId: tenantA,
    deviceId: deviceA,
    events: [
      {
        startedAt: "2026-10-16T10:00:00.000Z",
        status: "PLAYED",
        sessionId: "sess-1",
        playlistItemId: "item-1",
      },
    ],
  });
  assert(dup.duplicates === 1 || dup.accepted === 0, "dedupe on retry");

  const cross = await ingestProofOfPlayBatch({
    tenantId: tenantA,
    deviceId: deviceA,
    events: [
      {
        startedAt: "2026-10-16T10:01:00.000Z",
        status: "PLAYED",
        contentId: contentB,
        sessionId: "sess-2",
        playlistItemId: "item-2",
      },
    ],
  });
  assert(cross.accepted === 0, "cross-tenant content not accepted");
  assert(
    cross.rejected[0]?.reason === "CROSS_TENANT_OR_UNKNOWN_CONTENT",
    "cross-tenant reason",
  );

  const listed = await db
    .select()
    .from(proofOfPlayEvents)
    .where(eq(proofOfPlayEvents.tenantId, tenantA));
  assert(
    listed.every((r) => r.tenantId === tenantA && r.deviceId === deviceA),
    "all rows scoped to tenant A / device A",
  );
  assert(
    listed.every((r) => r.contentId !== contentB),
    "foreign content never persisted",
  );

  console.log("PASS smoke-proof-of-play");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
