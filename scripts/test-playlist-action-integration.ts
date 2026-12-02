/**
 * PLAYLIST-ACTION-INT-01 — Prova de integração B1 (Server Actions REAIS).
 *
 * Invoca as Server Actions reais de src/app/admin/playlists/actions.ts com o
 * pipeline de autenticação 100% real (JWT HS256, verificação jose, lookup de
 * utilizador, membership, tenant operável, gate RBAC real). Stubs APENAS na
 * fronteira de framework (via cjs-preload.cjs):
 *   - "next/headers".cookies → cookie jar em memória (token real injectado)
 *   - "next/cache".revalidatePath → registo de chamadas
 *
 * BD SQLite temporária (migrações 0000–0011 + colunas self-heal, replicando
 * as BD existentes). Sem .env.local, sem serviços remotos.
 *
 * Run: node --require tsx/cjs --require ./scripts/gap-lab/cjs-preload.cjs \
 *        scripts/test-playlist-action-integration.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const STAMP = Date.now().toString(36);
const TMP = fs.mkdtempSync(path.join("C:\\Temp\\", `v360-b1-${STAMP}-`));
const DB_FILE = path.join(TMP, "b1.db").replace(/\\/g, "/");

process.env.DATABASE_URL = `file:${DB_FILE}`;
process.env.DATABASE_AUTH_TOKEN = "";
process.env.MEDIA_STORAGE_PROVIDER = "local";
process.env.MEDIA_LOCAL_DIR = path.join(TMP, "uploads").replace(/\\/g, "/");
process.env.AUTH_SECRET = `b1-int-secret-${STAMP}-nao-usar-fora-de-teste`;

declare global {
  // eslint-disable-next-line no-var
  var __v360SessionToken: string | undefined;
  // eslint-disable-next-line no-var
  var __v360RevalidateCalls: { fn: string; path?: string }[] | undefined;
}

type DbKit = typeof import("../src/db");

async function seedUser(
  db: DbKit["db"],
  schema: DbKit["schema"],
  params: { email: string; name: string; role: string; tenantId: string },
) {
  const id = crypto.randomUUID();
  await db.insert(schema.users).values({
    id,
    email: params.email,
    name: params.name,
    passwordHash: "x",
    role: params.role,
    tenantId: params.tenantId,
  });
  await db.insert(schema.memberships).values({
    id: `${id}:m`,
    userId: id,
    tenantId: params.tenantId,
    role: params.role,
    status: "ACTIVE",
  });
  return id;
}

async function main() {
  console.log("=== PLAYLIST-ACTION-INT-01 — Server Actions reais (B1) ===");
  console.log("Temp dir:", TMP);

  // BD no estado das existentes: migrações + colunas self-heal.
  const { createClient } = require("@libsql/client") as typeof import("@libsql/client");
  const raw = createClient({ url: `file:${DB_FILE}` });
  for (const f of fs.readdirSync("drizzle").filter((x) => x.endsWith(".sql")).sort()) {
    await raw.executeMultiple(fs.readFileSync(path.join("drizzle", f), "utf8"));
  }
  for (const alter of [
    "ALTER TABLE devices ADD COLUMN effective_playback_key text",
    "ALTER TABLE playlist_items ADD COLUMN fit_mode text NOT NULL DEFAULT 'black'",
  ]) {
    try {
      await raw.execute(alter);
    } catch (e) {
      if (!String(e).toLowerCase().includes("duplicate column")) throw e;
    }
  }

  const { createTenant } = require("../src/services/tenants") as typeof import("../src/services/tenants");
  const { createContent } = require("../src/services/contents") as typeof import("../src/services/contents");
  const { getPlaylistWithItems, createPlaylist } = require("../src/services/playlists") as typeof import("../src/services/playlists");
  const { db, schema } = require("../src/db") as DbKit;
  const { createSessionToken } = require("../src/lib/auth") as typeof import("../src/lib/auth");
  const actions = require("../src/app/admin/playlists/actions") as typeof import("../src/app/admin/playlists/actions");

  const tenantA = await createTenant({ name: `B1-A-${STAMP}`, slug: `b1-a-${STAMP}` });
  const tenantB = await createTenant({ name: `B1-B-${STAMP}`, slug: `b1-b-${STAMP}` });

  const editorA = await seedUser(db, schema, {
    email: `editor-a-${STAMP}@test.local`,
    name: "Editor A",
    role: "EDITOR",
    tenantId: tenantA,
  });
  const editorB = await seedUser(db, schema, {
    email: `editor-b-${STAMP}@test.local`,
    name: "Editor B",
    role: "EDITOR",
    tenantId: tenantB,
  });
  const viewerA = await seedUser(db, schema, {
    email: `viewer-a-${STAMP}@test.local`,
    name: "Viewer A",
    role: "VIEWER",
    tenantId: tenantA,
  });

  async function signIn(userId: string, email: string, role: string, tenantId: string) {
    globalThis.__v360SessionToken = await createSessionToken({
      id: userId,
      email,
      name: email,
      role: role as never,
      tenantId,
      activeTenantId: tenantId,
    } as never);
  }

  const c1 = await createContent(
    { type: "TEXT", title: "B1 Slide Um", durationMs: 5000, payload: { body: "1" }, status: "ACTIVE" },
    tenantA,
  );
  const c2 = await createContent(
    { type: "TEXT", title: "B1 Slide Dois", durationMs: 7000, payload: { body: "2" }, status: "ACTIVE" },
    tenantA,
  );
  const playlistId = await createPlaylist(
    { name: `B1-PL-${STAMP}`, description: "original" },
    tenantA,
  );

  // [1] ACÇÃO REAL com sessão REAL (EDITOR tem manage_playlists).
  console.log("\n[1] addPlaylistItemAction: id devolvido == persistido + revalida");
  await signIn(editorA, `editor-a-${STAMP}@test.local`, "EDITOR", tenantA);
  globalThis.__v360RevalidateCalls = [];
  const id1 = await actions.addPlaylistItemAction(playlistId, c1);
  assert.ok(id1 && typeof id1 === "string", "acção deve devolver o id");
  let pl = await getPlaylistWithItems(playlistId, tenantA);
  assert.equal(pl?.items.length, 1);
  assert.equal(pl?.items[0].id, id1, "id devolvido == id persistido");
  assert.equal(pl?.items[0].position, 0);
  let calls = globalThis.__v360RevalidateCalls!.map((c) => c.path);
  assert.ok(calls.includes(`/admin/playlists/${playlistId}`), "revalida rota da playlist");
  assert.ok(calls.includes("/admin/playlists"), "revalida listagem");
  console.log("  ✓ id:", id1);
  console.log("  ✓ revalidatePath:", calls.join(" | "));

  // [2] Segundo item — posição incremental.
  globalThis.__v360RevalidateCalls = [];
  const id2 = await actions.addPlaylistItemAction(playlistId, c2);
  pl = await getPlaylistWithItems(playlistId, tenantA);
  assert.equal(pl?.items.length, 2);
  assert.equal(pl?.items[1].id, id2);
  assert.equal(pl?.items[1].position, 1);
  console.log("  ✓ segundo item em position 1:", id2);

  // [3] Defaults persistidos da BD (para a análise fitMode do relatório).
  const fitRow = await raw.execute({
    sql: "SELECT fit_mode, transition, active FROM playlist_items WHERE id = ?",
    args: [id2],
  });
  assert.equal(fitRow.rows[0].fit_mode, "black");
  assert.equal(fitRow.rows[0].transition, "fade");
  assert.equal(Number(fitRow.rows[0].active), 1);
  console.log("  ✓ persistido: fit_mode=black, transition=fade, active=1");

  // [4] Fluxo "guardar" real tal como handleSave: detalhes + reordenação.
  console.log("\n[4] updatePlaylistDetailsAction + reorderPlaylistItemsAction");
  globalThis.__v360RevalidateCalls = [];
  await actions.updatePlaylistDetailsAction(playlistId, {
    name: "B1 Nome Editado",
    description: "descrição editada",
  });
  await actions.reorderPlaylistItemsAction(playlistId, [id2, id1]);
  pl = await getPlaylistWithItems(playlistId, tenantA);
  assert.equal(pl?.name, "B1 Nome Editado");
  assert.equal(pl?.description, "descrição editada");
  assert.deepEqual(pl?.items.map((i) => i.id), [id2, id1]);
  assert.deepEqual(pl?.items.map((i) => i.position), [0, 1]);
  calls = globalThis.__v360RevalidateCalls!.map((c) => c.path);
  console.log("  ✓ detalhes + ordem persistidos; revalidatePath:", calls.join(" | "));

  // [5] "Reload" — releitura confirma persistência estável.
  const plReload = await getPlaylistWithItems(playlistId, tenantA);
  assert.deepEqual(plReload?.items.map((i) => i.id), [id2, id1]);
  console.log("  ✓ reload: ordem [id2, id1] mantida");

  // [6] RBAC real: VIEWER (sem manage_playlists) é rejeitado na acção.
  console.log("\n[6] RBAC real — VIEWER rejeitado:");
  await signIn(viewerA, `viewer-a-${STAMP}@test.local`, "VIEWER", tenantA);
  await assert.rejects(
    () => actions.addPlaylistItemAction(playlistId, c1),
    /Forbidden/i,
    "VIEWER não tem manage_playlists",
  );
  console.log("  ✓ requireSession (real) rejeitou VIEWER com Forbidden");

  // [7] Isolamento de tenant real: EDITOR do tenant B não toca na playlist de A.
  console.log("\n[7] Cross-tenant rejeitado:");
  await signIn(editorB, `editor-b-${STAMP}@test.local`, "EDITOR", tenantB);
  await assert.rejects(
    () => actions.addPlaylistItemAction(playlistId, c2),
    /not found/i,
  );
  await assert.rejects(
    () => actions.reorderPlaylistItemsAction(playlistId, [id1, id2]),
    /not found/i,
  );
  console.log("  ✓ add/reorder cross-tenant rejeitados");

  // [8] Sem sessão → Unauthorized.
  console.log("\n[8] Sem sessão → Unauthorized:");
  globalThis.__v360SessionToken = undefined;
  await assert.rejects(() => actions.addPlaylistItemAction(playlistId, c1), /Unauthorized/i);
  console.log("  ✓ rejeitado sem cookie de sessão");

  // [9] Remoção real + revalidação.
  await signIn(editorA, `editor-a-${STAMP}@test.local`, "EDITOR", tenantA);
  globalThis.__v360RevalidateCalls = [];
  await actions.removePlaylistItemAction(playlistId, id2);
  pl = await getPlaylistWithItems(playlistId, tenantA);
  assert.equal(pl?.items.length, 1);
  assert.equal(pl?.items[0].id, id1);
  calls = globalThis.__v360RevalidateCalls!.map((c) => c.path);
  assert.ok(calls.includes(`/admin/playlists/${playlistId}`));
  console.log("  ✓ remoção persistida + revalidação:", calls.join(" | "));

  console.log("\nPLAYLIST-ACTION-INT-01: PASS");
  console.log("TMPDIR=" + TMP);
}

main().catch((err) => {
  console.error("PLAYLIST-ACTION-INT-01 FAILED:", err);
  console.log("TMPDIR=" + TMP);
  process.exit(1);
});
