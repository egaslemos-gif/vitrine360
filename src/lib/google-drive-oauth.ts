/**
 * Google Drive connect OAuth (tenant storage) — separate from sign-in OAuth.
 * Scopes: drive.file (files/folders Option B) + openid email (account binding).
 * LIVE staging evidence (2026-10-16): about.get returned 403 with drive.file alone
 * → identity uses about.get first, then OIDC userinfo with openid/email.
 * PKCE + signed state cookie. Tokens never leave the server.
 */
import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { getAuthSecretString } from "@/lib/auth";
import {
  GOOGLE_AUTHORIZE,
  GOOGLE_TOKEN,
  appOriginFrom,
  codeChallenge,
  googleConfig,
} from "@/lib/google-oauth";

/** Minimal Drive scope — app-created files/folders only (Option B). */
export const DRIVE_FILE_SCOPE =
  "https://www.googleapis.com/auth/drive.file";

/**
 * Connect scopes: Drive file access + OIDC email for tenant binding.
 * openid/email are non-Drive, non-restricted; justified by LIVE about.get 403.
 */
export const DRIVE_CONNECT_SCOPES = [
  DRIVE_FILE_SCOPE,
  "openid",
  "email",
].join(" ");

/** @deprecated use DRIVE_FILE_SCOPE / DRIVE_CONNECT_SCOPES */
export const DRIVE_OAUTH_SCOPES = DRIVE_CONNECT_SCOPES;

export const DRIVE_OAUTH_COOKIE = "v360_drive_oauth";

export type DriveOAuthTransaction = {
  state: string;
  verifier: string;
  tenantId: string;
  userId: string;
};

export type DriveScopeClassification =
  | { kind: "confirmed"; hasDriveFile: true }
  | { kind: "insufficient"; scopes: string[] }
  | { kind: "unverifiable"; reason: string };

export function isTenantDriveEnabled(): boolean {
  const v = (process.env.TENANT_DRIVE_ENABLED ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes" || v === "on";
}

export function driveRedirectUri(origin: string) {
  return `${appOriginFrom(origin)}/api/admin/storage/drive/callback`;
}

export function createDriveOAuthTransaction(params: {
  tenantId: string;
  userId: string;
}): DriveOAuthTransaction {
  return {
    state: randomBytes(24).toString("base64url"),
    verifier: randomBytes(32).toString("base64url"),
    tenantId: params.tenantId,
    userId: params.userId,
  };
}

export function driveAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  transaction: DriveOAuthTransaction;
}) {
  const url = new URL(GOOGLE_AUTHORIZE);
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", DRIVE_CONNECT_SCOPES);
  url.searchParams.set("state", params.transaction.state);
  url.searchParams.set(
    "code_challenge",
    codeChallenge(params.transaction.verifier),
  );
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "false");
  return url.toString();
}

export async function signDriveOAuthCookie(tx: DriveOAuthTransaction) {
  return new SignJWT({
    state: tx.state,
    verifier: tx.verifier,
    tenantId: tx.tenantId,
    userId: tx.userId,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(new TextEncoder().encode(getAuthSecretString()));
}

export async function readDriveOAuthCookie(
  token: string,
): Promise<DriveOAuthTransaction | null> {
  try {
    const { payload } = await jwtVerify(
      token,
      new TextEncoder().encode(getAuthSecretString()),
    );
    if (
      typeof payload.state !== "string" ||
      typeof payload.verifier !== "string" ||
      typeof payload.tenantId !== "string" ||
      typeof payload.userId !== "string"
    ) {
      return null;
    }
    return {
      state: payload.state,
      verifier: payload.verifier,
      tenantId: payload.tenantId,
      userId: payload.userId,
    };
  } catch {
    return null;
  }
}

export async function exchangeDriveCode(params: {
  code: string;
  redirectUri: string;
  verifier: string;
}): Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
  scope?: string;
}> {
  const { clientId, clientSecret } = googleConfig();
  if (!clientId || !clientSecret) {
    throw new Error("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET not configured");
  }
  const res = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code: params.code,
      code_verifier: params.verifier,
      grant_type: "authorization_code",
      redirect_uri: params.redirectUri,
    }),
  });
  if (!res.ok) {
    throw new Error(`Drive token exchange failed: ${await res.text()}`);
  }
  const data = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope?: string;
  };
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresIn: data.expires_in,
    scope: data.scope,
  };
}

