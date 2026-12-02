/**
 * MIGRATE-0012-RECONCILE — reconciliação explícita da migração 0012
 * (devices.effective_playback_key) em bases de dados legadas.
 *
 * Problema: ambientes provisionados via `db:push` + `ensureSchema()` já têm a
 * coluna, mas não têm `__drizzle_migrations`. Correr `drizzle-kit migrate`
 * (ou drizzle-orm `migrate()`) nesses ambientes falharia — quer em 0000
 * (tabelas já existem), quer em 0012 (`duplicate column`).
 *
 * Este script:
 *   1. Verifica a estrutura REAL de cada migração journalada (sentinelas).
 *   2. Para 0012: se a coluna faltar, aplica o SQL da migração e RE-VERIFICA;
 *      se existir, verifica a definição exacta (TEXT, nullable, sem default,
 *      sem PK, sem índice). Definição inesperada → FALHA explícita, sem marcar.
 *   3. Só depois de TODAS as sentinelas verificadas, insere as marcas em
 *      `__drizzle_migrations` (hash sha256 do ficheiro + created_at=when do
 *      journal — o mesmo formato do runner drizzle; o runner decide por
 *      created_at mais recente, pelo que marcar 0012 trata as anteriores
 *      journaladas como aplicadas — daí a verificação de TODAS primeiro).
 *
 * Nunca marca uma migração cuja estrutura não foi verificada.
 * Segurança: recusa URLs não-file: sem --allow-remote.
 *
 * Uso:
 *   DATABASE_URL=file:./data/vitrine360.db node --import tsx scripts/migrate-0012-reconcile.ts
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const REPO = path.resolve(__dirname, "..");
const TAG_0012 = "0012_devices_effective_playback_key";
const TABLE = "__drizzle_migrations";

type JournalEntry = { idx: number; when: number; tag: string; breakpoints: boolean };

type ColDef = {
  name: string;
  type: string;
  notnull: number;
  dflt_value: unknown;
  pk: number;
};

function fail(msg: string): never {
  console.error(`RECONCILE-0012: FALHA — ${msg}`);
  process.exit(1);
}

async function main() {
  const url = process.env.DATABASE_URL ?? process.env.TURSO_DATABASE_URL;
  if (!url) fail("DATABASE_URL/TURSO_DATABASE_URL não definido");
  if (!url.startsWith("file:") && !process.argv.includes("--allow-remote")) {
    fail(
      `URL não-local recusado (${url.split(":")[0]}:…). Usar --allow-remote apenas com autorização explícita.`,
    );
  }

  const journal: { entries: JournalEntry[] } = JSON.parse(
    fs.readFileSync(path.join(REPO, "drizzle", "meta", "_journal.json"), "utf8"),
  );
  const entry0012 = journal.entries.find((e) => e.tag === TAG_0012);
  if (!entry0012) fail(`journal não contém ${TAG_0012}`);

  const sql0012Raw = fs.readFileSync(
    path.join(REPO, "drizzle", `${TAG_0012}.sql`),
    "utf8",
  );
  const hash0012 = crypto.createHash("sha256").update(sql0012Raw).digest("hex");

  const { createClient } = await import("@libsql/client");
  const client = createClient({
    url,
    authToken: process.env.DATABASE_AUTH_TOKEN ?? process.env.TURSO_AUTH_TOKEN,
  });

  const objectExists = async (name: string) => {
    const r = await client.execute({
      sql: "SELECT name FROM sqlite_master WHERE name = ?",
      args: [name],
    });
    return r.rows.length > 0;
  };
  const columnDef = async (): Promise<ColDef | undefined> => {
    const r = await client.execute("PRAGMA table_info(devices)");
    return r.rows.find((row) => row.name === "effective_playback_key") as
      | ColDef
      | undefined;
  };
  const indexOnColumn = async (): Promise<string | null> => {
    const idx = await client.execute("PRAGMA index_list(devices)");
    for (const row of idx.rows) {
      const info = await client.execute(`PRAGMA index_info(${String(row.name)})`);
      if (info.rows.some((r) => r.name === "effective_playback_key")) {
        return String(row.name);
      }
    }
    return null;
  };

  // tabela de marcas (DDL exacta do runner drizzle)
  await client.execute(
    `CREATE TABLE IF NOT EXISTS ${TABLE} (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)`,
  );
  const marks = await client.execute(
    `SELECT hash, created_at FROM ${TABLE} ORDER BY created_at DESC LIMIT 1`,
  );
  const last = marks.rows[0] as unknown as
    | { hash: string; created_at: number }
    | undefined;

  console.log(`BD: ${url}`);
  console.log(
    `estado das marcas: ${last ? `última created_at=${Number(last.created_at)}` : "(nenhuma — BD legada)"}`,
  );

  if (last && Number(last.created_at) >= entry0012.when) {
    console.log(`0012 já marcada como aplicada (created_at=${Number(last.created_at)} ≥ when=${entry0012.when}).`);
    const col = await columnDef();
    if (!col || col.type.toUpperCase() !== "TEXT" || col.notnull !== 0) {
      fail(
        `marcada como aplicada mas a definição observada diverge: ${JSON.stringify(col ?? null)}`,
      );
    }
    console.log("definição da coluna re-verificada: OK. Nada a fazer.");
    client.close();
    return;
  }

  // ── 1. sentinelas de TODAS as migrações journaladas ─────────────────────
  const sentinels: Record<string, string[]> = {
    "0000_known_leopardon": ["activity_logs", "contents", "devices", "playlists", "playlist_items", "users"],
    "0001_stale_mole_man": ["tenants"],
    "0002_mute_captain_america": ["schedule_targets"],
    "0008_storage_reservations": ["storage_reservations"],
    "0009_device_command_inbox": ["device_command_inbox"],
    "0010_proof_of_play_events": ["proof_of_play_events"],
    "0011_tenant_storage_configs": ["tenant_storage_configs"],
  };
  const pending = journal.entries.filter((e) => e.when > (last ? Number(last.created_at) : -1));
  console.log(`migrações journaladas por marcar/verificar: ${pending.map((e) => e.tag).join(", ")}`);
  for (const entry of pending) {
    if (entry.tag === TAG_0012) continue; // tratada abaixo
    const tables = sentinels[entry.tag];
    if (!tables) {
      fail(`sem sentinela definida para ${entry.tag} — recusar marcação cega`);
    }
    for (const t of tables) {
      if (!(await objectExists(t))) {
        fail(
          `estrutura de ${entry.tag} ausente (${t}). Aplicar a migração ou ensureSchema() antes de reconciliar. NADA foi marcado.`,
        );
      }
    }
    console.log(`  ✓ ${entry.tag}: estrutura verificada (${tables.join(", ")})`);
  }

  // ── 2. 0012: aplicar se ausente; verificar definição exacta ─────────────
  let col = await columnDef();
  if (!col) {
    console.log("  • coluna ausente — a aplicar SQL de 0012…");
    const statements = sql0012Raw
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) await client.execute(stmt);
    col = await columnDef();
    if (!col) fail("coluna continua ausente após aplicar 0012");
    console.log("  ✓ 0012 aplicada à BD");
  } else {
    console.log("  • coluna já presente (provisionamento anterior) — a verificar definição…");
  }
  const idx = await indexOnColumn();
  const problems: string[] = [];
  if (col.type.toUpperCase() !== "TEXT") problems.push(`tipo=${col.type} (esperado TEXT)`);
  if (col.notnull !== 0) problems.push(`notnull=${col.notnull} (esperado 0/nullable)`);
  if (col.dflt_value !== null && col.dflt_value !== undefined) {
    problems.push(`default=${String(col.dflt_value)} (esperado nenhum)`);
  }
  if (col.pk !== 0) problems.push(`pk=${col.pk} (esperado 0)`);
  if (idx !== null) problems.push(`índice inesperado: ${idx}`);
  if (problems.length > 0) {
    fail(
      `definição inesperada de devices.effective_playback_key: ${problems.join("; ")}. ` +
        `Observado: ${JSON.stringify(col)}. NADA foi marcado — resolver manualmente antes de reconciliar.`,
    );
  }
  console.log("  ✓ 0012: definição exacta verificada (TEXT, nullable, sem default, sem índice)");

  // ── 3. marcar apenas o que foi verificado ────────────────────────────────
  for (const entry of pending) {
    const file = path.join(REPO, "drizzle", `${entry.tag}.sql`);
    const hash = crypto.createHash("sha256").update(fs.readFileSync(file, "utf8")).digest("hex");
    await client.execute({
      sql: `INSERT INTO ${TABLE} ("hash", "created_at") VALUES (?, ?)`,
      args: [hash, entry.when],
    });
    console.log(`  ✓ marcada ${entry.tag} (created_at=${entry.when})`);
  }
  console.log(
    `\nRECONCILE-0012: OK — ${pending.length} migração(ões) verificada(s) e marcada(s). ` +
      `hash 0012=${hash0012.slice(0, 16)}… · runner migrate() passa a ignorar created_at ≤ ${entry0012.when}.`,
  );
  client.close();
}

main().catch((e) => {
  console.error("RECONCILE-0012: erro inesperado:", e);
  process.exit(1);
});
