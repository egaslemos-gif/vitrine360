import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { NextRequest } from "next/server";

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "v360-oauth-cb-"));
const prevEnv = {
  DATABASE_URL: process.env.DATABASE_URL,
  TURSO_DATABASE_URL: process.env.TURSO_DATABASE_URL,
  TURSO_AUTH_TOKEN: process.env.TURSO_AUTH_TOKEN,
  DATABASE_AUTH_TOKEN: process.env.DATABASE_AUTH_TOKEN,
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  AUTH_SECRET: process.env.AUTH_SECRET,
};

process.env.DATABASE_URL = `file:${path.join(tempDir, "isolated.db").replace(/\\/g, "/")}`;
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
delete process.env.DATABASE_AUTH_TOKEN;
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;
if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32) {
  process.env.AUTH_SECRET = "test-auth-secret-for-oauth-callback-diag-32";
}

let MockNextRequest: typeof import("next/server").NextRequest;
let GET: (req: NextRequest) => Promise<Response>;
let createOAuthTransaction: typeof import("@/lib/google-oauth").createOAuthTransaction;
let signOAuthCookie: typeof import("@/lib/google-oauth").signOAuthCookie;

test.before(async () => {
  ({ NextRequest: MockNextRequest } = await import("next/server"));
  ({ GET } = await import("./route"));
  ({ createOAuthTransaction, signOAuthCookie } = await import("@/lib/google-oauth"));
});

const CODE = "code-sentinel-do-not-log";
const STATE = "state-sentinel-do-not-log";
const COOKIE = "cookie-sentinel-do-not-log";
const STAGING = "https://vitrine360-staging.vercel.app";

const originalFetch = globalThis.fetch;
let fetchCalls = 0;
globalThis.fetch = (async () => {
  fetchCalls += 1;
  throw new Error("external fetch is not used by these tests");
}) as typeof fetch;

