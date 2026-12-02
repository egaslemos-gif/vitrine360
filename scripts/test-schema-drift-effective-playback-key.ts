/**
 * SCHEMA-DRIFT-01 — devices.effective_playback_key
 *
 * Valida, numa BD SQLite temporária NOVA (sem a coluna), que:
 *   1. o caminho real addPlaylistItem → bumpPlaylistVersion falha sem a coluna;
 *   2. a migração proposta 0012 (ALTER TABLE ... ADD COLUMN) resolve;
 *   3. ensureSchema() permanece idempotente depois da migração;
 *   4. inventário completo de drift (schema.ts vs. BD só com migrações).
 *
 * NÃO usa .env.local nem serviços remotos. NÃO escreve no repo (a proposta é
 * apenas impressa). A BD temporária é eliminada no fim.
 *
 * Run: npx tsx scripts/test-schema-drift-effective-playback-key.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const STAMP = Date.now().toString(36);
const TMP = fs.mkdtempSync(path.join("C:\\Temp\\", `v360-drift-${STAMP}-`));
const DB_FILE = path.join(TMP, "fresh.db").replace(/\\/g, "/");

// Ambiente isolado — ANTES de importar src/* (sem .env.local).
process.env.DATABASE_URL = `file:${DB_FILE}`;
process.env.DATABASE_AUTH_TOKEN = "";
process.env.MEDIA_STORAGE_PROVIDER = "local";
process.env.MEDIA_LOCAL_DIR = path.join(TMP, "uploads").replace(/\\/g, "/");

let rawClient: { close(): void } | null = null;

const MIGRATIONS = [
  "0000_known_leopardon.sql",
  "0001_stale_mole_man.sql",
  "0002_mute_captain_america.sql",
  "0003_friendly_tv_pairing.sql",
  "0004_slide_fit_mode.sql",
  "0005_memberships_identities.sql",
  "0006_platform_identity.sql",
  "0007_entitlements.sql",
  "0008_storage_reservations.sql",
  "0009_device_command_inbox.sql",
  "0010_proof_of_play_events.sql",
  "0011_tenant_storage_configs.sql",
];

const PROPOSED_0012_SQL =
  "ALTER TABLE `devices` ADD COLUMN `effective_playback_key` text;";

async function main() {
  console.log("=== SCHEMA-DRIFT-01 — devices.effective_playback_key ===");
  console.log("Temp dir:", TMP);

  const { createClient } = await import("@libsql/client");
  const raw = createClient({ url: `file:${DB_FILE}` });
  rawClient = raw;

  // 1) BD fresca: apenas migrações versionadas (sem ensureSchema).
  for (const f of MIGRATIONS) {
    const sql = fs.readFileSync(path.join("drizzle", f), "utf8");
    await raw.executeMultiple(sql);
  }
  console.log(`\n[1] ${MIGRATIONS.length} migrações aplicadas a BD fresca (sem self-heal)`);

  // 2) Inventário de drift: schema.ts (drizzle) vs PRAGMA table_info.
  console.log("\n[2] Drift schema.ts vs. BD só-com-migrações:");
  const schemaMod = await import("../src/db/schema");
  const { getTableConfig } = await import("drizzle-orm/sqlite-core");
  let driftCount = 0;
  for (const [exportName, value] of Object.entries(schemaMod)) {
    let cfg: { name: string; columns: { name: string }[] } | null = null;
    try {
      cfg = getTableConfig(value as never) as unknown as {
        name: string;
        columns: { name: string }[];
      };
    } catch {
      cfg = null;
    }
    if (!cfg || !cfg.name || !Array.isArray(cfg.columns)) continue;
    const pragma = await raw.execute(`PRAGMA table_info(${cfg.name})`);
    if (pragma.rows.length === 0) {
      console.log(`  ✗ tabela EM FALTA: ${cfg.name} (export ${exportName})`);
      driftCount++;
      continue;
    }
    const present = new Set(pragma.rows.map((r) => String(r.name)));
    const missing = cfg.columns.map((c) => c.name).filter((n) => !present.has(n));
    if (missing.length > 0) {
      console.log(`  ✗ ${cfg.name}: colunas em falta → ${missing.join(", ")}`);
      driftCount += missing.length;
    }
  }
  if (driftCount === 0) console.log("  (sem drift para além do já conhecido)");
  console.log(`  Total de divergências: ${driftCount}`);

  // 3) REPRO: caminho real falha sem a coluna.
  console.log("\n[3] REPRO — addPlaylistItem em BD sem effective_playback_key:");
  const { createTenant } = await import("../src/services/tenants");
  const { createContent } = await import("../src/services/contents");
  const { createPlaylist, addPlaylistItem, getPlaylistWithItems } =
    await import("../src/services/playlists");

  const tenant = await createTenant({
    name: `Drift-T-${STAMP}`,
    slug: `drift-t-${STAMP}`,
  });
  const contentId = await createContent(
    {
      type: "TEXT",
      title: "Drift probe",
      durationMs: 5000,
      payload: { body: "x" },
      status: "ACTIVE",
    },
    tenant,
  );
  const playlistId = await createPlaylist(
    { name: `Drift-PL-${STAMP}`, description: undefined },
    tenant,
  );

  let reproError: unknown = null;
  try {
    await addPlaylistItem({ playlistId, contentId, tenantId: tenant });
  } catch (err) {
    reproError = err;
  }
  assert.ok(reproError, "esperava falha sem a coluna");
  assert.match(
    String((reproError as { cause?: Error })?.cause?.message ?? reproError),
    /effective_playback_key/,
    "erro deve mencionar a coluna em falta",
  );
  console.log("  ✓ reproduzido:", String((reproError as Error).message).slice(0, 90));
  console.log("    causa:", String((reproError as { cause?: Error })?.cause?.message));

  // 4) Aplicar a migração proposta (apenas na BD temporária).
  console.log("\n[4] Proposta 0012 aplicada à BD temporária:");
  console.log(`    ${PROPOSED_0012_SQL}`);
  await raw.execute(PROPOSED_0012_SQL);

  // 5) O mesmo caminho passa agora.
  // Nota: a chamada falhada em [3] inseriu a linha ANTES de explodir em
  // bumpPlaylistVersion (insert e bump não são transaccionais) — fica uma
  // linha órfã com position 0. A segunda chamada insere na posição 1.
  const itemId = await addPlaylistItem({ playlistId, contentId, tenantId: tenant });
  assert.ok(itemId && typeof itemId === "string");
  const pl = await getPlaylistWithItems(playlistId, tenant);
  assert.equal(pl?.items.length, 2, "linha órfã da falha + nova linha");
  assert.equal(pl?.items[0].position, 0);
  assert.equal(pl?.items[1].id, itemId);
  assert.equal(pl?.items[1].position, 1);
  console.log("  ✓ addPlaylistItem passa após 0012; item persistido:", itemId);
  console.log("  ⚠ efeito secundário observado: a falha em [3] deixou linha órfã");
  console.log("    (insert de playlist_items não é transaccional com bumpPlaylistVersion)");

  // 6) ensureSchema() continua idempotente (tolerante a coluna duplicada).
  const { ensureSchema } = await import("../src/db");
  await ensureSchema();
  console.log("  ✓ ensureSchema() idempotente após migração (sem erro)");

  // 7) Proposta impressa (não escrita no repo).
  console.log("\n[7] PROPOSTA (não aplicada ao repo):");
  console.log("  Ficheiro: drizzle/0012_devices_effective_playback_key.sql");
  console.log(`  Conteúdo: ${PROPOSED_0012_SQL}`);
  console.log(
    '  Journal:  { "idx": 7, "version": "6", "when": <ts>, "tag": "0012_devices_effective_playback_key", "breakpoints": true }',
  );
  console.log("  Nota: ensureSchema() existente permanece como backstop (tolerante a duplicados).");

  console.log("\nSCHEMA-DRIFT-01: PASS");
}

main()
  .catch((err) => {
    console.error("SCHEMA-DRIFT-01 FAILED:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      rawClient?.close();
    } catch {
      /* já fechado */
    }
    try {
      const { client } = await import("../src/db");
      client.close();
    } catch {
      /* já fechado */
    }
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        fs.rmSync(TMP, { recursive: true, force: true });
        console.log("CLEANUP OK —", TMP, "removido");
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
    console.warn("CLEANUP FALHOU — remover manualmente:", TMP);
  });
