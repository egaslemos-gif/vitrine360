/**
 * SCHEMA-0012-ATOMICITY — testes isolados (§4 da revisão de schema/atomicidade).
 *
 * Master: orquestra fases em processos filhos (uma SQLite temporária por fase).
 * Filho: aplica migrações REAIS de drizzle/*.sql (+ DRAFT-0012 só em memória) e
 * executa as verificações. NUNCA escreve no repo nem em BD remota.
 *
 * Fases:
 *  P0  — journal-only (bloqueio documentado): o que falta numa BD migrada só pelo journal
 *  PA  — base nova: histórico completo 0000–0011 + 0012 → coluna correcta; bump real sem ensureSchema
 *  PB1 — base existente sem coluna → aplicar só 0012 → dados preservados
 *  PB2 — base existente COM coluna (ensureSchema) → 0012 falha "duplicate column" (risco operacional)
 *  PC1 — falha actual: addPlaylistItem real sem coluna → linha órfã (estado não atómico)
 *  PC2 — wrap externo db.transaction(addPlaylistItem) NÃO resolve (handle errado)
 *  PC3 — padrão proposto (mecânica tx real): falha no bump → rollback → sem órfão
 *  PD  — sucesso: addPlaylistItem real ×2 → item+versão+device persistidos e ordenados
 *
 * Uso: node --import tsx scripts/test-schema-0012-atomicity-review.ts [FASE]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO = path.resolve(__dirname, "..");
const DRAFT_0012 = "ALTER TABLE devices ADD COLUMN effective_playback_key text;";

type Check = { name: string; ok: boolean; detail: string };
type PhaseResult = { phase: string; checks: Check[] };

// ──────────────────────────── helpers (filho) ────────────────────────────

async function rawClient(url: string) {
  const { createClient } = await import("@libsql/client");
  return createClient({ url });
}

type RawClient = Awaited<ReturnType<typeof rawClient>>;

function migrationFiles(): { tag: string; sql: string[] }[] {
  const dir = path.join(REPO, "drizzle");
  return fs
    .readdirSync(dir)
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .sort()
    .map((f) => ({
      tag: f.replace(/\.sql$/, ""),
      sql: fs
        .readFileSync(path.join(dir, f), "utf8")
        .split("--> statement-breakpoint")
        .map((s) => s.trim())
        .filter(Boolean),
    }));
}

async function applyMigrations(
  c: RawClient,
  opts: { onlyTags?: string[]; includeDraft0012?: boolean },
) {
  for (const m of migrationFiles()) {
    if (opts.onlyTags && !opts.onlyTags.includes(m.tag)) continue;
    for (const stmt of m.sql) await c.execute(stmt);
  }
  if (opts.includeDraft0012) await c.execute(DRAFT_0012);
}

async function seed(c: RawClient, opts?: { deviceStatus?: string }) {
  const t = "t1";
  const now = new Date().toISOString();
  await c.execute({
    sql: "INSERT INTO tenants (id, name, slug, created_at, updated_at) VALUES (?, 'Tenant', 't1', ?, ?)",
    args: [t, now, now],
  });
  await c.execute({
    sql: "INSERT INTO users (id, tenant_id, name, email, password_hash, role, created_at, updated_at) VALUES ('u1', ?, 'Admin', 'a@a.a', 'x', 'ADMIN', ?, ?)",
    args: [t, now, now],
  });
  await c.execute({
    sql: "INSERT INTO playlists (id, tenant_id, name, version, created_at, updated_at) VALUES ('pl1', ?, 'PL', 0, ?, ?)",
    args: [t, now, now],
  });
  for (const cid of ["c1", "c2"]) {
    await c.execute({
      sql: "INSERT INTO contents (id, tenant_id, title, type, payload, status, created_at, updated_at) VALUES (?, ?, ?, 'TEXT', '{}', 'ACTIVE', ?, ?)",
      args: [cid, t, `Conteúdo ${cid}`, now, now],
    });
  }
  await c.execute({
    sql: "INSERT INTO playlist_items (id, playlist_id, content_id, position, transition, fit_mode, active) VALUES ('seed-item', 'pl1', 'c1', 0, 'fade', 'black', 1)",
    args: [],
  });
  await c.execute({
    sql: `INSERT INTO devices (id, tenant_id, device_code, name, status, current_playlist_id, manifest_version, created_at, updated_at)
          VALUES ('d1', ?, 'D1', 'Device', ?, 'pl1', 5, ?, ?)`,
    args: [t, opts?.deviceStatus ?? "PENDING", now, now],
  });
}

async function tableInfo(c: RawClient, table: string, col: string) {
  const r = await c.execute(`PRAGMA table_info(${table})`);
  return r.rows.find((row) => row.name === col) as
    | { name: string; type: string; notnull: number; dflt_value: unknown; pk: number }
    | undefined;
}

async function hasIndexOn(c: RawClient, table: string, col: string) {
  const idx = await c.execute(`PRAGMA index_list(${table})`);
  for (const row of idx.rows) {
    const info = await c.execute(`PRAGMA index_info(${String(row.name)})`);
    if (info.rows.some((r) => r.name === col)) return String(row.name);
  }
  return null;
}

async function objectExists(c: RawClient, name: string) {
  const r = await c.execute({
    sql: "SELECT name FROM sqlite_master WHERE name = ?",
    args: [name],
  });
  return r.rows.length > 0;
}

async function count(c: RawClient, table: string) {
  const r = await c.execute(`SELECT COUNT(*) AS n FROM ${table}`);
  return Number(r.rows[0]!.n);
}

function emit(res: PhaseResult): never {
  console.log("RESULT|" + JSON.stringify(res));
  process.exit(0);
}

// ──────────────────────────── fases (filho) ────────────────────────────

async function phaseP0(): Promise<PhaseResult> {
  const checks: Check[] = [];
  const c = await rawClient(process.env.DATABASE_URL!);
  // journal em worktree: 0000,0001,0002,0008,0009,0010,0011
  await applyMigrations(c, {
    onlyTags: [
      "0000_known_leopardon",
      "0001_stale_mole_man",
      "0002_mute_captain_america",
      "0008_storage_reservations",
      "0009_device_command_inbox",
      "0010_proof_of_play_events",
      "0011_tenant_storage_configs",
    ],
  });
  const expected_missing = [
    ["coluna devices.pairing_client_id", (await tableInfo(c, "devices", "pairing_client_id")) === undefined],
    ["coluna devices.effective_playback_key", (await tableInfo(c, "devices", "effective_playback_key")) === undefined],
    ["coluna playlist_items.fit_mode", (await tableInfo(c, "playlist_items", "fit_mode")) === undefined],
    ["tabela memberships", !(await objectExists(c, "memberships"))],
    ["tabela user_identities", !(await objectExists(c, "user_identities"))],
    ["tabela platform_assignments", !(await objectExists(c, "platform_assignments"))],
    ["tabela entitlement_definitions", !(await objectExists(c, "entitlement_definitions"))],
    ["tabela tenant_plans", !(await objectExists(c, "tenant_plans"))],
  ] as const;
  for (const [name, missing] of expected_missing) {
    checks.push({ name: `journal-only: falta ${name}`, ok: missing, detail: missing ? "ausente (como previsto)" : "PRESENTE — inesperado" });
  }
  const expected_present = [
    ["storage_reservations (0008)", await objectExists(c, "storage_reservations")],
    ["device_command_inbox (0009)", await objectExists(c, "device_command_inbox")],
    ["proof_of_play_events (0010)", await objectExists(c, "proof_of_play_events")],
    ["tenant_storage_configs (0011)", await objectExists(c, "tenant_storage_configs")],
  ] as const;
  for (const [name, present] of expected_present) {
    checks.push({ name: `journal-only: existe ${name}`, ok: present, detail: present ? "presente" : "AUSENTE — inesperado" });
  }
  c.close();
  return { phase: "P0", checks };
}

async function phasePA(): Promise<PhaseResult> {
  const checks: Check[] = [];
  const c = await rawClient(process.env.DATABASE_URL!);
  await applyMigrations(c, { includeDraft0012: true });
  await seed(c, { deviceStatus: "PENDING" }); // PENDING → bump não enfileira comandos
  c.close();

  const c2 = await rawClient(process.env.DATABASE_URL!);
  const col = await tableInfo(c2, "devices", "effective_playback_key");
  checks.push({
    name: "0012: coluna existe",
    ok: col !== undefined,
    detail: JSON.stringify(col ?? null),
  });
  checks.push({
    name: "0012: tipo TEXT, nullable, sem default, sem PK",
    ok: !!col && col.type.toUpperCase() === "TEXT" && col.notnull === 0 && (col.dflt_value === null || col.dflt_value === undefined) && col.pk === 0,
    detail: `type=${col?.type} notnull=${col?.notnull} dflt=${String(col?.dflt_value)} pk=${col?.pk}`,
  });
  const idx = await hasIndexOn(c2, "devices", "effective_playback_key");
  checks.push({ name: "0012: sem índice", ok: idx === null, detail: idx ?? "nenhum" });
  c2.close();

  // bump REAL sem ensureSchema (bumpPlaylistVersion não a invoca — verificado por leitura)
  const { bumpPlaylistVersion } = await import("../src/services/playlists");
  await bumpPlaylistVersion("pl1", "t1");
  const c3 = await rawClient(process.env.DATABASE_URL!);
  const pl = await c3.execute("SELECT version FROM playlists WHERE id='pl1'");
  const dv = await c3.execute("SELECT manifest_version, effective_playback_key FROM devices WHERE id='d1'");
  checks.push({
    name: "bumpPlaylistVersion real SEM ensureSchema (BD migrada 0000–0012)",
    ok: Number(pl.rows[0]!.version) === 1 && Number(dv.rows[0]!.manifest_version) === 6,
    detail: `version=${String(pl.rows[0]!.version)} manifest_version=${String(dv.rows[0]!.manifest_version)} epk=${String(dv.rows[0]!.effective_playback_key)}`,
  });
  c3.close();
  return { phase: "PA", checks };
}

async function phasePB1(): Promise<PhaseResult> {
  const checks: Check[] = [];
  const c = await rawClient(process.env.DATABASE_URL!);
  await applyMigrations(c, {}); // 0000–0011, SEM 0012
  await seed(c);
  const before = {
    tenants: await count(c, "tenants"),
    users: await count(c, "users"),
    playlists: await count(c, "playlists"),
    contents: await count(c, "contents"),
    items: await count(c, "playlist_items"),
    devices: await count(c, "devices"),
  };
  const devBefore = await c.execute("SELECT id, tenant_id, device_code, manifest_version FROM devices WHERE id='d1'");
  // aplicar APENAS a migração pendente
  await c.execute(DRAFT_0012);
  const after = {
    tenants: await count(c, "tenants"),
    users: await count(c, "users"),
    playlists: await count(c, "playlists"),
    contents: await count(c, "contents"),
    items: await count(c, "playlist_items"),
    devices: await count(c, "devices"),
  };
  const devAfter = await c.execute("SELECT id, tenant_id, device_code, manifest_version, effective_playback_key FROM devices WHERE id='d1'");
  checks.push({
    name: "PB1: dados preservados (contagens idênticas)",
    ok: JSON.stringify(before) === JSON.stringify(after),
    detail: `${JSON.stringify(before)} → ${JSON.stringify(after)}`,
  });
  const sameDevice =
    JSON.stringify(devBefore.rows[0]) ===
    JSON.stringify({ id: "d1", tenant_id: "t1", device_code: "D1", manifest_version: 5 });
  checks.push({
    name: "PB1: linha do device intacta; nova coluna NULL",
    ok: sameDevice && devAfter.rows[0]!.effective_playback_key === null,
    detail: JSON.stringify(devAfter.rows[0]),
  });
  checks.push({
    name: "PB1: coluna presente após 0012",
    ok: (await tableInfo(c, "devices", "effective_playback_key")) !== undefined,
    detail: "PRAGMA ok",
  });
  c.close();
  return { phase: "PB1", checks };
}

async function phasePB2(): Promise<PhaseResult> {
  const checks: Check[] = [];
  const c = await rawClient(process.env.DATABASE_URL!);
  await applyMigrations(c, {});
  await seed(c);
  c.close();
  // ambiente existente: coluna chega via ensureSchema REAL
  const { ensureSchema } = await import("../src/db/client");
  await ensureSchema();
  const c2 = await rawClient(process.env.DATABASE_URL!);
  checks.push({
    name: "PB2: ensureSchema cria a coluna",
    ok: (await tableInfo(c2, "devices", "effective_playback_key")) !== undefined,
    detail: "presente",
  });
  // aplicar 0012 por cima → deve falhar (risco operacional documentado)
  let dupErr: string | null = null;
  try {
    await c2.execute(DRAFT_0012);
  } catch (e) {
    dupErr = e instanceof Error ? e.message : String(e);
  }
  checks.push({
    name: "PB2: 0012 sobre coluna existente FALHA (duplicate column) — exige marcação operacional",
    ok: dupErr !== null && /duplicate column/i.test(dupErr),
    detail: dupErr ?? "não falhou — inesperado",
  });
  // ensureSchema de novo → idempotente
  let again: string | null = null;
  try {
    await ensureSchema();
  } catch (e) {
    again = e instanceof Error ? e.message : String(e);
  }
  checks.push({
    name: "PB2: ensureSchema idempotente (2ª execução sem erro)",
    ok: again === null,
    detail: again ?? "ok",
  });
  c2.close();
  return { phase: "PB2", checks };
}

async function phasePC1(): Promise<PhaseResult> {
  const checks: Check[] = [];
  const c = await rawClient(process.env.DATABASE_URL!);
  await applyMigrations(c, {}); // sem 0012
  await seed(c);
  c.close();
  const { addPlaylistItem } = await import("../src/services/playlists");
  let err: string | null = null;
  try {
    await addPlaylistItem({ playlistId: "pl1", contentId: "c2", tenantId: "t1" });
  } catch (e) {
    err = e instanceof Error ? e.message : String(e);
  }
  const c2 = await rawClient(process.env.DATABASE_URL!);
  const items = await count(c2, "playlist_items");
  const audit = await c2.execute("SELECT COUNT(*) AS n FROM activity_logs WHERE action='playlist.item_added'");
  checks.push({
    name: "PC1: addPlaylistItem real falha sem a coluna",
    ok: err !== null && /effective_playback_key|no such column/i.test(err),
    detail: err ?? "não falhou — inesperado",
  });
  checks.push({
    name: "PC1: LINHA ÓRFÃ persistida (estado actual não atómico)",
    ok: items === 2,
    detail: `playlist_items=${items} (esperado 2 = seed + órfão)`,
  });
  checks.push({
    name: "PC1: auditoria NÃO registada (bump falhou antes) → BD e auditoria divergem",
    ok: Number(audit.rows[0]!.n) === 0,
    detail: `activity_logs item_added=${String(audit.rows[0]!.n)}`,
  });
  c2.close();
  return { phase: "PC1", checks };
}

async function phasePC2(): Promise<PhaseResult> {
  const checks: Check[] = [];
  const c = await rawClient(process.env.DATABASE_URL!);
  await applyMigrations(c, {}); // sem 0012
  await seed(c);
  c.close();
  const { db } = await import("../src/db/client");
  const { addPlaylistItem } = await import("../src/services/playlists");
  // PC2a — wrap externo em BD sem coluna
  let errA: string | null = null;
  try {
    await db.transaction(async () => {
      await addPlaylistItem({ playlistId: "pl1", contentId: "c2", tenantId: "t1" });
    });
  } catch (e) {
    const cause = (e as { cause?: unknown })?.cause;
    errA = cause instanceof Error ? cause.message : String(cause ?? e);
  }
  const c2 = await rawClient(process.env.DATABASE_URL!);
  const itemsA = await count(c2, "playlist_items");
  c2.close();
  checks.push({
    name: "PC2a: wrap externo falha FECHADO (SQLITE_BUSY) — sem órfão, mas operação impossível",
    ok: errA !== null && /SQLITE_BUSY|locked/i.test(errA) && itemsA === 1,
    detail: `causa="${errA}" playlist_items=${itemsA}`,
  });
  // PC2b — wrap externo em BD COMPLETA (0012): isola a causa (é a ligação, não o schema)
  const c3 = await rawClient(process.env.DATABASE_URL!);
  await c3.execute(DRAFT_0012);
  c3.close();
  let errB: string | null = null;
  let okB = false;
  try {
    await db.transaction(async () => {
      await addPlaylistItem({ playlistId: "pl1", contentId: "c2", tenantId: "t1" });
    });
    okB = true;
  } catch (e) {
    const cause = (e as { cause?: unknown })?.cause;
    errB = cause instanceof Error ? cause.message : String(cause ?? e);
  }
  checks.push({
    name: "PC2b: wrap externo falha mesmo COM schema completo → causa é a ligação, não o schema",
    ok: !okB && errB !== null && /SQLITE_BUSY|locked/i.test(errB),
    detail: okB ? "sucesso — inesperado" : `causa="${errB}"`,
  });
  return { phase: "PC2", checks };
}

async function phasePC3(): Promise<PhaseResult> {
  const checks: Check[] = [];
  const c = await rawClient(process.env.DATABASE_URL!);
  await applyMigrations(c, {});
  await seed(c);
  c.close();
  const { db } = await import("../src/db/client");
  const { playlistItems, playlists, devices } = await import("../src/db/schema");
  const { eq } = await import("drizzle-orm");
  let err: string | null = null;
  try {
    await db.transaction(async (tx) => {
      await tx.insert(playlistItems).values({
        id: "tx-item",
        playlistId: "pl1",
        contentId: "c2",
        position: 1,
        transition: "fade",
      });
      await tx.update(playlists).set({ version: 1 }).where(eq(playlists.id, "pl1"));
      // simula o bump real: falha porque a coluna não existe nesta BD
      await tx.update(devices).set({ effectivePlaybackKey: null }).where(eq(devices.id, "d1"));
    });
  } catch (e) {
    err = e instanceof Error ? e.message : String(e);
  }
  const c2 = await rawClient(process.env.DATABASE_URL!);
  const items = await count(c2, "playlist_items");
  const ver = await c2.execute("SELECT version FROM playlists WHERE id='pl1'");
  checks.push({
    name: "PC3: padrão tx (mecânica proposta) falha no bump",
    ok: err !== null && /effective_playback_key|no such column/i.test(err),
    detail: err ?? "sem erro",
  });
  checks.push({
    name: "PC3: ROLLBACK completo — sem órfão, versão intacta",
    ok: items === 1 && Number(ver.rows[0]!.version) === 0,
    detail: `playlist_items=${items} version=${String(ver.rows[0]!.version)}`,
  });
  c2.close();
  return { phase: "PC3", checks };
}

async function phasePD(): Promise<PhaseResult> {
  const checks: Check[] = [];
  const c = await rawClient(process.env.DATABASE_URL!);
  await applyMigrations(c, { includeDraft0012: true });
  await seed(c, { deviceStatus: "ACTIVE" }); // ACTIVE → também exercita FORCE_SYNC (0011)
  c.close();
  const { addPlaylistItem } = await import("../src/services/playlists");
  const id1 = await addPlaylistItem({ playlistId: "pl1", contentId: "c2", tenantId: "t1" });
  const id2 = await addPlaylistItem({ playlistId: "pl1", contentId: "c1", tenantId: "t1" });
  const c2 = await rawClient(process.env.DATABASE_URL!);
  const items = await c2.execute(
    "SELECT id, content_id, position FROM playlist_items WHERE playlist_id='pl1' ORDER BY position",
  );
  const pl = await c2.execute("SELECT version FROM playlists WHERE id='pl1'");
  const dv = await c2.execute("SELECT manifest_version, effective_playback_key FROM devices WHERE id='d1'");
  const audit = await c2.execute("SELECT COUNT(*) AS n FROM activity_logs WHERE action='playlist.item_added'");
  checks.push({
    name: "PD: ids devolvidos == persistidos",
    ok:
      items.rows.some((r) => r.id === id1) &&
      items.rows.some((r) => r.id === id2),
    detail: `${id1.slice(0, 8)}… ${id2.slice(0, 8)}…`,
  });
  checks.push({
    name: "PD: posições 0,1,2 e ordem correcta",
    ok:
      items.rows.length === 3 &&
      items.rows[0]!.id === "seed-item" &&
      Number(items.rows[1]!.position) === 1 &&
      Number(items.rows[2]!.position) === 2,
    detail: JSON.stringify(items.rows.map((r) => [r.id, r.position])),
  });
  checks.push({
    name: "PD: versão da playlist bumpada 2×",
    ok: Number(pl.rows[0]!.version) === 2,
    detail: `version=${String(pl.rows[0]!.version)}`,
  });
  checks.push({
    name: "PD: device manifest_version +2 e effective_playback_key NULL",
    ok: Number(dv.rows[0]!.manifest_version) === 7 && dv.rows[0]!.effective_playback_key === null,
    detail: JSON.stringify(dv.rows[0]),
  });
  checks.push({
    name: "PD: auditoria registada 2×",
    ok: Number(audit.rows[0]!.n) === 2,
    detail: `item_added=${String(audit.rows[0]!.n)}`,
  });
  c2.close();
  return { phase: "PD", checks };
}

// ──────────────────────────── master ────────────────────────────

const PHASES = ["P0", "PA", "PB1", "PB2", "PC1", "PC2", "PC3", "PD"] as const;

async function runChild(phase: string): Promise<PhaseResult> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `v360-s12-${phase.toLowerCase()}-`));
  const dbFile = path.join(tmp, "test.db").replace(/\\/g, "/");
  const env = {
    ...process.env,
    DATABASE_URL: `file:${dbFile}`,
    TURSO_DATABASE_URL: `file:${dbFile}`,
    DATABASE_AUTH_TOKEN: "",
    TURSO_AUTH_TOKEN: "",
    MEDIA_STORAGE_PROVIDER: "local",
    MEDIA_LOCAL_DIR: path.join(tmp, "uploads").replace(/\\/g, "/"),
    AUTH_SECRET: "schema-0012-review-secret-32-chars-ok!",
  };
  try {
    const out = execFileSync(
      process.execPath,
      ["--import", "tsx", __filename, phase],
      { env, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, cwd: REPO },
    );
    const line = out.split("\n").find((l) => l.startsWith("RESULT|"));
    if (!line) throw new Error("filho sem RESULT: " + out.slice(-800));
    return JSON.parse(line.slice(7)) as PhaseResult;
  } finally {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch {
      console.log(`  (limpar manualmente: ${tmp})`);
    }
  }
}

async function main() {
  const phase = process.argv[2]?.toUpperCase();
  if (phase) {
    const fn = {
      P0: phaseP0,
      PA: phasePA,
      PB1: phasePB1,
      PB2: phasePB2,
      PC1: phasePC1,
      PC2: phasePC2,
      PC3: phasePC3,
      PD: phasePD,
    }[phase];
    if (!fn) throw new Error("fase desconhecida: " + phase);
    emit(await fn());
  }
  console.log("=== SCHEMA-0012-ATOMICITY (master) ===");
  const results: PhaseResult[] = [];
  for (const p of PHASES) {
    process.stdout.write(`  [${p}] a correr… `);
    const r = await runChild(p);
    results.push(r);
    const bad = r.checks.filter((c) => !c.ok);
    console.log(bad.length === 0 ? "ok" : `${bad.length} FALHAS`);
  }
  console.log("\n----------------------------------------");
  let fails = 0;
  for (const r of results) {
    for (const chk of r.checks) {
      console.log(`${chk.ok ? "PASS" : "FAIL"}  [${r.phase}] ${chk.name} — ${chk.detail}`);
      if (!chk.ok) fails++;
    }
  }
  console.log("----------------------------------------");
  if (fails > 0) {
    console.log(`SCHEMA-0012-ATOMICITY: FAIL (${fails})`);
    process.exit(1);
  }
  console.log("SCHEMA-0012-ATOMICITY: PASS");
}

main().catch((e) => {
  console.error("SCHEMA-0012-ATOMICITY FAILED:", e);
  process.exit(1);
});
