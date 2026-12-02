import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { sessionFromUser, setSessionCookie } from "@/lib/auth";
import {
  GOOGLE_TOKEN,
  LINK_COOKIE,
  OAUTH_COOKIE,
  googleConfig,
  googleRedirectUri,
  isAuthorizedOAuthOrigin,
  readOAuthCookie,
  safeAppRelativeRedirect,
  signLinkCookie,
  verifyGoogleIdToken,
} from "@/lib/google-oauth";
import { loginWithGoogleClaims } from "@/services/google-identity";
import { AUTHORIZED_PUBLIC_OAUTH_ORIGINS } from "@/lib/oauth-app-origin";

const PUBLIC_OAUTH_HOSTS = new Set(
  AUTHORIZED_PUBLIC_OAUTH_ORIGINS.map((origin) => new URL(origin).hostname),
);

function fail(req: NextRequest, code: string) {
  const response = NextResponse.redirect(
    safeAppRelativeRedirect(req.url, `/admin/login?error=${code}`),
  );
  response.cookies.set(OAUTH_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}

export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  // Reject before any token exchange. Do not redirect to an unallowlisted host
  // (would turn Host-header abuse into an open redirect).
  if (!isAuthorizedOAuthOrigin(url.origin)) {
    const response = new NextResponse("OAuth callback host not allowed", {
      status: 400,
    });
    response.cookies.set(OAUTH_COOKIE, "", { path: "/", maxAge: 0 });
    return response;
  }
  if (url.searchParams.get("error")) {
    return fail(req, "oauth_cancelled");
  }
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookie = req.cookies.get(OAUTH_COOKIE)?.value;
  if (!code || !state || !cookie) {
    const hostname = url.hostname.toLowerCase();
    const entry: {
      event: "oauth_callback_rejected";
      has_code: boolean;
      has_state: boolean;
      has_oauth_cookie: boolean;
      host?: string;
    } = {
      event: "oauth_callback_rejected",
      has_code: Boolean(code),
      has_state: Boolean(state),
      has_oauth_cookie: Boolean(cookie),
    };
    if (PUBLIC_OAUTH_HOSTS.has(hostname)) entry.host = hostname;
    console.info(JSON.stringify(entry));
    return fail(req, "oauth_callback");
  }
  const transaction = await readOAuthCookie(cookie);
  if (!transaction || transaction.state !== state) return fail(req, "oauth_state");

  const { clientId, clientSecret } = googleConfig();
  if (!clientId || !clientSecret) return fail(req, "config");

  try {
    // Must match the redirect_uri used at /api/auth/google start (same allowlist).
    const body = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: googleRedirectUri(url.origin),
      grant_type: "authorization_code",
      code_verifier: transaction.verifier,
    });
    const tokenRes = await fetch(GOOGLE_TOKEN, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!tokenRes.ok) return fail(req, "invalid_token");
    const tokenJson = (await tokenRes.json()) as { id_token?: string };
    if (!tokenJson.id_token) return fail(req, "invalid_token");
    const claims = await verifyGoogleIdToken(tokenJson.id_token, {
      clientId,
      nonce: transaction.nonce,
    });
    const result = await loginWithGoogleClaims(claims);
    if (result.kind === "link_required") {
      const link = await signLinkCookie(claims);
      const response = NextResponse.redirect(
        safeAppRelativeRedirect(req.url, "/admin/login?link=google"),
      );
      response.cookies.set(OAUTH_COOKIE, "", { path: "/", maxAge: 0 });
      response.cookies.set(LINK_COOKIE, link, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 15,
      });
      return response;
    }
    const [user] = await db.select().from(users).where(eq(users.id, result.userId)).limit(1);
    if (!user) return fail(req, "membership");
    const session = await sessionFromUser(user);
    if (!session) return fail(req, "membership");
    await setSessionCookie(session);
    const response = NextResponse.redirect(
      safeAppRelativeRedirect(req.url, "/admin"),
    );
    response.cookies.set(OAUTH_COOKIE, "", { path: "/", maxAge: 0 });
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "email_unverified") return fail(req, "email_unverified");
    return fail(req, "invalid_token");
  }
}
