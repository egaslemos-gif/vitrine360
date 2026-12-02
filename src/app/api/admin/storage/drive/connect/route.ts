import { NextRequest, NextResponse } from "next/server";
import { handleApiError, jsonError } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import {
  createDriveOAuthTransaction,
  driveAuthorizeUrl,
  driveRedirectUri,
  DRIVE_OAUTH_COOKIE,
  isTenantDriveEnabled,
  signDriveOAuthCookie,
} from "@/lib/google-drive-oauth";
import { googleConfig } from "@/lib/google-oauth";

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession("manage_contents");
    if (!isTenantDriveEnabled()) {
      return jsonError("TENANT_DRIVE_DISABLED", 403);
    }
    const { clientId, clientSecret } = googleConfig();
    if (!clientId || !clientSecret) {
      return jsonError("Google OAuth not configured", 503);
    }

    let redirectUri: string;
    try {
      redirectUri = driveRedirectUri(req.nextUrl.origin);
    } catch {
      return jsonError("OAuth app origin is not configured or not allowlisted", 400);
    }
    const transaction = createDriveOAuthTransaction({
      tenantId: session.tenantId,
      userId: session.id,
    });
    const cookie = await signDriveOAuthCookie(transaction);
    const url = driveAuthorizeUrl({
      clientId,
      redirectUri,
      transaction,
    });

    const res = NextResponse.redirect(url);
    res.cookies.set(DRIVE_OAUTH_COOKIE, cookie, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 15 * 60,
    });
    return res;
  } catch (e) {
    return handleApiError(e);
  }
}
