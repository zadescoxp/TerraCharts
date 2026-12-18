import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { getKindeServerSession, handleAuth } from "@kinde-oss/kinde-auth-nextjs/server";
import { db } from "@/server/db";
import type { SessionUser } from "./session";
import { kindeEnabled } from "./kindeConfig";

/**
 * Kinde sign-in. Active when the KINDE_* variables are set; otherwise the
 * built-in email accounts (Better Auth) are used, so a fresh clone still works.
 * Kinde owns passwords, social logins and sessions. Workspaces and preferences
 * stay in our SQLite file, keyed by the Kinde user id.
 */

const FLOWS = new Set(["login", "register", "logout", "kinde_callback"]);

/** The signed-in Kinde user, from tokens the SDK has verified against Kinde's public keys. */
export async function kindeUser(): Promise<SessionUser | null> {
  const u = await getKindeServerSession().getUser();
  if (!u?.id) return null;
  const email = u.email ?? "";
  const name = [u.given_name, u.family_name].filter(Boolean).join(" ") || u.username || email.split("@")[0] || "Account";
  // Saved data has a foreign key to "user". Only the id matters here: the
  // profile is read from the token, so no personal details are copied.
  const now = new Date().toISOString();
  db()
    .prepare(`INSERT OR IGNORE INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, 'Kinde user', ?, 0, ?, ?)`)
    .run(u.id, `${u.id}@kinde.invalid`, now, now);
  return { id: u.id, name, email, image: u.picture ?? null };
}

/** `/api/auth/*` while Kinde is active. */
export async function handleKinde(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const flow = url.pathname.replace(/^\/api\/auth\//, "");

  if (flow === "get-session") {
    // Same shape as Better Auth, so the browser session hook works for both.
    const user = await kindeUser();
    const now = new Date();
    const body = user && {
      user: { ...user, emailVerified: true, createdAt: now, updatedAt: now },
      session: { id: user.id, userId: user.id, token: "", createdAt: now, updatedAt: now, expiresAt: new Date(+now + 3_600_000) },
    };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  }
  if (req.method !== "GET" || !FLOWS.has(flow)) return Response.json({ error: "Not found" }, { status: 404 });

  const site = new URL(process.env.KINDE_SITE_URL!);
  if (flow === "login" || flow === "register") {
    // The callback returns to KINDE_SITE_URL, and cookies are per host: starting
    // on 127.0.0.1 and returning to localhost would lose the login state.
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    if (host !== site.host && !url.searchParams.has("moved")) {
      return NextResponse.redirect(new URL(`/api/auth/${flow}?moved=1`, site));
    }
    // Drop caller-supplied parameters: the SDK would follow any return URL in them.
    url.search = "";
  }
  const res: Response = await handleAuth()(new NextRequest(url, { headers: req.headers }), {
    params: Promise.resolve({ kindeAuth: flow }),
  });
  if (flow === "kinde_callback" && res.status >= 400) {
    // The SDK quotes the client secret in one of its messages. Keep it out of the logs.
    const reason = (await res.text()).replaceAll(process.env.KINDE_CLIENT_SECRET!, "<client secret>");
    console.warn("[auth] Kinde callback failed:", reason.slice(0, 300));
    return NextResponse.redirect(new URL("/terminal?signin=failed", site));
  }
  // Kinde sends people back to the site's address. They were in the terminal.
  const to = flow === "kinde_callback" && res.headers.get("location");
  if (to && new URL(to, site).href === site.href) res.headers.set("location", new URL("/terminal", site).href);
  return res;
}

export { kindeEnabled };
