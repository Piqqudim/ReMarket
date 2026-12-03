import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

function isAdminPage(pathname: string): boolean {
  if (pathname === "/admin") return true;
  if (!pathname.startsWith("/admin/")) return false;

  // The sign-in page itself is public. Other admin routes remain protected,
  // including similarly named paths such as /admin/login-help.
  return pathname !== "/admin/login";
}

function isAdminApi(pathname: string): boolean {
  return pathname === "/api/admin" || pathname.startsWith("/api/admin/");
}

function getLoginUrl(request: NextRequest): URL {
  const loginUrl = new URL("/admin/login", request.url);
  const callbackPath = `${request.nextUrl.pathname}${request.nextUrl.search}`;

  // callbackPath is constructed from the current request URL, so it remains
  // an internal path rather than a user-supplied external redirect.
  loginUrl.searchParams.set("callbackUrl", callbackPath);
  return loginUrl;
}

function getRoleHome(role: unknown): string {
  if (role === "SELLER") return "/seller";
  if (role === "BUYER") return "/profile";
  return "/";
}

function unauthorizedApiResponse() {
  return NextResponse.json(
    { error: "Unauthorized" },
    {
      status: 401,
      headers: { "Cache-Control": "no-store, max-age=0" },
    },
  );
}

function forbiddenApiResponse() {
  return NextResponse.json(
    { error: "Forbidden" },
    {
      status: 403,
      headers: { "Cache-Control": "no-store, max-age=0" },
    },
  );
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const adminPage = isAdminPage(pathname);
  const adminApi = isAdminApi(pathname);

  // The matcher limits execution to admin routes. Keep this runtime guard in
  // place so a future matcher change cannot broaden this proxy accidentally.
  if (!adminPage && !adminApi) {
    return NextResponse.next();
  }

  let token: Awaited<ReturnType<typeof getToken>> = null;
  try {
    token = await getToken({
      req: request,
      secret: process.env.NEXTAUTH_SECRET,
    });
  } catch (error) {
    // A token decoding/configuration failure is not the same as an ordinary
    // unauthenticated request. Log the server-side error without exposing it.
    console.error("ADMIN_PROXY_TOKEN_READ_ERROR:", error);

    if (adminApi) {
      return NextResponse.json(
        { error: "Authentication is temporarily unavailable." },
        {
          status: 503,
          headers: { "Cache-Control": "no-store, max-age=0" },
        },
      );
    }

    return new NextResponse("Authentication is temporarily unavailable.", {
      status: 503,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  }

  // Require a non-empty user ID before treating the token as authenticated.
  const authenticated =
    typeof token?.id === "string" && token.id.trim().length > 0;

  if (!authenticated) {
    if (adminApi) return unauthorizedApiResponse();
    return NextResponse.redirect(getLoginUrl(request));
  }

  // This is an early role gate. Admin API handlers must still call
  // requireAdmin(), which performs the authoritative server-side check.
  if (token?.role !== "ADMIN") {
    if (adminApi) return forbiddenApiResponse();

    // Send authenticated non-admin users to their own area rather than
    // sending every role to the public homepage.
    return NextResponse.redirect(new URL(getRoleHome(token?.role), request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/admin",
    "/admin/:path*",
    "/api/admin",
    "/api/admin/:path*",
  ],
};
