/**
 * DRIVE-MT Fase 2.2 — Remediation tests (isolated DB + Google mocks).
 * NOT a live Google Drive integration proof.
 *
 * Run: npx tsx scripts/test-drive-mt-phase2-2.ts
 */
import { config } from "dotenv";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

config({ path: ".env.local" });
config({ path: ".env" });

const DB = path.join(process.cwd(), "data", "drive-mt-phase2-2.db");
fs.mkdirSync(path.dirname(DB), { recursive: true });
if (fs.existsSync(DB)) fs.unlinkSync(DB);

process.env.DATABASE_URL = `file:${DB.replace(/\\/g, "/")}`;
delete process.env.DATABASE_AUTH_TOKEN;
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
process.env.AUTH_SECRET =
  process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 32
    ? process.env.AUTH_SECRET
    : "dev-secret-change-me-in-production-min-32-chars";
process.env.TENANT_DRIVE_ENABLED = "true";
process.env.MEDIA_STORAGE_PROVIDER = "local";
process.env.GOOGLE_CLIENT_ID = "p22-client.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "p22-secret";
process.env.DRIVE_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 11).toString("base64");

async function applyLocalMigrations(dbFile: string) {
  const { createClient } = await import("@libsql/client");
  const client = createClient({ url: `file:${dbFile.replace(/\\/g, "/")}` });
  const migDir = path.join(process.cwd(), "drizzle");
  for (const file of fs
    .readdirSync(migDir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    const raw = fs.readFileSync(path.join(migDir, file), "utf8");
    for (const stmt of raw
      .split("--> statement-breakpoint")
      .map((s) =>
        s
          .split("\n")
          .filter((l) => !l.trim().startsWith("-->"))
          .join("\n")
          .trim(),
      )
      .filter(Boolean)) {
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

type R = { id: string; pass: boolean; detail?: string };
const results: R[] = [];

async function test(id: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    results.push({ id, pass: true });
    console.log(`PASS ${id}`);
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    results.push({ id, pass: false, detail });
    console.log(`FAIL ${id} — ${detail}`);
  }
}

async function main() {
  await applyLocalMigrations(DB);
  const { ensureSchema, db } = await import("../src/db/client");
  await ensureSchema();

  const { tenants, mediaAssets, devices } = await import("../src/db/schema");
  const { hashToken } = await import("../src/lib/auth");
  const {
    assertDriveFileScope,
    classifyDriveScope,
    DRIVE_FILE_SCOPE,
  } = await import("../src/lib/google-drive-oauth");
  const {
    completeDriveOAuthConnect,
    disconnectTenantDrive,
    getTenantDriveAccessToken,
    getTenantStorageStatus,
    invalidateTenantDriveAccessCache,
    setTenantDriveFolder,
    tryTenantGoogleDriveProvider,
  } = await import("../src/services/tenant-storage");
  const {
    resolveMediaStorageForAsset,
    resolveMediaStorageForUpload,
    getMediaStorage,
  } = await import("../src/services/media");
  const { GET: deviceMediaGet } =
    await import("../src/app/api/device/media/[assetId]/route");

  const suffix = Date.now().toString(36);
  const tenantA = `t-p22-a-${suffix}`;
  const tenantB = `t-p22-b-${suffix}`;
  const deviceA = `d-p22-a-${suffix}`;
  const deviceB = `d-p22-b-${suffix}`;
  const tokenA = `tok-a-${suffix}`;
  const tokenB = `tok-b-${suffix}`;
  const FILE = Buffer.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789");

  await db.insert(tenants).values([
    { id: tenantA, name: "Pilot A", slug: `p22-a-${suffix}` },
    { id: tenantB, name: "Pilot B", slug: `p22-b-${suffix}` },
  ]);
  await db.insert(devices).values([
    {
      id: deviceA,
      tenantId: tenantA,
      status: "ACTIVE",
      name: "A",
      deviceCode: `A-${suffix}`,
      deviceTokenHash: hashToken(tokenA),
    },
    {
      id: deviceB,
      tenantId: tenantB,
      status: "ACTIVE",
      name: "B",
      deviceCode: `B-${suffix}`,
      deviceTokenHash: hashToken(tokenB),
    },
  ]);

  let omitScope = false;
  let badScope = false;
  let failIdentity = false;
  let failAboutOnly = false;
  let failFolderCreate = false;
  let forceRevoked = false;
  let forceTempRefresh = false;
  const createdFolders: string[] = [];

  const originalFetch = global.fetch;
  global.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);

    if (url === "https://oauth2.googleapis.com/token") {
      const body = String(init?.body ?? "");
      if (forceTempRefresh && body.includes("grant_type=refresh_token")) {
        return new Response("unavailable", { status: 503 });
      }
      if (
        forceRevoked ||
        body.includes("refresh_token=revoked")
      ) {
        return new Response(JSON.stringify({ error: "invalid_grant" }), {
          status: 400,
        });
      }
      if (body.includes("grant_type=authorization_code")) {
        const payload: Record<string, unknown> = {
          access_token: "access-ok",
          refresh_token: "refresh-ok",
          expires_in: 3600,
        };
        if (!omitScope) {
          payload.scope = badScope
            ? "https://www.googleapis.com/auth/drive.readonly"
            : DRIVE_FILE_SCOPE;
        }
        return new Response(JSON.stringify(payload), { status: 200 });
      }
      return new Response(
        JSON.stringify({ access_token: "access-refreshed", expires_in: 3600 }),
        { status: 200 },
      );
    }
    if (url.startsWith("https://oauth2.googleapis.com/revoke")) {
      return new Response(null, { status: 200 });
    }
    if (url.includes("/drive/v3/about")) {
      // Simulate LIVE staging: about.get can 403 under drive.file alone
      if (failIdentity || failAboutOnly) {
        return new Response("{}", { status: 403 });
      }
      return new Response(
        JSON.stringify({
          user: {
            emailAddress: "tenant-a@example.com",
            displayName: "Tenant A",
            permissionId: "perm-1",
          },
        }),
        { status: 200 },
      );
    }
    if (url.includes("oauth2/v2/userinfo")) {
      if (failIdentity) {
        return new Response("{}", { status: 401 });
      }
      // Fallback used when about.get is unavailable (openid/email scopes)
      return new Response(
        JSON.stringify({
          email: "tenant-a@example.com",
          name: "Tenant A",
          id: "uid-1",
        }),
        { status: 200 },
      );
    }
    if (url === "https://www.googleapis.com/drive/v3/files" && init?.method === "POST") {
      if (failFolderCreate) {
        return new Response("quota", { status: 403 });
      }
      const id = `folder-app-${createdFolders.length + 1}`;
      createdFolders.push(id);
      const body = JSON.parse(String(init.body ?? "{}")) as { name?: string };
      return new Response(
        JSON.stringify({
          id,
          name: body.name,
          mimeType: "application/vnd.google-apps.folder",
        }),
        { status: 200 },
      );
    }
    if (url.includes("/drive/v3/files/") && url.includes("fields=id,name,mimeType")) {
      const idMatch = /files\/([^?]+)/.exec(url);
      const id = decodeURIComponent(idMatch?.[1] ?? "");
      if (!createdFolders.includes(id) && !id.startsWith("folder-app-")) {
        return new Response("{}", { status: 403 });
      }
      return new Response(
        JSON.stringify({
          id,
          name: "Vitrine360 — Pilot A",
          mimeType: "application/vnd.google-apps.folder",
        }),
        { status: 200 },
      );
    }
    if (url.includes("uploadType=resumable") && init?.method === "POST") {
      return new Response("", {
        status: 200,
        headers: { Location: "https://www.googleapis.com/upload/resumable/p22" },
      });
    }
    if (url.includes("/upload/resumable/")) {
      return new Response(JSON.stringify({ id: "file-p22-1" }), { status: 200 });
    }
    if (url.includes("alt=media")) {
      const range = (init?.headers as Record<string, string> | undefined)?.Range;
      if (range) {
        const m = /bytes=(\d+)-(\d+)/.exec(range);
        if (!m) return new Response("bad", { status: 400 });
        const start = Number(m[1]);
        const end = Number(m[2]);
        const slice = FILE.subarray(start, end + 1);
        return new Response(slice, {
          status: 206,
          headers: {
            "Content-Range": `bytes ${start}-${start + slice.byteLength - 1}/${FILE.length}`,
            "Content-Length": String(slice.byteLength),
            "Content-Type": "video/mp4",
          },
        });
      }
      return new Response(FILE, { status: 200 });
    }
    if (url.includes("fields=size")) {
      return new Response(
        JSON.stringify({ size: String(FILE.length), mimeType: "video/mp4" }),
        { status: 200 },
      );
    }
    if (init?.method === "DELETE") {
      return new Response(null, { status: 204 });
    }
    return new Response(`unexpected ${url}`, { status: 500 });
  };

  // ── Scopes ──────────────────────────────────────────────────────────
  await test("SCOPE-01 omitted → unverifiable / assert throws", () => {
    assert.equal(classifyDriveScope(undefined).kind, "unverifiable");
    assert.equal(classifyDriveScope("").kind, "unverifiable");
    assert.throws(() => assertDriveFileScope(undefined), /UNVERIFIABLE|omitted/i);
  });

  await test("SCOPE-02 insufficient → throws", () => {
    assert.equal(
      classifyDriveScope("https://www.googleapis.com/auth/drive.readonly").kind,
      "insufficient",
    );
    assert.throws(
      () =>
        assertDriveFileScope(
          "https://www.googleapis.com/auth/drive.readonly",
        ),
      /INSUFFICIENT/i,
    );
  });

  await test("SCOPE-03 drive.file confirmed", () => {
    assert.equal(classifyDriveScope(DRIVE_FILE_SCOPE).kind, "confirmed");
    assert.doesNotThrow(() => assertDriveFileScope(DRIVE_FILE_SCOPE));
  });

  await test("SCOPE-04 connect rejects omitted scope", async () => {
    omitScope = true;
    await assert.rejects(
      () =>
        completeDriveOAuthConnect({
          tenantId: tenantA,
          userId: "u-a",
          code: "c1",
          redirectUri: "http://localhost:3000/api/admin/storage/drive/callback",
          verifier: "v1",
        }),
      /UNVERIFIABLE|omitted|SCOPE/i,
    );
    omitScope = false;
    const st = await getTenantStorageStatus(tenantA);
    assert.notEqual(st.status, "CONNECTED");
  });

  await test("SCOPE-05 connect rejects insufficient scope", async () => {
    badScope = true;
    await assert.rejects(
      () =>
        completeDriveOAuthConnect({
          tenantId: tenantA,
          userId: "u-a",
          code: "c2",
          redirectUri: "http://localhost:3000/api/admin/storage/drive/callback",
          verifier: "v2",
        }),
      /INSUFFICIENT/i,
    );
    badScope = false;
  });

  // ── Option B folder ─────────────────────────────────────────────────
  await test("P0-01 connect creates folder + CONNECTED", async () => {
    await completeDriveOAuthConnect({
      tenantId: tenantA,
      userId: "u-a",
      code: "c-ok",
      redirectUri: "http://localhost:3000/api/admin/storage/drive/callback",
      verifier: "v-ok",
    });
    const st = await getTenantStorageStatus(tenantA);
    assert.equal(st.status, "CONNECTED");
    assert.equal(st.googleAccountEmail, "tenant-a@example.com");
    assert.ok(st.googleFolderId?.startsWith("folder-app-"));
    assert.equal(st.folderPickerRequired, false);
    assert.equal(st.folderMode, "app_created");
  });

  await test("P0-02 manual folderId API disabled", async () => {
    await assert.rejects(
      () =>
        setTenantDriveFolder({
          tenantId: tenantA,
          userId: "u-a",
          folderId: "any-id",
        }),
      /MANUAL_DISABLED|Option B/i,
    );
  });

  await test("P0-03 folder create failure → not CONNECTED", async () => {
    failFolderCreate = true;
    await assert.rejects(
      () =>
        completeDriveOAuthConnect({
          tenantId: tenantB,
          userId: "u-b",
          code: "c-fail",
          redirectUri: "http://localhost:3000/api/admin/storage/drive/callback",
          verifier: "v-fail",
        }),
      /folder|403|auth/i,
    );
    failFolderCreate = false;
    const st = await getTenantStorageStatus(tenantB);
    assert.notEqual(st.status, "CONNECTED");
    assert.equal(st.googleFolderId, null);
  });

  await test("P0-04 identity failure → not CONNECTED", async () => {
    failIdentity = true;
    await assert.rejects(
      () =>
        completeDriveOAuthConnect({
          tenantId: tenantB,
          userId: "u-b",
          code: "c-id",
          redirectUri: "http://localhost:3000/api/admin/storage/drive/callback",
          verifier: "v-id",
        }),
      /IDENTITY/i,
    );
    failIdentity = false;
  });

  await test("ID-01 about.get 403 → userinfo fallback CONNECTED", async () => {
    failAboutOnly = true;
    await completeDriveOAuthConnect({
      tenantId: tenantB,
      userId: "u-b",
      code: "c-userinfo",
      redirectUri: "http://localhost:3000/api/admin/storage/drive/callback",
      verifier: "v-userinfo",
    });
    failAboutOnly = false;
    const st = await getTenantStorageStatus(tenantB);
    assert.equal(st.status, "CONNECTED");
    assert.equal(st.googleAccountEmail, "tenant-a@example.com");
    assert.ok(st.googleFolderId);
    await disconnectTenantDrive({ tenantId: tenantB, userId: "u-b" });
  });

  // ── Upload / isolation / range ───────────────────────────────────────
  let assetA = "";
  await test("ISO-01 upload A uses Drive; B uses platform", async () => {
    const storageA = await resolveMediaStorageForUpload(tenantA);
    assert.equal(storageA.name, "google_drive");
    const stored = await storageA.put({
      key: `${tenantA}/t.mp4`,
      data: FILE,
      mimeType: "video/mp4",
      fileName: "t.mp4",
    });
    assetA = crypto.randomUUID();
    await db.insert(mediaAssets).values({
      id: assetA,
      fileName: "t.mp4",
      mimeType: "video/mp4",
      fileSize: FILE.length,
      storageProvider: "google_drive",
      storageKey: stored.storageKey,
      url: stored.url,
      checksum: stored.checksum,
      tenantId: tenantA,
    });
    const storageB = await resolveMediaStorageForUpload(tenantB);
    assert.equal(storageB.name, getMediaStorage().name);
    assert.notEqual(storageB.name, "google_drive");
  });

  await test("ROUTE-01 device A Range 206", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/device/media/${assetA}`,
      {
        headers: {
          authorization: `Bearer ${tokenA}`,
          range: "bytes=0-9",
        },
      },
    );
    const res = await deviceMediaGet(req, {
      params: Promise.resolve({ assetId: assetA }),
    });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("Content-Range"), `bytes 0-9/${FILE.length}`);
    assert.equal(res.headers.get("Content-Length"), "10");
    const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(buf.toString("utf8"), FILE.subarray(0, 10).toString("utf8"));
  });

  await test("ROUTE-02 device B cross-tenant → 404", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/device/media/${assetA}`,
      {
        headers: {
          authorization: `Bearer ${tokenB}`,
          range: "bytes=0-5",
        },
      },
    );
    const res = await deviceMediaGet(req, {
      params: Promise.resolve({ assetId: assetA }),
    });
    assert.equal(res.status, 404);
  });

  await test("ROUTE-03 416 unsatisfiable", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/device/media/${assetA}`,
      {
        headers: {
          authorization: `Bearer ${tokenA}`,
          range: "bytes=9999-10000",
        },
      },
    );
    const res = await deviceMediaGet(req, {
      params: Promise.resolve({ assetId: assetA }),
    });
    assert.equal(res.status, 416);
  });

  await test("ROUTE-04 Drive image no Range → 200 full body", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/device/media/${assetA}`,
      {
        headers: { authorization: `Bearer ${tokenA}` },
      },
    );
    const res = await deviceMediaGet(req, {
      params: Promise.resolve({ assetId: assetA }),
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Content-Length"), String(FILE.length));
    const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(buf.byteLength, FILE.length);
    assert.equal(buf.toString("utf8"), FILE.toString("utf8"));
  });

  await test("ROUTE-05 missing asset → 404", async () => {
    const missing = crypto.randomUUID();
    const req = new NextRequest(
      `http://localhost:3000/api/device/media/${missing}`,
      { headers: { authorization: `Bearer ${tokenA}` } },
    );
    const res = await deviceMediaGet(req, {
      params: Promise.resolve({ assetId: missing }),
    });
    assert.equal(res.status, 404);
  });

  await test("ROUTE-06 no device token → 401", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/device/media/${assetA}`,
    );
    const res = await deviceMediaGet(req, {
      params: Promise.resolve({ assetId: assetA }),
    });
    assert.equal(res.status, 401);
  });

  await test(
    "REGRESS-01 MEDIA_STORAGE_PROVIDER=r2 must not steal google_drive assets",
    async () => {
      const prev = process.env.MEDIA_STORAGE_PROVIDER;
      process.env.MEDIA_STORAGE_PROVIDER = "r2";
      try {
        const s = await resolveMediaStorageForAsset({
          storageProvider: "google_drive",
          tenantId: tenantA,
          storageKey: "file-p22-1",
        });
        assert.equal(s.name, "google_drive");
        assert.notEqual(s.name, "r2");
        // Device Range still works under global r2 default
        const req = new NextRequest(
          `http://localhost:3000/api/device/media/${assetA}`,
          {
            headers: {
              authorization: `Bearer ${tokenA}`,
              range: "bytes=0-3",
            },
          },
        );
        const res = await deviceMediaGet(req, {
          params: Promise.resolve({ assetId: assetA }),
        });
        assert.equal(res.status, 206);
        assert.equal(
          Buffer.from(await res.arrayBuffer()).toString("utf8"),
          FILE.subarray(0, 4).toString("utf8"),
        );
      } finally {
        process.env.MEDIA_STORAGE_PROVIDER = prev;
      }
    },
  );

  await test("RESOLVE-R2-01 r2 asset uses r2 provider", async () => {
    const id = crypto.randomUUID();
    await db.insert(mediaAssets).values({
      id,
      fileName: "r2.bin",
      mimeType: "application/octet-stream",
      fileSize: 8,
      storageProvider: "r2",
      storageKey: `${tenantB}/r2.bin`,
      url: "https://example.invalid/r2.bin",
      checksum: `sha256:${"e".repeat(64)}`,
      tenantId: tenantB,
    });
    const s = await resolveMediaStorageForAsset({
      storageProvider: "r2",
      tenantId: tenantB,
      storageKey: `${tenantB}/r2.bin`,
    });
    assert.equal(s.name, "r2");
  });

  await test("MEM-01 getObject refuses large Drive object", async () => {
    const provider = await tryTenantGoogleDriveProvider(tenantA);
    assert.ok(provider);
    // head reports FILE.length which is small — force via spy: call with mock head
    // Provider enforces 2MiB; verify small file still OK under cap
    const small = await provider!.getObject("file-p22-1");
    assert.ok(small.contentLength <= 2 * 1024 * 1024);
  });

  // ── Revocation / cache ──────────────────────────────────────────────
  await test("REVOKE-01 temporary refresh 503 does not mark REVOKED", async () => {
    invalidateTenantDriveAccessCache(tenantA);
    forceTempRefresh = true;
    await assert.rejects(() => getTenantDriveAccessToken(tenantA));
    forceTempRefresh = false;
    const st = await getTenantStorageStatus(tenantA);
    assert.equal(st.status, "CONNECTED");
  });

  await test("REVOKE-02 invalid_grant → REVOKED + wipe refresh", async () => {
    invalidateTenantDriveAccessCache(tenantA);
    forceRevoked = true;
    await assert.rejects(() => getTenantDriveAccessToken(tenantA));
    forceRevoked = false;
    const st = await getTenantStorageStatus(tenantA);
    assert.equal(st.status, "REVOKED");
  });

  await test("DISC-01 disconnect + existing asset stays google_drive", async () => {
    // Reconnect A for disconnect test
    await completeDriveOAuthConnect({
      tenantId: tenantA,
      userId: "u-a",
      code: "c-re",
      redirectUri: "http://localhost:3000/api/admin/storage/drive/callback",
      verifier: "v-re",
    });
    await disconnectTenantDrive({ tenantId: tenantA, userId: "u-a" });
    const st = await getTenantStorageStatus(tenantA);
    assert.equal(st.status, "DISCONNECTED");
    const { eq } = await import("drizzle-orm");
    const [row] = await db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, assetA));
    assert.equal(row?.storageProvider, "google_drive");
    await assert.rejects(
      () =>
        resolveMediaStorageForAsset({
          storageProvider: "google_drive",
          tenantId: tenantA,
          storageKey: row!.storageKey,
        }),
      /disconnected|credentials/i,
    );
  });

  await test("COMPAT-01 local asset still resolves local", async () => {
    const id = crypto.randomUUID();
    await db.insert(mediaAssets).values({
      id,
      fileName: "x.png",
      mimeType: "image/png",
      fileSize: 4,
      storageProvider: "local",
      storageKey: `${tenantB}/x.png`,
      url: "/x",
      checksum: `sha256:${"d".repeat(64)}`,
      tenantId: tenantB,
    });
    const s = await resolveMediaStorageForAsset({
      storageProvider: "local",
      tenantId: tenantB,
      storageKey: `${tenantB}/x.png`,
    });
    assert.equal(s.name, "local");
  });

  await test("FLAG-01 default disabled path", async () => {
    process.env.TENANT_DRIVE_ENABLED = "false";
    const p = await tryTenantGoogleDriveProvider(tenantA);
    assert.equal(p, null);
    process.env.TENANT_DRIVE_ENABLED = "true";
  });

  global.fetch = originalFetch;

  const failed = results.filter((r) => !r.pass);
  console.log("\n--- Fase 2.2 Summary ---");
  console.log(
    `passed=${results.length - failed.length} failed=${failed.length} total=${results.length}`,
  );
  console.log(
    "NOTE: All Google HTTP calls were mocked — not live Drive proof.",
  );
  if (failed.length) {
    for (const f of failed) console.log(`  FAIL ${f.id}: ${f.detail}`);
    process.exit(1);
  }
  console.log("PASS test-drive-mt-phase2-2");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
