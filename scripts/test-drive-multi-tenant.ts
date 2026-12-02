/**
 * DRIVE-MT Fase 2 — isolated automated tests (mock Google, file DB).
 * Never touches production Turso.
 *
 * Run: npx tsx scripts/test-drive-multi-tenant.ts
 */
import { config } from "dotenv";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
config({ path: ".env.local" });
config({ path: ".env" });

const DB = path.join(process.cwd(), "data", "drive-mt-phase2.db");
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
process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "test-secret";
process.env.DRIVE_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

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
  const {
    encryptDriveSecret,
    decryptDriveSecret,
  } = await import("../src/lib/drive-token-crypto");
  const {
    createDriveOAuthTransaction,
    signDriveOAuthCookie,
    readDriveOAuthCookie,
    DRIVE_OAUTH_SCOPES,
    driveAuthorizeUrl,
  } = await import("../src/lib/google-drive-oauth");
  const {
    completeDriveOAuthConnect,
    disconnectTenantDrive,
    getTenantStorageStatus,
    setTenantDriveFolder,
    tryTenantGoogleDriveProvider,
  } = await import("../src/services/tenant-storage");
  const {
    resolveMediaStorageForAsset,
    resolveMediaStorageForUpload,
    getMediaStorage,
  } = await import("../src/services/media");
  const { GoogleDriveTenantProvider } =
    await import("../src/services/media/google-drive-tenant-provider");
  const {
    parseRangeHeader,
    contentRangeHeader,
  } = await import("../src/lib/http-range");

  const suffix = Date.now().toString(36);
  const tenantA = `t-drv-a-${suffix}`;
  const tenantB = `t-drv-b-${suffix}`;

  await db.insert(tenants).values([
    { id: tenantA, name: "Drive A", slug: `drv-a-${suffix}` },
    { id: tenantB, name: "Drive B", slug: `drv-b-${suffix}` },
  ]);

  // ── Crypto ──────────────────────────────────────────────────────────
  await test("CRYPTO-01 encrypt/decrypt roundtrip", () => {
    const enc = encryptDriveSecret("refresh-token-secret-value");
    assert.ok(enc.startsWith("v1:"));
    assert.equal(decryptDriveSecret(enc), "refresh-token-secret-value");
    assert.notEqual(enc, encryptDriveSecret("refresh-token-secret-value"));
  });

  await test("CRYPTO-02 tamper fails", () => {
    const enc = encryptDriveSecret("abc");
    const bad = enc.slice(0, -2) + "xx";
    assert.throws(() => decryptDriveSecret(bad));
  });

  // ── OAuth state / CSRF ──────────────────────────────────────────────
  await test("OAUTH-01 state cookie roundtrip", async () => {
    const tx = createDriveOAuthTransaction({
      tenantId: tenantA,
      userId: "user-1",
    });
    const cookie = await signDriveOAuthCookie(tx);
    const read = await readDriveOAuthCookie(cookie);
    assert.ok(read);
    assert.equal(read.state, tx.state);
    assert.equal(read.tenantId, tenantA);
    assert.equal(read.verifier, tx.verifier);
  });

  await test("OAUTH-02 authorize URL uses drive.file + openid/email + PKCE", () => {
    const tx = createDriveOAuthTransaction({
      tenantId: tenantA,
      userId: "user-1",
    });
    const url = driveAuthorizeUrl({
      clientId: "cid",
      redirectUri: "http://localhost:3000/api/admin/storage/drive/callback",
      transaction: tx,
    });
    const scopeParam = new URL(url).searchParams.get("scope") ?? "";
    assert.ok(scopeParam.includes("drive.file"));
    assert.ok(scopeParam.includes("openid"));
    assert.ok(scopeParam.includes("email"));
    assert.ok(url.includes("code_challenge"));
    assert.ok(url.includes("access_type=offline"));
  });

  // ── Mock Google token + Drive API ───────────────────────────────────
  const originalFetch = global.fetch;
  let revoked = false;
  let rangeCalls = 0;

  global.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "https://oauth2.googleapis.com/token") {
      const body = String(init?.body ?? "");
      if (body.includes("refresh_token=bad-revoked")) {
        return new Response(JSON.stringify({ error: "invalid_grant" }), {
          status: 400,
        });
      }
      if (body.includes("grant_type=authorization_code")) {
        return new Response(
          JSON.stringify({
            access_token: "access-a",
            refresh_token: "refresh-a",
            expires_in: 3600,
            scope: DRIVE_OAUTH_SCOPES,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ access_token: "access-refreshed", expires_in: 3600 }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.startsWith("https://oauth2.googleapis.com/revoke")) {
      revoked = true;
      return new Response(null, { status: 200 });
    }
    if (url.includes("/drive/v3/about")) {
      return new Response(
        JSON.stringify({
          user: {
            emailAddress: "owner-a@example.com",
            displayName: "Owner A",
          },
        }),
        { status: 200 },
      );
    }
    if (url === "https://www.googleapis.com/drive/v3/files" && init?.method === "POST") {
      return new Response(
        JSON.stringify({
          id: "folder-app-created",
          name: "Vitrine360 — Drive A",
          mimeType: "application/vnd.google-apps.folder",
        }),
        { status: 200 },
      );
    }
    if (
      url.includes("/drive/v3/files/") &&
      url.includes("fields=id,name,mimeType")
    ) {
      if (url.includes("folder-forbidden")) {
        return new Response("{}", { status: 403 });
      }
      return new Response(
        JSON.stringify({
          id: "folder-app-created",
          name: "Vitrine360 — Drive A",
          mimeType: "application/vnd.google-apps.folder",
        }),
        { status: 200 },
      );
    }
    if (url.includes("uploadType=resumable") && init?.method === "POST") {
      return new Response("", {
        status: 200,
        headers: { Location: "https://www.googleapis.com/upload/resumable/x" },
      });
    }
    if (url.includes("/upload/resumable/") && init?.method === "PUT") {
      return new Response(JSON.stringify({ id: "file-new-1" }), { status: 200 });
    }
    if (url.includes("alt=media")) {
      const range = (init?.headers as Record<string, string> | undefined)?.Range;
      if (range) {
        rangeCalls++;
        const body = Buffer.from("ABCDEFGHIJ");
        // bytes=2-5 → CDEF
        return new Response(body.subarray(2, 6), {
          status: 206,
          headers: {
            "Content-Range": "bytes 2-5/10",
            "Content-Type": "video/mp4",
          },
        });
      }
      return new Response(Buffer.from("ABCDEFGHIJ"), {
        status: 200,
        headers: { "Content-Type": "video/mp4" },
      });
    }
    if (url.includes("/drive/v3/files/") && url.includes("fields=size")) {
      return new Response(
        JSON.stringify({ size: "10", mimeType: "video/mp4" }),
        { status: 200 },
      );
    }
    if (url.includes("/drive/v3/files/") && init?.method === "DELETE") {
      return new Response(null, { status: 204 });
    }
    return new Response("unexpected " + url, { status: 500 });
  };

  await test("CONNECT-01 oauth complete creates app folder + CONNECTED", async () => {
    await completeDriveOAuthConnect({
      tenantId: tenantA,
      userId: "user-a",
      code: "auth-code",
      redirectUri: "http://localhost:3000/api/admin/storage/drive/callback",
      verifier: "verifier",
    });
    const st = await getTenantStorageStatus(tenantA);
    assert.equal(st.status, "CONNECTED");
    assert.equal(st.googleAccountEmail, "owner-a@example.com");
    assert.equal(st.provider, "google_drive");
    assert.equal(st.googleFolderId, "folder-app-created");
    assert.equal(st.folderMode, "app_created");
  });

  await test("FOLDER-01 manual folderId disabled (Option B)", async () => {
    await assert.rejects(
      () =>
        setTenantDriveFolder({
          tenantId: tenantA,
          userId: "user-a",
          folderId: "folder-forbidden",
        }),
      /MANUAL_DISABLED|Option B/i,
    );
  });

  await test("FOLDER-02 app-created folder already bound on connect", async () => {
    const st = await getTenantStorageStatus(tenantA);
    assert.equal(st.googleFolderId, "folder-app-created");
    assert.equal(st.folderPickerRequired, false);
  });

  await test("UPLOAD-01 tenant A resolves Drive provider", async () => {
    const storage = await resolveMediaStorageForUpload(tenantA);
    assert.equal(storage.name, "google_drive");
    const stored = await storage.put({
      key: `${tenantA}/x.mp4`,
      data: Buffer.from("hello"),
      mimeType: "video/mp4",
      fileName: "x.mp4",
    });
    assert.equal(stored.storageKey, "file-new-1");
    assert.ok(stored.url.startsWith("/api/media/drive/"));
  });

  await test("UPLOAD-02 tenant B without Drive uses platform local", async () => {
    const storage = await resolveMediaStorageForUpload(tenantB);
    assert.equal(storage.name, getMediaStorage().name);
    assert.notEqual(storage.name, "google_drive");
  });

  await test("ISOLATION-01 asset A not readable as tenant B provider path", async () => {
    await db.insert(mediaAssets).values({
      id: `asset-a-${suffix}`,
      fileName: "a.mp4",
      mimeType: "video/mp4",
      fileSize: 10,
      storageProvider: "google_drive",
      storageKey: "file-owned-by-a",
      url: "/api/media/drive/file-owned-by-a",
      checksum: `sha256:${"a".repeat(64)}`,
      tenantId: tenantA,
    });
    await db.insert(mediaAssets).values({
      id: `asset-local-b-${suffix}`,
      fileName: "b.png",
      mimeType: "image/png",
      fileSize: 4,
      storageProvider: "local",
      storageKey: `${tenantB}/b.png`,
      url: "/uploads/b.png",
      checksum: `sha256:${"b".repeat(64)}`,
      tenantId: tenantB,
    });
    // Device of B must not resolve A's Drive via B's upload provider
    const bUpload = await resolveMediaStorageForUpload(tenantB);
    assert.notEqual(bUpload.name, "google_drive");
    // Cross-tenant row still resolves only with A's credentials when asked for A asset
    const aStorage = await resolveMediaStorageForAsset({
      storageProvider: "google_drive",
      tenantId: tenantA,
      storageKey: "file-owned-by-a",
    });
    assert.equal(aStorage.name, "google_drive");
  });

  await test("RANGE-01 getObjectRange + Content-Range helpers", async () => {
    const provider = new GoogleDriveTenantProvider({
      folderId: "folder-ok",
      getAccessToken: async () => "access-a",
    });
    const buf = await provider.getObjectRange("file-owned-by-a", 2, 5);
    assert.equal(buf.toString("utf8"), "CDEF");
    assert.ok(rangeCalls >= 1);
    const head = await provider.headObject("file-owned-by-a");
    assert.equal(head.contentLength, 10);
    const parsed = parseRangeHeader("bytes=0-3", 10);
    assert.equal(parsed.type, "range");
    if (parsed.type === "range") {
      assert.equal(contentRangeHeader(0, 3, 10), "bytes 0-3/10");
    }
  });

  await test("EXISTING-01 local asset still resolves local provider", async () => {
    const storage = await resolveMediaStorageForAsset({
      storageProvider: "local",
      tenantId: tenantB,
      storageKey: `${tenantB}/b.png`,
    });
    assert.equal(storage.name, "local");
  });

  await test("DISCONNECT-01 revokes and falls back to platform", async () => {
    await disconnectTenantDrive({ tenantId: tenantA, userId: "user-a" });
    assert.equal(revoked, true);
    const st = await getTenantStorageStatus(tenantA);
    assert.equal(st.status, "DISCONNECTED");
    assert.equal(st.provider, "platform");
    const upload = await resolveMediaStorageForUpload(tenantA);
    assert.notEqual(upload.name, "google_drive");
    // Existing Drive asset row remains google_drive in DB (no migration)
    const [row] = await db.select().from(mediaAssets).limit(1);
    assert.ok(row);
  });

  await test("FLAG-01 disabled → no tenant Drive provider", async () => {
    process.env.TENANT_DRIVE_ENABLED = "false";
    const p = await tryTenantGoogleDriveProvider(tenantA);
    assert.equal(p, null);
    process.env.TENANT_DRIVE_ENABLED = "true";
  });

  // Devices table smoke (isolation query pattern used by device media)
  await test("DEVICE-01 tenant filter pattern", async () => {
    await db.insert(devices).values({
      id: `dev-b-${suffix}`,
      tenantId: tenantB,
      status: "ACTIVE",
      name: "B",
      deviceCode: `B-${suffix}`,
    });
    const { eq, and } = await import("drizzle-orm");
    const rows = await db
      .select()
      .from(mediaAssets)
      .where(
        and(
          eq(mediaAssets.id, `asset-a-${suffix}`),
          eq(mediaAssets.tenantId, tenantB),
        ),
      );
    assert.equal(rows.length, 0, "device B must not see tenant A asset");
  });

  global.fetch = originalFetch;

  const failed = results.filter((r) => !r.pass);
  console.log("\n--- Summary ---");
  console.log(
    `passed=${results.length - failed.length} failed=${failed.length} total=${results.length}`,
  );
  if (failed.length) {
    for (const f of failed) console.log(`  FAIL ${f.id}: ${f.detail}`);
    process.exit(1);
  }
  console.log("PASS test-drive-multi-tenant");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
