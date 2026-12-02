/**
 * DRIVE-MT Fase 2.1 — Staging readiness review tests (isolated file DB + mocks).
 * Does NOT hit production Turso or live Google. Does NOT deploy.
 *
 * Focus: full device-media route Range behaviour, cross-tenant isolation,
 * disconnect/revocation outcome for existing Drive assets.
 *
 * Run: npx tsx scripts/review-drive-mt-phase2-1.ts
 */
import { config } from "dotenv";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

config({ path: ".env.local" });
config({ path: ".env" });

const DB = path.join(process.cwd(), "data", "drive-mt-phase2-1-review.db");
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
process.env.GOOGLE_CLIENT_ID = "review-client.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "review-secret";
process.env.DRIVE_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");

async function applyLocalMigrations(dbFile: string) {
  const { createClient } = await import("@libsql/client");
  const client = createClient({ url: `file:${dbFile.replace(/\\/g, "/")}` });
  const migDir = path.join(process.cwd(), "drizzle");
  for (const file of fs.readdirSync(migDir).filter((f) => f.endsWith(".sql")).sort()) {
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

  const { tenants, mediaAssets, devices, tenantStorageConfigs } =
    await import("../src/db/schema");
  const { hashToken } = await import("../src/lib/auth");
  const { encryptDriveSecret } = await import("../src/lib/drive-token-crypto");
  const {
    disconnectTenantDrive,
    getTenantDriveAccessToken,
    getTenantStorageStatus,
    setTenantDriveFolder,
    completeDriveOAuthConnect,
  } = await import("../src/services/tenant-storage");
  const { DRIVE_OAUTH_SCOPES, assertDriveFileScope } =
    await import("../src/lib/google-drive-oauth");
  const { verifyDriveFolderAccess } =
    await import("../src/services/media/google-drive-tenant-provider");
  const { resolveMediaStorageForAsset } = await import("../src/services/media");
  const { GET: deviceMediaGet } =
    await import("../src/app/api/device/media/[assetId]/route");
  const { MEDIA_RANGE_MAX_CHUNK } = await import("../src/lib/http-range");

  const suffix = Date.now().toString(36);
  const tenantA = `t-r21-a-${suffix}`;
  const tenantB = `t-r21-b-${suffix}`;
  const deviceA = `d-r21-a-${suffix}`;
  const deviceB = `d-r21-b-${suffix}`;
  const assetA = `a-r21-a-${suffix}`;
  const tokenA = `tok-a-${suffix}`;
  const tokenB = `tok-b-${suffix}`;

  // 100 bytes fixture — known content for Range assertions
  const FILE = Buffer.from(
    Array.from({ length: 100 }, (_, i) => (i % 26) + 65),
  ); // ABC... repeating

  await db.insert(tenants).values([
    { id: tenantA, name: "R21 A", slug: `r21-a-${suffix}` },
    { id: tenantB, name: "R21 B", slug: `r21-b-${suffix}` },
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

  let driveCalls = 0;
  let forceDriveError = false;
  let forceRevokedRefresh = false;
  const originalFetch = global.fetch;

  global.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    driveCalls++;

    if (url === "https://oauth2.googleapis.com/token") {
      const body = String(init?.body ?? "");
      if (forceRevokedRefresh || body.includes("refresh_token=revoked-token")) {
        return new Response(JSON.stringify({ error: "invalid_grant" }), {
          status: 400,
        });
      }
      if (body.includes("grant_type=authorization_code")) {
        return new Response(
          JSON.stringify({
            access_token: "access-ok",
            refresh_token: "refresh-ok",
            expires_in: 3600,
            scope: DRIVE_OAUTH_SCOPES,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ access_token: "access-ok", expires_in: 3600 }),
        { status: 200 },
      );
    }
    if (url.startsWith("https://oauth2.googleapis.com/revoke")) {
      return new Response(null, { status: 200 });
    }
    if (url.includes("oauth2/v2/userinfo")) {
      // Drive-only scope often cannot call userinfo — simulate 401
      return new Response("{}", { status: 401 });
    }
    if (url.includes("/drive/v3/files/") && url.includes("fields=id,name,mimeType")) {
      // Simulate: arbitrary folder ID without Picker grant → 403
      if (url.includes("folder-unpicked")) {
        return new Response("{}", { status: 403 });
      }
      // Picker-granted / app-created folder
      if (url.includes("folder-granted")) {
        return new Response(
          JSON.stringify({
            id: "folder-granted",
            name: "Granted",
            mimeType: "application/vnd.google-apps.folder",
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 403 });
    }
    if (url.includes("alt=media")) {
      if (forceDriveError) {
        return new Response("upstream down", { status: 503 });
      }
      const range = (init?.headers as Record<string, string> | undefined)?.Range;
      if (range) {
        const m = /bytes=(\d+)-(\d+)/.exec(range);
        if (!m) return new Response("bad range", { status: 400 });
        const start = Number(m[1]);
        const end = Number(m[2]);
        const slice = FILE.subarray(start, end + 1);
        return new Response(slice, {
          status: 206,
          headers: {
            "Content-Range": `bytes ${start}-${start + slice.byteLength - 1}/${FILE.length}`,
            "Content-Type": "video/mp4",
            "Content-Length": String(slice.byteLength),
          },
        });
      }
      return new Response(FILE, {
        status: 200,
        headers: {
          "Content-Type": "video/mp4",
          "Content-Length": String(FILE.length),
        },
      });
    }
    if (url.includes("fields=size,mimeType") || url.includes("fields=size")) {
      return new Response(
        JSON.stringify({ size: String(FILE.length), mimeType: "video/mp4" }),
        { status: 200 },
      );
    }
    if (url.includes("uploadType=resumable")) {
      return new Response("", {
        status: 200,
        headers: { Location: "https://www.googleapis.com/upload/resumable/r21" },
      });
    }
    if (url.includes("/upload/resumable/")) {
      return new Response(JSON.stringify({ id: "drive-file-r21" }), {
        status: 200,
      });
    }
    if (init?.method === "DELETE") {
      return new Response(null, { status: 204 });
    }
    return new Response(`unexpected ${url}`, { status: 500 });
  };

  // Seed Drive connection + granted folder + asset for tenant A
  await completeDriveOAuthConnect({
    tenantId: tenantA,
    userId: "user-a",
    code: "code",
    redirectUri: "http://localhost:3000/api/admin/storage/drive/callback",
    verifier: "ver",
  });
  await setTenantDriveFolder({
    tenantId: tenantA,
    userId: "user-a",
    folderId: "folder-granted",
  });

  await db.insert(mediaAssets).values({
    id: assetA,
    fileName: "clip.mp4",
    mimeType: "video/mp4",
    fileSize: FILE.length,
    storageProvider: "google_drive",
    storageKey: "drive-file-r21",
    url: `/api/media/drive/drive-file-r21`,
    checksum: `sha256:${"c".repeat(64)}`,
    tenantId: tenantA,
  });

  async function mediaReq(opts: {
    assetId: string;
    token: string;
    range?: string;
  }) {
    const headers = new Headers({
      authorization: `Bearer ${opts.token}`,
    });
    if (opts.range) headers.set("range", opts.range);
    const req = new NextRequest(
      `http://localhost:3000/api/device/media/${encodeURIComponent(opts.assetId)}`,
      { method: "GET", headers },
    );
    return deviceMediaGet(req, {
      params: Promise.resolve({ assetId: opts.assetId }),
    });
  }

  // ── Folder access model ─────────────────────────────────────────────
  await test("FOLDER-01 unpicked folderId → 403 / reject", async () => {
    const check = await verifyDriveFolderAccess("access-ok", "folder-unpicked");
    assert.equal(check.ok, false);
  });

  await test("FOLDER-02 knowing ID ≠ authorization (setTenant rejects)", async () => {
    await assert.rejects(
      () =>
        setTenantDriveFolder({
          tenantId: tenantA,
          userId: "user-a",
          folderId: "folder-unpicked",
        }),
      /Picker|accessible|drive\.file/i,
    );
  });

  await test("FOLDER-03 no Google Picker in codebase", () => {
    const panel = fs.readFileSync(
      path.join(process.cwd(), "src/features/storage/drive-connect-panel.tsx"),
      "utf8",
    );
    assert.equal(
      /google\.picker|PickerBuilder|drive\.google\.com\/picker/i.test(panel),
      false,
    );
    assert.ok(panel.includes("folderId"), "manual paste UI present");
  });

  await test("OAUTH-01 assertDriveFileScope skips when scope undefined", () => {
    // Documented weakness — must not throw
    assert.doesNotThrow(() => assertDriveFileScope(undefined));
  });

  await test("OAUTH-02 userinfo not available with drive.file alone", async () => {
    const st = await getTenantStorageStatus(tenantA);
    // Email may be null because Drive connect does not request openid/email
    assert.equal(st.status, "CONNECTED");
    // After connect with mocked 401 userinfo:
    assert.equal(st.googleAccountEmail, null);
  });

  // ── Full route Range ────────────────────────────────────────────────
  await test("ROUTE-01 Range bytes=0-9 → 206 + Content-Range + body", async () => {
    const res = await mediaReq({
      assetId: assetA,
      token: tokenA,
      range: "bytes=0-9",
    });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("Content-Range"), "bytes 0-9/100");
    assert.equal(res.headers.get("Content-Length"), "10");
    assert.equal(res.headers.get("Accept-Ranges"), "bytes");
    const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(buf.toString("utf8"), FILE.subarray(0, 10).toString("utf8"));
  });

  await test("ROUTE-02 sequential ranges cover file", async () => {
    const parts: Buffer[] = [];
    for (let start = 0; start < FILE.length; start += 25) {
      const end = Math.min(start + 24, FILE.length - 1);
      const res = await mediaReq({
        assetId: assetA,
        token: tokenA,
        range: `bytes=${start}-${end}`,
      });
      assert.equal(res.status, 206);
      parts.push(Buffer.from(await res.arrayBuffer()));
    }
    assert.deepEqual(Buffer.concat(parts), FILE);
  });

  await test("ROUTE-03 unsatisfiable range → 416", async () => {
    const res = await mediaReq({
      assetId: assetA,
      token: tokenA,
      range: "bytes=1000-1005",
    });
    assert.equal(res.status, 416);
    assert.ok(res.headers.get("Content-Range")?.includes("*/100"));
  });

  await test("ROUTE-04 open-ended range capped by MEDIA_RANGE_MAX_CHUNK", async () => {
    // For a 100-byte file, open end still returns remainder (< chunk)
    const res = await mediaReq({
      assetId: assetA,
      token: tokenA,
      range: "bytes=90-",
    });
    assert.equal(res.status, 206);
    const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(buf.byteLength, 10);
    assert.ok(buf.byteLength <= MEDIA_RANGE_MAX_CHUNK);
  });

  await test("ROUTE-05 Drive upstream 503 → 502 (not silent 200)", async () => {
    forceDriveError = true;
    const res = await mediaReq({
      assetId: assetA,
      token: tokenA,
      range: "bytes=0-5",
    });
    forceDriveError = false;
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.ok(body.error);
  });

  // ── Isolation ───────────────────────────────────────────────────────
  await test("ISO-01 device B cannot read tenant A Drive asset", async () => {
    const res = await mediaReq({
      assetId: assetA,
      token: tokenB,
      range: "bytes=0-5",
    });
    assert.equal(res.status, 404);
  });

  await test("ISO-02 device A without token → 401", async () => {
    const req = new NextRequest(
      `http://localhost:3000/api/device/media/${assetA}`,
      { method: "GET" },
    );
    const res = await deviceMediaGet(req, {
      params: Promise.resolve({ assetId: assetA }),
    });
    assert.equal(res.status, 401);
  });

  await test("ISO-03 admin folder API scoped — tenant B cannot set A's folder via service", async () => {
    // Service requires B to be CONNECTED; B is not → DRIVE_NOT_CONNECTED
    await assert.rejects(
      () =>
        setTenantDriveFolder({
          tenantId: tenantB,
          userId: "user-b",
          folderId: "folder-granted",
        }),
      /DRIVE_NOT_CONNECTED/,
    );
  });

  // ── Disconnect / revocation ─────────────────────────────────────────
  await test("DISC-01 disconnect clears tokens; UI status DISCONNECTED", async () => {
    await disconnectTenantDrive({ tenantId: tenantA, userId: "user-a" });
    const st = await getTenantStorageStatus(tenantA);
    assert.equal(st.status, "DISCONNECTED");
    assert.equal(st.provider, "platform");
    assert.equal(st.googleFolderId, null);
    assert.equal(st.googleAccountEmail, null);
    const [cfg] = await db
      .select()
      .from(tenantStorageConfigs)
      .limit(1);
    assert.equal(cfg?.googleRefreshTokenEnc ?? null, null);
  });

  await test("DISC-02 after disconnect, Drive asset read fails (no silent success)", async () => {
    // Asset row still google_drive; tenant Drive disconnected; no legacy SA
    await assert.rejects(
      () =>
        resolveMediaStorageForAsset({
          storageProvider: "google_drive",
          tenantId: tenantA,
          storageKey: "drive-file-r21",
        }),
      /disconnected|credentials|google_drive/i,
    );
    const res = await mediaReq({
      assetId: assetA,
      token: tokenA,
      range: "bytes=0-5",
    });
    // Route catches resolver throw → 502
    assert.equal(res.status, 502);
  });

  await test("DISC-03 asset row NOT migrated off google_drive", async () => {
    const { eq } = await import("drizzle-orm");
    const [row] = await db
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, assetA));
    assert.equal(row?.storageProvider, "google_drive");
  });

  await test("REVOKE-01 cold tenant: invalid refresh → REVOKED", async () => {
    // Fresh tenant — no in-memory access-token cache entry
    const tenantR = `t-r21-rev-${suffix}`;
    await db.insert(tenants).values({
      id: tenantR,
      name: "Revoke",
      slug: `r21-rev-${suffix}`,
    });
    await db.insert(tenantStorageConfigs).values({
      id: crypto.randomUUID(),
      tenantId: tenantR,
      provider: "google_drive",
      status: "CONNECTED",
      googleRefreshTokenEnc: encryptDriveSecret("revoked-token"),
      googleFolderId: "folder-granted",
    });
    forceRevokedRefresh = true;
    await assert.rejects(() => getTenantDriveAccessToken(tenantR));
    forceRevokedRefresh = false;
    const st = await getTenantStorageStatus(tenantR);
    assert.equal(st.status, "REVOKED");
    assert.ok(st.lastError?.toLowerCase().includes("revok"));
  });

  await test("REVOKE-02 warm cache delays revocation detection (known risk)", async () => {
    // After OAuth connect, access token is cached. Overwriting refresh in DB
    // does NOT invalidate the cache — getAccessToken still succeeds until expiry.
    await completeDriveOAuthConnect({
      tenantId: tenantA,
      userId: "user-a",
      code: "code-warm",
      redirectUri: "http://localhost:3000/api/admin/storage/drive/callback",
      verifier: "ver-warm",
    });
    const { eq } = await import("drizzle-orm");
    await db
      .update(tenantStorageConfigs)
      .set({
        googleRefreshTokenEnc: encryptDriveSecret("revoked-token"),
        status: "CONNECTED",
        provider: "google_drive",
        googleFolderId: "folder-granted",
      })
      .where(eq(tenantStorageConfigs.tenantId, tenantA));
    forceRevokedRefresh = true;
    // Warm cache → still returns cached access token (does NOT throw)
    const tok = await getTenantDriveAccessToken(tenantA);
    forceRevokedRefresh = false;
    assert.equal(typeof tok, "string");
    assert.ok(tok.length > 0);
    // Status remains CONNECTED until cache miss triggers refresh failure
    const st = await getTenantStorageStatus(tenantA);
    assert.equal(st.status, "CONNECTED");
  });

  global.fetch = originalFetch;

  const failed = results.filter((r) => !r.pass);
  console.log("\n--- Fase 2.1 Review Summary ---");
  console.log(
    `passed=${results.length - failed.length} failed=${failed.length} total=${results.length}`,
  );
  console.log(`drive_mock_calls≈${driveCalls}`);
  if (failed.length) {
    for (const f of failed) console.log(`  FAIL ${f.id}: ${f.detail}`);
    process.exit(1);
  }
  console.log("PASS review-drive-mt-phase2-1");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
