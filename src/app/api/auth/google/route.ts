import { NextRequest, NextResponse } from "next/server";
import {
  OAUTH_COOKIE,
  canStartGoogleOAuthOnOrigin,
  createOAuthTransaction,
  googleAuthorizeUrl,
  googleConfig,
  googleRedirectUri,
  safeAppRelativeRedirect,
  signOAuthCookie,
} from "@/lib/google-oauth";

export async function GET(req: NextRequest) {
  const { clientId } = googleConfig();
  if (!clientId || !process.env.GOOGLE_CLIENT_SECRET) {
    return NextResponse.redirect(
      safeAppRelativeRedirect(req.url, "/admin/login?error=config"),
    );
  }

  // Strategy B: never start Google OAuth on a host that is not itself allowlisted.
  // Otherwise redirect_uri falls back to APP_URL (e.g. staging) while v360_oauth
  // is set on the Preview host → callback misses the cookie → oauth_callback.
  const requestOrigin = req.nextUrl.origin;
  if (!canStartGoogleOAuthOnOrigin(requestOrigin)) {
    return NextResponse.redirect(
      safeAppRelativeRedirect(req.url, "/admin/login?error=oauth_host"),
    );
  }

  let redirectUri: string;
  try {
    // Request origin is allowlisted → callback host === cookie host.
    redirectUri = googleRedirectUri(requestOrigin);
  } catch {
    return NextResponse.redirect(
      safeAppRelativeRedirect(req.url, "/admin/login?error=config"),
    );
  }

  // Belt-and-braces: refuse if redirect_uri host somehow diverged from the request.
  try {
    const callbackOrigin = new URL(redirectUri).origin;
    if (callbackOrigin !== requestOrigin) {
      return NextResponse.redirect(
        safeAppRelativeRedirect(req.url, "/admin/login?error=oauth_host"),
      );
    }
  } catch {
    return NextResponse.redirect(
      safeAppRelativeRedirect(req.url, "/admin/login?error=config"),
    );
  }

  const transaction = createOAuthTransaction();
  const token = await signOAuthCookie(transaction);
  const destination = googleAuthorizeUrl({
    clientId,
    redirectUri,
    transaction,
  });
  const response = NextResponse.redirect(destination);
  response.cookies.set(OAUTH_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 10,
  });
  return response;
}
