import { NextResponse, type NextRequest } from "next/server";
import {
  isWorkspaceAuthEnabled,
  SESSION_COOKIE_NAME,
  verifyApiKeyHeader,
  verifySessionToken,
} from "./lib/auth";

const PUBLIC_PAGE_PATHS = new Set(["/login"]);

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PAGE_PATHS.has(pathname)) return true;
  if (pathname.startsWith("/l/")) return true;
  if (pathname === "/api/health") return true;
  if (pathname === "/api/auth/session") return true;
  if (pathname === "/api/auth/instagram/callback") return true;
  if (pathname === "/api/cloud/waitlist") return true;
  if (pathname.startsWith("/api/webhooks/")) return true;
  if (pathname === "/api/attribution/match") return true;
  if (pathname === "/api/meta/data-deletion") return true;
  if (pathname.startsWith("/api/cron/")) return true;
  return false;
}

export async function proxy(request: NextRequest) {
  if (!isWorkspaceAuthEnabled()) {
    return NextResponse.next();
  }

  const { pathname } = request.nextUrl;
  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const sessionCookie = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const hasValidSession = await verifySessionToken(sessionCookie);
  if (hasValidSession) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    const hasValidApiKey = verifyApiKeyHeader(
      request.headers.get("authorization")
    );
    if (hasValidApiKey) {
      return NextResponse.next();
    }
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