export async function refreshDriveAccessToken(
  refreshToken: string,
): Promise<{ accessToken: string; expiresIn: number; status: number }> {
  const { clientId, clientSecret } = googleConfig();
  if (!clientId || !clientSecret) {
    throw new Error("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET not configured");
  }
  const res = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    const err = new Error(`Drive token refresh failed: ${body}`) as Error & {
      status?: number;
      temporary?: boolean;
    };
    err.status = res.status;
    err.temporary = res.status >= 500 || res.status === 429;
    throw err;
  }
  const data = (await res.json()) as {
    access_token: string;
    expires_in: number;
  };
  return {
    accessToken: data.access_token,
    expiresIn: data.expires_in,
    status: res.status,
  };
}

export async function revokeGoogleToken(token: string): Promise<void> {
  await fetch(
    `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    },
  ).catch(() => undefined);
}

/**
 * Classify granted OAuth scope string.
 * Omitted / empty → unverifiable (must fail closed at assert).
 */
export function classifyDriveScope(
  scope: string | undefined | null,
): DriveScopeClassification {
  if (scope == null || !String(scope).trim()) {
    return { kind: "unverifiable", reason: "scope_omitted" };
  }
  const parts = String(scope)
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const hasDriveFile = parts.some(
    (s) =>
      s === DRIVE_FILE_SCOPE ||
      s === "https://www.googleapis.com/auth/drive",
  );
  if (hasDriveFile) return { kind: "confirmed", hasDriveFile: true };
  return { kind: "insufficient", scopes: parts };
}

/**
 * Fail-closed: omitted, unverifiable, or insufficient scopes throw.
 */
export function assertDriveFileScope(scope: string | undefined | null): void {
  const c = classifyDriveScope(scope);
  if (c.kind === "confirmed") return;
  if (c.kind === "unverifiable") {
    throw new Error(
      `DRIVE_SCOPE_UNVERIFIABLE:${c.reason} — token response must include scope`,
    );
  }
  throw new Error(
    `DRIVE_SCOPE_INSUFFICIENT:${c.scopes.join(",") || "none"} — drive.file required`,
  );
}

export type DriveAccountIdentity = {
  email: string;
  displayName: string | null;
  permissionId: string | null;
};

/**
 * Bind Google account email to the tenant.
 * 1) Drive about.get (may 403 under drive.file alone — observed in staging)
 * 2) OAuth2 userinfo (requires openid/email on the token)
 * Fails closed if email cannot be established.
 */
export async function fetchDriveAccountIdentity(
  accessToken: string,
): Promise<DriveAccountIdentity> {
  const about = await tryIdentityFromDriveAbout(accessToken);
  if (about) return about;

  const userinfo = await tryIdentityFromUserinfo(accessToken);
  if (userinfo) return userinfo;

  throw new Error(
    "DRIVE_IDENTITY_FAILED — cannot bind Google account (about.get and userinfo both unavailable)",
  );
}

async function tryIdentityFromDriveAbout(
  accessToken: string,
): Promise<DriveAccountIdentity | null> {
  const res = await fetch(
    "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName,permissionId)",
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    },
  );
  if (!res.ok) return null;
  const data = (await res.json()) as {
    user?: {
      emailAddress?: string;
      displayName?: string;
      permissionId?: string;
    };
  };
  const email = data.user?.emailAddress?.trim();
  if (!email || !email.includes("@")) return null;
  return {
    email,
    displayName: data.user?.displayName ?? null,
    permissionId: data.user?.permissionId ?? null,
  };
}

async function tryIdentityFromUserinfo(
  accessToken: string,
): Promise<DriveAccountIdentity | null> {
  const res = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    email?: string;
    name?: string;
    id?: string;
  };
  const email = data.email?.trim();
  if (!email || !email.includes("@")) return null;
  return {
    email,
    displayName: data.name ?? null,
    permissionId: data.id ?? null,
  };
}

/** @deprecated Prefer fetchDriveAccountIdentity. */
export async function fetchGoogleAccountEmail(
  accessToken: string,
): Promise<string | null> {
  try {
    const id = await fetchDriveAccountIdentity(accessToken);
    return id.email;
  } catch {
    return null;
  }
}

export function pkceChallengeSha256(verifier: string) {
  return createHash("sha256").update(verifier).digest("base64url");
}
