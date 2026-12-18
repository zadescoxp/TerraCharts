import { NextResponse, type NextRequest } from "next/server";
import { withAuth } from "@kinde-oss/kinde-auth-nextjs/middleware";
import { kindeEnabled } from "@/auth/kindeConfig";

/**
 * Refreshes an expiring Kinde session. Every path is public: the app works
 * signed out, and the account routes check the user themselves.
 */
export async function proxy(req: NextRequest) {
  if (!req.cookies.has("refresh_token") || !kindeEnabled()) return NextResponse.next();
  return withAuth(req, { publicPaths: [/.*/] });
}

// Only requests that read the session.
export const config = {
  matcher: ["/terminal", "/api/auth/get-session", "/api/user/:path*", "/api/workspaces/:path*"],
};
