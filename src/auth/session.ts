import "server-only";
import { auth, ensureAuthSchema } from "./server";
import { kindeEnabled, kindeUser } from "./kinde";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
}

/** The signed-in user for a request, or null. */
export async function getSessionUser(req: Request): Promise<SessionUser | null> {
  await ensureAuthSchema();
  if (kindeEnabled()) return kindeUser();
  const s = await auth().api.getSession({ headers: req.headers });
  if (!s?.user) return null;
  const { id, name, email, image } = s.user;
  return { id, name, email, image };
}

export const json = (data: unknown, init?: number | ResponseInit) =>
  Response.json(data, typeof init === "number" ? { status: init } : init);

export const httpError = (status: number, error: string) => json({ error }, status);

/**
 * Guard for routes that read or write user data:
 * - a cross-site Origin on a write is refused (cookies are SameSite=Lax, this
 *   is belt and braces);
 * - no session → 401.
 * Returns the user, or a Response to return as-is.
 */
export async function requireUser(req: Request): Promise<SessionUser | Response> {
  if (req.method !== "GET" && req.method !== "HEAD") {
    const origin = req.headers.get("origin");
    if (origin) {
      const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
      let ok = false;
      try {
        ok = new URL(origin).host === host;
      } catch {}
      if (!ok) return httpError(403, "Cross-origin request refused");
    }
  }
  const user = await getSessionUser(req);
  if (!user) return httpError(401, "Sign in required");
  // A background sync may race a sign-in change in another tab.
  const expected = req.headers.get("X-Terra-User");
  if (expected !== null && expected !== user.id) return httpError(409, "Session changed");
  return user;
}

/** Parse a JSON body with a size cap. */
export async function readJson<T = unknown>(req: Request, maxBytes: number): Promise<T | Response> {
  const text = await req.text();
  if (text.length > maxBytes) return httpError(413, `Body larger than ${maxBytes} bytes`);
  try {
    return JSON.parse(text) as T;
  } catch {
    return httpError(400, "Invalid JSON");
  }
}
