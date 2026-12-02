/**
 * PLAYLIST-BUILDER-E2E-01 — Prova B2 (fluxo REAL no browser).
 *
 * Sobe `next dev` isolado (SQLite temporária + storage local temporário,
 * sem .env.local remoto) e conduz o PlaylistBuilder REAL via Playwright:
 *   login real → editar nome (não guardar) → adicionar conteúdo → item
 *   aparece de imediato e edição não-guardada preservada → guardar →
 *   reload → ordem/nome persistidos. Verifica também a divergência de
 *   fitMode optimista ("contain") vs. persistido ("black").
 *
 * Não toca em Turso/R2/Drive/Production. Artefactos temporários em C:\Temp.
 *
 * Run: npx tsx scripts/e2e-playlist-builder-flow.ts
 */
import assert from "node:assert/strict";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const STAMP = Date.now().toString(36);
const TMP = fs.mkdtempSync(path.join("C:\\Temp\\", `v360-b2-${STAMP}-`));
const DB_FILE = path.join(TMP, "b2.db").replace(/\\/g, "/");
const PORT = 4317;
const BASE = `http://localhost:${PORT}`;
const PASSWORD = "Admin123!";
const ADMIN_EMAIL = `e2e-admin-${STAMP}@test.local`;

process.env.DATABASE_URL = `file:${DB_FILE}`;
process.env.DATABASE_AUTH_TOKEN = "";
process.env.MEDIA_STORAGE_PROVIDER = "local";
process.env.MEDIA_LOCAL_DIR = path.join(TMP, "uploads").replace(/\\/g, "/");
process.env.AUTH_SECRET = `b2-e2e-secret-${STAMP}-32-chars-minimo-ok!!`;
// Browsers reais do utilizador (o sandbox aponta PLAYWRIGHT_BROWSERS_PATH para
// uma cache vazia; usar a localização padrão onde chromium-1148 existe).
{
  const std = path.join(process.env.USERPROFILE ?? "", "AppData", "Local", "ms-playwright");
  if (fs.existsSync(path.join(std, "chromium_headless_shell-1148"))) {
    process.env.PLAYWRIGHT_BROWSERS_PATH = std;
  }
}

let server: ReturnType<typeof spawn> | null = null;

function log(step: string) {
  console.log(`\n=== ${step} ===`);
}

async function waitServerReady(timeoutMs: number) {
  const start = Date.now();
  for (;;) {
    try {
      const res = await fetch(`${BASE}/admin/login`, { redirect: "manual" });
      if (res.status < 500) return;
    } catch {
      /* ainda a arrancar */
    }
    if (Date.now() - start > timeoutMs) throw new Error("dev server não respondeu a tempo");
    await new Promise((r) => setTimeout(r, 1500));
  }
}