function restoreEnv() {
  for (const [key, value] of Object.entries(prevEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

test.after(() => {
  globalThis.fetch = originalFetch;
  restoreEnv();
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {
    // The isolated client can keep the temp file open until the process exits.
  }
});

function callbackRequest(
  origin: string,
  opts: {
    code?: string | null;
    state?: string | null;
    cookie?: string | null;
    error?: string;
  },
) {
  const url = new URL("/api/auth/google/callback", origin);
  if (opts.error) url.searchParams.set("error", opts.error);
  if (opts.code != null) url.searchParams.set("code", opts.code);
  if (opts.state != null) url.searchParams.set("state", opts.state);
  const headers = new Headers();
  if (opts.cookie != null) headers.set("cookie", `v360_oauth=${opts.cookie}`);
  return new MockNextRequest(url, { headers });
}

function captureInfo() {
  const lines: string[] = [];
  const original = console.info;
  console.info = (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  };
  return {
    lines,
    restore() {
      console.info = original;
    },
    events() {
      return lines.flatMap((line) => {
        try {
          const parsed = JSON.parse(line) as Record<string, unknown>;
          return parsed.event === "oauth_callback_rejected" ? [parsed] : [];
        } catch {
          return [];
        }
      });
    },
  };
}

function assertNoSecrets(lines: string[], secrets: string[]) {
  const blob = lines.join("\n");
  for (const secret of secrets) {
    assert.equal(blob.includes(secret), false);
  }
}

function assertRedirect(res: Response, origin: string, error: string) {
  assert.equal(res.status, 307);
  assert.equal(res.headers.get("location"), `${origin}/admin/login?error=${error}`);
  const setCookie = res.headers.get("set-cookie") ?? "";
  assert.match(setCookie, /v360_oauth=/);
  assert.match(setCookie, /Max-Age=0/i);
}

async function rejected(opts: {
  code?: string | null;
  state?: string | null;
  cookie?: string | null;
  origin?: string;
}) {
  const origin = opts.origin ?? STAGING;
  const cap = captureInfo();
  try {
    const res = await GET(
      callbackRequest(origin, {
        code: opts.code,
        state: opts.state,
        cookie: opts.cookie,
      }),
    );
    return { res, cap };
  } finally {
    cap.restore();
  }
}

test("missing or empty elements emit one boolean event and keep oauth_callback", async () => {
  const cases = [
    { code: null, state: STATE, cookie: COOKIE, has_code: false, has_state: true, has_oauth_cookie: true },
    { code: "", state: STATE, cookie: COOKIE, has_code: false, has_state: true, has_oauth_cookie: true },
    { code: CODE, state: null, cookie: COOKIE, has_code: true, has_state: false, has_oauth_cookie: true },
    { code: CODE, state: "", cookie: COOKIE, has_code: true, has_state: false, has_oauth_cookie: true },
    { code: CODE, state: STATE, cookie: null, has_code: true, has_state: true, has_oauth_cookie: false },
    { code: CODE, state: STATE, cookie: "", has_code: true, has_state: true, has_oauth_cookie: false },
    { code: null, state: null, cookie: COOKIE, has_code: false, has_state: false, has_oauth_cookie: true },
    { code: CODE, state: null, cookie: null, has_code: true, has_state: false, has_oauth_cookie: false },
    { code: null, state: STATE, cookie: null, has_code: false, has_state: true, has_oauth_cookie: false },
    { code: null, state: null, cookie: null, has_code: false, has_state: false, has_oauth_cookie: false },
  ];

  for (const item of cases) {
    const { res, cap } = await rejected(item);
    assertRedirect(res, STAGING, "oauth_callback");
    const events = cap.events();
    assert.equal(events.length, 1);
    assert.deepEqual(events[0], {
      event: "oauth_callback_rejected",
      has_code: item.has_code,
      has_state: item.has_state,
      has_oauth_cookie: item.has_oauth_cookie,
      host: "vitrine360-staging.vercel.app",
    });
    assertNoSecrets(cap.lines, [CODE, STATE, COOKIE]);
  }
});

test("public aliases include host; localhost and other hosts do not emit it", async () => {
  for (const origin of [
    "https://vitrine360-tv.vercel.app",
    "https://vitrine360-psi.vercel.app",
  ]) {
    const { res, cap } = await rejected({ origin, code: null, state: null, cookie: null });
    assertRedirect(res, origin, "oauth_callback");
    assert.equal(cap.events()[0]?.host, new URL(origin).hostname);
    assertNoSecrets(cap.lines, [CODE, STATE, COOKIE]);
  }

  const local = await rejected({
    origin: "http://localhost:3000",
    code: null,
    state: null,
    cookie: null,
  });
  assertRedirect(local.res, "http://localhost:3000", "oauth_callback");
  assert.equal("host" in (local.cap.events()[0] ?? {}), false);

  for (const origin of [
    "https://evil.example.com",
    "https://vitrine360-huh8ouyoq-egaslemos-5751s-projects.vercel.app",
  ]) {
    const cap = captureInfo();
    try {
      const res = await GET(callbackRequest(origin, { code: null, state: null, cookie: null }));
      assert.equal(res.status, 400);
      assert.equal(cap.events().length, 0);
    } finally {
      cap.restore();
    }
  }
});

test("a present invalid cookie stays on oauth_state and is not logged", async () => {
  const cap = captureInfo();
  try {
    const res = await GET(
      callbackRequest(STAGING, { code: CODE, state: STATE, cookie: COOKIE }),
    );
    assertRedirect(res, STAGING, "oauth_state");
    assert.equal(cap.events().length, 0);
    assertNoSecrets(cap.lines, [CODE, STATE, COOKIE]);
  } finally {
    cap.restore();
  }
});

test("a state that does not match the cookie stays on oauth_state", async () => {
  const transaction = createOAuthTransaction();
  const token = await signOAuthCookie(transaction);
  const cap = captureInfo();
  try {
    const res = await GET(
      callbackRequest(STAGING, { code: CODE, state: STATE, cookie: token }),
    );
    assertRedirect(res, STAGING, "oauth_state");
    assert.equal(cap.events().length, 0);
    assertNoSecrets(cap.lines, [CODE, STATE, token, transaction.state, transaction.nonce, transaction.verifier]);
  } finally {
    cap.restore();
  }
});

test("code, state, and cookie present do not emit oauth_callback_rejected", async () => {
  const transaction = createOAuthTransaction();
  const token = await signOAuthCookie(transaction);
  const before = fetchCalls;
  const cap = captureInfo();
  try {
    const res = await GET(
      callbackRequest(STAGING, {
        code: CODE,
        state: transaction.state,
        cookie: token,
      }),
    );
    assertRedirect(res, STAGING, "config");
    assert.equal(cap.events().length, 0);
    assert.equal(fetchCalls, before);
    assertNoSecrets(cap.lines, [CODE, token, transaction.state, transaction.nonce, transaction.verifier]);
  } finally {
    cap.restore();
  }
});

test("Google error stays on oauth_cancelled without this event", async () => {
  const cap = captureInfo();
  try {
    const res = await GET(
      callbackRequest(STAGING, { error: "access_denied", code: null, state: null, cookie: null }),
    );
    assertRedirect(res, STAGING, "oauth_cancelled");
    assert.equal(cap.events().length, 0);
  } finally {
    cap.restore();
  }
});

test("the login page still shows the same oauth_callback message", () => {
  const source = fs.readFileSync(
    path.join(process.cwd(), "src/app/admin/login/page.tsx"),
    "utf8",
  );
  assert.match(source, /oauth_callback:\s*"A resposta do Google não é válida\."/);
});
