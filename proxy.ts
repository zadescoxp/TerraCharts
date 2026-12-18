import { NextResponse, type NextRequest } from "next/server";
import { withAuth } from "@kinde-oss/kinde-auth-nextjs/middleware";
import { kindeEnabled } from "@/auth/kindeConfig";
import { takeRequest } from "@/server/rateLimit";

/** Requests that read the session. */
const SESSION = /^\/(terminal|api\/auth\/get-session|api\/user|api\/workspaces)(\/|$)/;

/**
 * Limits API requests per visitor, and refreshes an expiring Kinde session.
 * Every path is public: the app works signed out, and the account routes check
 * the user themselves.
 */
export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // Without a reverse proxy in front, a visitor could write any address here.
  const ip = process.env.TERRACHARTS_TRUST_PROXY === "1" && req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  if (ip && path.startsWith("/api/")) {
    const wait = takeRequest(ip);
    if (wait) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": String(wait) } });
  }
  if (!SESSION.test(path) || !req.cookies.has("refresh_token") || !kindeEnabled()) return NextResponse.next();
  return withAuth(req, { publicPaths: [/.*/] });
}

export const config = { matcher: ["/terminal", "/api/:path*"] };
