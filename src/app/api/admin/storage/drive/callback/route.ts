import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import {
  DRIVE_OAUTH_COOKIE,
  driveRedirectUri,
  isTenantDriveEnabled,
  readDriveOAuthCookie,
} from "@/lib/google-drive-oauth";
import {
  isAuthorizedOAuthOrigin,
  safeAppRelativeRedirect,
} from "@/lib/oauth-app-origin";
import { completeDriveOAuthConnect } from "@/services/tenant-storage";

function clearDriveCookie(res: NextResponse) {
  res.cookies.set(DRIVE_OAUTH_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}

function redirectSettings(req: NextRequest, query: string) {
  // Fixed relative path only — query is a short status token, not user-controlled URL.
  const safeQuery = query.replace(/[^a-z0-9_-]/gi, "").slice(0, 64) || "error";
  return clearDriveCookie(
    NextResponse.redirect(
      safeAppRelativeRedirect(req.url, `/admin/settings?drive=${safeQuery}`),
    ),
  );
}

export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  // Reject before token exchange — same allowlist as login OAuth (no widen).
  if (!isAuthorizedOAuthOrigin(origin)) {
    return clearDriveCookie(
      new NextResponse("OAuth callback host not allowed", { status: 400 }),
    );
  }
  if (!isTenantDriveEnabled()) {
    return redirectSettings(req, "disabled");
  }

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const oauthErr = req.nextUrl.searchParams.get("error");
  if (oauthErr) {
    return redirectSettings(req, "error_oauth");
  }
  if (!code || !state) {
    return redirectSettings(req, "missing_code");
  }

  const cookieVal = req.cookies.get(DRIVE_OAUTH_COOKIE)?.value;
  if (!cookieVal) {
    return redirectSettings(req, "missing_state");
  }
  const tx = await readDriveOAuthCookie(cookieVal);
  if (!tx || tx.state !== state) {
    return redirectSettings(req, "state_mismatch");
  }

  // Harden: active session must match OAuth transaction tenant/user
  const session = await getSession();
  if (
    !session ||
    session.id !== tx.userId ||
    session.tenantId !== tx.tenantId
  ) {
    return redirectSettings(req, "session_mismatch");
  }

  try {
    await completeDriveOAuthConnect({
      tenantId: tx.tenantId,
      userId: tx.userId,
      code,
      redirectUri: driveRedirectUri(origin),
      verifier: tx.verifier,
    });
  } catch {
    // Do not log OAuth codes, tokens, verifiers, or raw provider messages.
    console.error("[drive-oauth] connect failed");
    return redirectSettings(req, "connect_failed");
  }

  return redirectSettings(req, "connected");
}