async function main() {
  console.log("=== PLAYLIST-BUILDER-E2E-01 (B2) ===");
  console.log("Temp dir:", TMP, "| Porta:", PORT);

  // ── 1. BD isolada + seed ────────────────────────────────────────────────
  log("1. Seed em SQLite temporária");
  const { createClient } = await import("@libsql/client");
  const raw = createClient({ url: `file:${DB_FILE}` });
  for (const f of fs.readdirSync("drizzle").filter((x) => x.endsWith(".sql")).sort()) {
    await raw.executeMultiple(fs.readFileSync(path.join("drizzle", f), "utf8"));
  }
  for (const alter of [
    "ALTER TABLE devices ADD COLUMN effective_playback_key text",
    "ALTER TABLE playlist_items ADD COLUMN fit_mode text NOT NULL DEFAULT 'black'",
  ]) {
    try { await raw.execute(alter); } catch (e) {
      if (!String(e).toLowerCase().includes("duplicate column")) throw e;
    }
  }

  const { createTenant } = await import("../src/services/tenants");
  const { createContent } = await import("../src/services/contents");
  const { createPlaylist, addPlaylistItem } = await import("../src/services/playlists");
  const { db, schema } = await import("../src/db");
  const bcrypt = (await import("bcryptjs")).default;

  const tenant = await createTenant({ name: `B2-${STAMP}`, slug: `b2-${STAMP}` });
  const adminId = crypto.randomUUID();
  await db.insert(schema.users).values({
    id: adminId,
    email: ADMIN_EMAIL,
    name: "E2E Admin",
    passwordHash: await bcrypt.hash(PASSWORD, 12),
    role: "SUPER_ADMIN",
    tenantId: tenant,
  });
  await db.insert(schema.memberships).values({
    id: `${adminId}:m`, userId: adminId, tenantId: tenant, role: "SUPER_ADMIN", status: "ACTIVE",
  });
  const c1 = await createContent(
    { type: "TEXT", title: "E2E Slide Um", durationMs: 5000, payload: { body: "um" }, status: "ACTIVE" },
    tenant,
  );
  const c2 = await createContent(
    { type: "TEXT", title: "E2E Slide Dois", durationMs: 7000, payload: { body: "dois" }, status: "ACTIVE" },
    tenant,
  );
  const playlistId = await createPlaylist({ name: `B2-PL-${STAMP}`, description: "orig" }, tenant);
  await addPlaylistItem({ playlistId, contentId: c1, tenantId: tenant });
  console.log("  ✓ tenant/admin/2 conteúdos/playlist com 1 item");

  // ── 2. next dev isolado (sem variáveis remotas) ─────────────────────────
  log("2. Arranque next dev isolado");
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(childEnv)) {
    if (/^(TURSO_|R2_|GOOGLE_|VERCEL_OIDC)/.test(k)) delete childEnv[k];
  }
  childEnv.DATABASE_URL = `file:${DB_FILE}`;
  childEnv.DATABASE_AUTH_TOKEN = "";
  childEnv.MEDIA_STORAGE_PROVIDER = "local";
  childEnv.MEDIA_LOCAL_DIR = path.join(TMP, "uploads").replace(/\\/g, "/");
  childEnv.AUTH_SECRET = process.env.AUTH_SECRET!;
  childEnv.NEXT_PUBLIC_APP_URL = BASE;

  server = spawn("npx", ["next", "dev", "-p", String(PORT)], {
    cwd: process.cwd(),
    env: childEnv,
    stdio: ["ignore", "pipe", "pipe"],
    shell: true,
  });
  server.stdout?.on("data", (d) => process.stdout.write(`[next] ${d}`));
  server.stderr?.on("data", (d) => process.stdout.write(`[next!] ${d}`));
  await waitServerReady(240_000);
  console.log("  ✓ servidor pronto");

  // ── 3. Fluxo Playwright ─────────────────────────────────────────────────
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.setDefaultTimeout(90_000);

  try {
    log("3.1 Login real");
    await page.goto(`${BASE}/admin/login`, { waitUntil: "domcontentloaded" });
    const emailInput = page.locator("#email");
    await emailInput.waitFor();
    // Aguardar hidratação: o form tem defaults; preencher só quando o valor "pega".
    for (let attempt = 0; attempt < 10; attempt++) {
      await page.waitForTimeout(800);
      await emailInput.fill(ADMIN_EMAIL);
      await page.locator("#password").fill(PASSWORD);
      if ((await emailInput.inputValue()) === ADMIN_EMAIL) break;
    }
    assert.equal(await emailInput.inputValue(), ADMIN_EMAIL, "email ficou preenchido após hidratação");
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.waitForURL((url) => new URL(url).pathname === "/admin", { timeout: 90_000 });
    console.log("  ✓ autenticado (redirect para /admin)");

    log("3.2 Abrir editor da playlist");
    await page.goto(`${BASE}/admin/playlists/${playlistId}`, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Editor de Playlist" }).waitFor();
    const nameInput = page.locator("xpath=//label[contains(.,'Nome da Playlist')]/following-sibling::input");
    await nameInput.waitFor();
    assert.equal(await page.locator("p.truncate", { hasText: "E2E Slide" }).count(), 1);
    console.log("  ✓ editor aberto com 1 item");

    log("3.3 Sujar o nome SEM guardar");
    await nameInput.fill(`Nome Sujo E2E ${STAMP}`);
    await page.getByText("Alterações não guardadas").waitFor();
    console.log("  ✓ badge 'Alterações não guardadas' visível");

    log("3.4 Adicionar conteúdo com edição pendente");
    await page.getByRole("button", { name: "Adicionar Conteúdo" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    const row = dialog.locator("div.flex.items-center.justify-between", { hasText: "E2E Slide Dois" });
    await row.getByRole("button", { name: "Adicionar" }).click();
    // Item aparece de imediato (optimista, id real da acção):
    await page.locator("p.truncate", { hasText: "E2E Slide Dois" }).waitFor();
    assert.equal(await page.locator("p.truncate", { hasText: "E2E Slide" }).count(), 2);
    console.log("  ✓ item adicionado aparece IMEDIATAMENTE (2 itens)");
    // Edição pendente preservada:
    assert.equal(await nameInput.inputValue(), `Nome Sujo E2E ${STAMP}`);
    await page.getByText("Alterações não guardadas").waitFor();
    console.log("  ✓ nome não-guardado preservado após adicionar (fix B confirmado no UI real)");

    log("3.5 fitMode — estado optimista vs. persistido");
    let fit = await raw.execute({
      sql: "SELECT fit_mode FROM playlist_items WHERE playlist_id = ? ORDER BY position",
      args: [playlistId],
    });
    assert.equal(fit.rows[1]?.fit_mode, "black", "BD persiste default 'black'");
    console.log("  ✓ BD: item novo persistido com fit_mode=black");
    const newRow = page.locator("div.group", { hasText: "E2E Slide Dois" }).first();
    // O drag handle tem role=button (dnd-kit) — nth() por role é enganador; usar o ícone lucide.
    await newRow.locator("button:has(svg.lucide-settings-2)").click();
    const popover = page.locator("div.w-60");
    await popover.waitFor();
    const fitSelectValue = await popover.locator("select").nth(1).inputValue();
    console.log(`  • select fitMode no popover mostra: "${fitSelectValue}" ("contain" não é opção → cai na 1ª)`);
    await popover.getByRole("button", { name: /Aplicar apresentação/ }).click();
    await page.waitForTimeout(1500);
    fit = await raw.execute({
      sql: "SELECT fit_mode FROM playlist_items WHERE playlist_id = ? ORDER BY position",
      args: [playlistId],
    });
    const leaked = fit.rows[1]?.fit_mode === "contain";
    console.log(
      leaked
        ? "  ⚠ PROVADO: 'Aplicar apresentação' sem tocar no select persistiu fit_mode=contain (estado optimista contamina)"
        : `  • fit_mode após aplicar: ${fit.rows[1]?.fit_mode}`,
    );
    if (!leaked) {
      throw new Error("esperava demonstração da fuga 'contain'; obtido: " + String(fit.rows[1]?.fit_mode));
    }
    await page.keyboard.press("Escape");

    log("3.6 Guardar e recarregar");
    await page.getByRole("button", { name: "Guardar Alterações" }).click();
    await page.getByRole("button", { name: /Guardado!/ }).waitFor();
    console.log("  ✓ guardado");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Editor de Playlist" }).waitFor();
    const nameInput2 = page.locator("xpath=//label[contains(.,'Nome da Playlist')]/following-sibling::input");
    assert.equal(await nameInput2.inputValue(), `Nome Sujo E2E ${STAMP}`, "nome persistiu após reload");
    const titles = await page.locator("p.truncate").allTextContents();
    const e2eTitles = titles.filter((t) => t.includes("E2E Slide"));
    assert.deepEqual(e2eTitles, ["E2E Slide Um", "E2E Slide Dois"], "ordem preservada após reload");
    console.log("  ✓ reload: nome e ordem [Um, Dois] persistidos");

    const finalRows = await raw.execute({
      sql: "SELECT position, fit_mode FROM playlist_items WHERE playlist_id = ? ORDER BY position",
      args: [playlistId],
    });
    assert.equal(finalRows.rows.length, 2);
    assert.equal(Number(finalRows.rows[0].position), 0);
    assert.equal(Number(finalRows.rows[1].position), 1);
    console.log("  ✓ BD confirma posições 0/1");

    await browser.close();
    console.log("\nPLAYLIST-BUILDER-E2E-01: PASS");
  } catch (err) {
    try {
      await page.screenshot({ path: path.join(TMP, "failure.png"), fullPage: true });
      console.error("screenshot:", path.join(TMP, "failure.png"));
    } catch { /* ignore */ }
    await browser.close().catch(() => {});
    throw err;
  }
  console.log("TMPDIR=" + TMP);
}

main()
  .catch((err) => {
    console.error("PLAYLIST-BUILDER-E2E-01 FAILED:", err);
    process.exitCode = 1;
  })
  .finally(() => {
    if (server?.pid) {
      try {
        execSync(`taskkill /PID ${server.pid} /T /F`, { stdio: "ignore" });
        console.log("dev server terminado (pid " + server.pid + ")");
      } catch { /* já morto */ }
    }
    console.log("TMPDIR=" + TMP);
  });
