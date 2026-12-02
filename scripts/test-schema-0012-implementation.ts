/**
 * SCHEMA-0012-IMPLEMENTATION — testes da Etapa 1 (migração 0012 + reconciliação).
 * Master + filhos; SQLite temporária por fase; sem .env.local; sem remoto.
 *
 *  FRESH   — runner REAL drizzle-orm migrate() em BD nova → sequência journalada
 *            (inclui 0012) → coluna verificada; migrate() 2× (repetição segura);
 *            regressão ensureSchema(); bloqueio journal-only documentado.
 *  LEGACY  — BD anterior à coluna (0000–0011 + dados) → reconcile → dados
 *            preservados + marcas; migrate() no-op; reconcile 2× idempotente.
 *  ENSURE  — BD com coluna via ensureSchema() real → reconcile seguro; migrate()
 *            no-op; ensureSchema() continua OK.
 *  WRONGDEF— coluna com definição errada → reconcile FALHA explícita, SEM marcar;
 *            2ª execução também falha (sem marcas parciais).
 *
 * Uso: node --import tsx scripts/test-schema-0012-implementation.ts [FASE]
 */
import { spawnSync, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO = path.resolve(__dirname, "..");
const WHEN_0012 = 1790200000012;

type Check = { name: string; ok: boolean; detail: string };
type PhaseResult = { phase: string; checks: Check[] };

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

async function applyRaw(c: RawClient, opts: { upTo?: string } = {}) {
  for (const m of migrationFiles()) {
    if (m.tag.startsWith("0012")) continue; // nunca aplicar 0012 em bruto
    for (const stmt of m.sql) await c.execute(stmt);
  }
}

async function seed(c: RawClient) {
  const now = new Date().toISOString();
  await c.execute({
    sql: "INSERT INTO tenants (id, name, slug, created_at, updated_at) VALUES ('t1','Tenant','t1',?,?)",
    args: [now, now],
  });
  await c.execute({
    sql: "INSERT INTO users (id, tenant_id, name, email, password_hash, role, created_at, updated_at) VALUES ('u1','t1','Admin','a@a.a','x','ADMIN',?,?)",
    args: [now, now],
  });
  await c.execute({
    sql: "INSERT INTO playlists (id, tenant_id, name, version, created_at, updated_at) VALUES ('pl1','t1','PL',0,?,?)",
    args: [now, now],
  });
  await c.execute({
    sql: "INSERT INTO contents (id, tenant_id, title, type, payload, status, created_at, updated_at) VALUES ('c1','t1','C1','TEXT','{}','ACTIVE',?,?)",
    args: [now, now],
  });
  await c.execute({
    sql: "INSERT INTO playlist_items (id, playlist_id, content_id, position, transition, fit_mode, active) VALUES ('seed-item','pl1','c1',0,'fade','black',1)",
    args: [],
  });
  await c.execute({
    sql: "INSERT INTO devices (id, tenant_id, device_code, name, status, current_playlist_id, manifest_version, created_at, updated_at) VALUES ('d1','t1','D1','Device','PENDING','pl1',5,?,?)",
    args: [now, now],
  });
}

async function colDef(c: RawClient) {
  const r = await c.execute("PRAGMA table_info(devices)");
  return r.rows.find((row) => row.name === "effective_playback_key") as
    | { type: string; notnull: number; dflt_value: unknown; pk: number }
    | undefined;
}
async function objectExists(c: RawClient, name: string) {
  const r = await c.execute({ sql: "SELECT name FROM sqlite_master WHERE name=?", args: [name] });
  return r.rows.length > 0;
}
async function count(c: RawClient, table: string) {
  const r = await c.execute(`SELECT COUNT(*) AS n FROM ${table}`);
  return Number(r.rows[0]!.n);
}
async function marks(c: RawClient) {
  if (!(await objectExists(c, "__drizzle_migrations"))) return [] as { hash: string; created_at: number }[];
  const r = await c.execute("SELECT hash, created_at FROM __drizzle_migrations ORDER BY created_at");
  return r.rows as unknown as { hash: string; created_at: number }[];
}

function emit(res: PhaseResult): never {
  console.log("RESULT|" + JSON.stringify(res));
  process.exit(0);
}

function runReconcile(env: NodeJS.ProcessEnv): { status: number; out: string } {
  const r = spawnSync(
    process.execPath,
    ["--import", "tsx", path.join(REPO, "scripts", "migrate-0012-reconcile.ts")],
    { env: { ...env }, encoding: "utf8", cwd: REPO, maxBuffer: 16 * 1024 * 1024 },
  );
  return { status: r.status ?? -1, out: `${r.stdout}\n${r.stderr}` };
}

// ───────────────────────────── FRESH ─────────────────────────────

async function phaseFRESH(): Promise<PhaseResult> {
  const checks: Check[] = [];
  const { db } = await import("../src/db/client");
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  await migrate(db, { migrationsFolder: path.join(REPO, "drizzle") });
  const c = await rawClient(process.env.DATABASE_URL!);
  const col = await colDef(c);
  checks.push({
    name: "FRESH: migrate() aplica sequência journalada incl. 0012 — coluna TEXT/nullable/sem default",
    ok: !!col && col.type.toUpperCase() === "TEXT" && col.notnull === 0 && (col.dflt_value === null || col.dflt_value === undefined) && col.pk === 0,
    detail: JSON.stringify(col ?? null),
  });
  const m = await marks(c);
  checks.push({
    name: "FRESH: __drizzle_migrations com 8 marcas; última = when(0012)",
    ok: m.length === 8 && Number(m[m.length - 1]!.created_at) === WHEN_0012,
    detail: `rows=${m.length} last=${String(m[m.length - 1]?.created_at)}`,
  });
  // repetição segura
  let again: string | null = null;
  try {
    await migrate(db, { migrationsFolder: path.join(REPO, "drizzle") });
  } catch (e) {
    again = e instanceof Error ? e.message : String(e);
  }
  const m2 = await marks(c);
  checks.push({
    name: "FRESH: migrate() repetido é no-op (sem duplicate column, sem marcas extra)",
    ok: again === null && m2.length === 8,
    detail: again ?? `ok rows=${m2.length}`,
  });
  // bloqueio journal-only documentado (ANTES de qualquer ensureSchema)
  checks.push({
    name: "FRESH: [bloqueio documentado] memberships AUSENTE numa BD migrate-only (0005 não journalada)",
    ok: !(await objectExists(c, "memberships")),
    detail: "ausente — provisionamento migrate-only continua bloqueado (ver relatório)",
  });
  // regressão ensureSchema sobre BD migrada
  const { ensureSchema } = await import("../src/db/client");
  let esErr: string | null = null;
  try {
    await ensureSchema();
  } catch (e) {
    esErr = e instanceof Error ? e.message : String(e);
  }
  checks.push({
    name: "FRESH: ensureSchema() sobre BD migrada (regressão, tolera duplicate)",
    ok: esErr === null,
    detail: esErr ?? "ok",
  });
  c.close();
  return { phase: "FRESH", checks };
}

// ───────────────────────────── LEGACY ─────────────────────────────

async function phaseLEGACY(): Promise<PhaseResult> {
  const checks: Check[] = [];
  const url = process.env.DATABASE_URL!;
  const c = await rawClient(url);
  await applyRaw(c);
  await seed(c);
  const before = {
    tenants: await count(c, "tenants"),
    users: await count(c, "users"),
    playlists: await count(c, "playlists"),
    contents: await count(c, "contents"),
    items: await count(c, "playlist_items"),
    devices: await count(c, "devices"),
  };
  c.close();

  const r1 = runReconcile(process.env);
  checks.push({
    name: "LEGACY: reconcile exit 0 em BD anterior à coluna",
    ok: r1.status === 0 && /RECONCILE-0012: OK/.test(r1.out),
    detail: r1.status === 0 ? "ok" : r1.out.slice(-400),
  });
  const c2 = await rawClient(url);
  const after = {
    tenants: await count(c2, "tenants"),
    users: await count(c2, "users"),
    playlists: await count(c2, "playlists"),
    contents: await count(c2, "contents"),
    items: await count(c2, "playlist_items"),
    devices: await count(c2, "devices"),
  };
  checks.push({
    name: "LEGACY: dados preservados",
    ok: JSON.stringify(before) === JSON.stringify(after),
    detail: `${JSON.stringify(after)}`,
  });
  const col = await colDef(c2);
  const m = await marks(c2);
  checks.push({
    name: "LEGACY: coluna aplicada e verificada; 8 marcas (última = when 0012)",
    ok: !!col && col.type.toUpperCase() === "TEXT" && m.length === 8 && Number(m[m.length - 1]!.created_at) === WHEN_0012,
    detail: `col=${JSON.stringify(col)} marks=${m.length}`,
  });
  c2.close();

  // migrate() depois da reconciliação → no-op (sem duplicate column)
  const { db } = await import("../src/db/client");
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  let migErr: string | null = null;
  try {
    await migrate(db, { migrationsFolder: path.join(REPO, "drizzle") });
  } catch (e) {
    migErr = e instanceof Error ? e.message : String(e);
  }
  checks.push({
    name: "LEGACY: migrate() após reconcile é no-op (repetição segura)",
    ok: migErr === null,
    detail: migErr ?? "ok",
  });
  // reconcile idempotente
  const r2 = runReconcile(process.env);
  checks.push({
    name: "LEGACY: reconcile 2ª vez → já marcada, exit 0",
    ok: r2.status === 0 && /já marcada/.test(r2.out),
    detail: r2.status === 0 ? "ok" : r2.out.slice(-300),
  });
  return { phase: "LEGACY", checks };
}

// ───────────────────────────── ENSURE ─────────────────────────────

async function phaseENSURE(): Promise<PhaseResult> {
  const checks: Check[] = [];
  const url = process.env.DATABASE_URL!;
  const c = await rawClient(url);
  await applyRaw(c);
  await seed(c);
  c.close();
  // coluna chega via ensureSchema REAL (caminho dos ambientes actuais)
  const { ensureSchema } = await import("../src/db/client");
  await ensureSchema();
  const r1 = runReconcile(process.env);
  checks.push({
    name: "ENSURE: reconcile exit 0 sobre coluna criada por ensureSchema()",
    ok: r1.status === 0 && /RECONCILE-0012: OK/.test(r1.out),
    detail: r1.status === 0 ? "ok" : r1.out.slice(-400),
  });
  const c2 = await rawClient(url);
  const devicesRow = await c2.execute("SELECT id, manifest_version FROM devices WHERE id='d1'");
  const m = await marks(c2);
  checks.push({
    name: "ENSURE: dados preservados + 8 marcas",
    ok: devicesRow.rows.length === 1 && Number(devicesRow.rows[0]!.manifest_version) === 5 && m.length === 8,
    detail: `device=${JSON.stringify(devicesRow.rows[0])} marks=${m.length}`,
  });
  c2.close();
  const { db } = await import("../src/db/client");
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  let migErr: string | null = null;
  try {
    await migrate(db, { migrationsFolder: path.join(REPO, "drizzle") });
  } catch (e) {
    migErr = e instanceof Error ? e.message : String(e);
  }
  checks.push({
    name: "ENSURE: migrate() após reconcile é no-op",
    ok: migErr === null,
    detail: migErr ?? "ok",
  });
  let esErr: string | null = null;
  try {
    await ensureSchema();
  } catch (e) {
    esErr = e instanceof Error ? e.message : String(e);
  }
  checks.push({
    name: "ENSURE: ensureSchema() continua funcional após reconcile (regressão)",
    ok: esErr === null,
    detail: esErr ?? "ok",
  });
  return { phase: "ENSURE", checks };
}

// ───────────────────────────── WRONGDEF ─────────────────────────────

async function phaseWRONGDEF(): Promise<PhaseResult> {
  const checks: Check[] = [];
  const url = process.env.DATABASE_URL!;
  const c = await rawClient(url);
  await applyRaw(c);
  await seed(c);
  // coluna com definição ERRADA (tipo/default/notnull divergentes)
  await c.execute("ALTER TABLE devices ADD COLUMN effective_playback_key integer NOT NULL DEFAULT '0'");
  c.close();
  const r1 = runReconcile(process.env);
  checks.push({
    name: "WRONGDEF: reconcile FALHA explicitamente",
    ok: r1.status !== 0 && /definição inesperada/.test(r1.out),
    detail: r1.out.split("\n").filter((l) => l.includes("FALHA")).join(" ").slice(0, 220),
  });
  const c2 = await rawClient(url);
  const m = await marks(c2);
  const col = await colDef(c2);
  checks.push({
    name: "WRONGDEF: NADA marcado (sem marcação falsa); coluna intocada (INTEGER)",
    ok: m.length === 0 && col?.type.toUpperCase() === "INTEGER",
    detail: `marks=${m.length} type=${col?.type}`,
  });
  c2.close();
  const r2 = runReconcile(process.env);
  checks.push({
    name: "WRONGDEF: 2ª execução continua a falhar (sem marcas parciais)",
    ok: r2.status !== 0 && /definição inesperada/.test(r2.out),
    detail: `exit=${r2.status}`,
  });
  return { phase: "WRONGDEF", checks };
}

// ───────────────────────────── master ─────────────────────────────

const PHASES = ["FRESH", "LEGACY", "ENSURE", "WRONGDEF"] as const;

async function runChild(phase: string): Promise<PhaseResult> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `v360-s12i-${phase.toLowerCase()}-`));
  const dbFile = path.join(tmp, "test.db").replace(/\\/g, "/");
  const env = {
    ...process.env,
    DATABASE_URL: `file:${dbFile}`,
    TURSO_DATABASE_URL: `file:${dbFile}`,
    DATABASE_AUTH_TOKEN: "",
    TURSO_AUTH_TOKEN: "",
    MEDIA_STORAGE_PROVIDER: "local",
    MEDIA_LOCAL_DIR: path.join(tmp, "uploads").replace(/\\/g, "/"),
    AUTH_SECRET: "schema-0012-impl-secret-32-chars-ok!!",
  };
  try {
    const out = execFileSync(process.execPath, ["--import", "tsx", __filename, phase], {
      env,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      cwd: REPO,
    });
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
    const fn = { FRESH: phaseFRESH, LEGACY: phaseLEGACY, ENSURE: phaseENSURE, WRONGDEF: phaseWRONGDEF }[phase];
    if (!fn) throw new Error("fase desconhecida: " + phase);
    emit(await fn());
  }
  console.log("=== SCHEMA-0012-IMPLEMENTATION (master) ===");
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
    console.log(`SCHEMA-0012-IMPLEMENTATION: FAIL (${fails})`);
    process.exit(1);
  }
  console.log("SCHEMA-0012-IMPLEMENTATION: PASS");
}

main().catch((e) => {
  console.error("SCHEMA-0012-IMPLEMENTATION FAILED:", e);
  process.exit(1);
});
