import { httpError, json, requireUser } from "@/auth/session";
import { listPrefs, PREF_KEY_RE } from "@/auth/store";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/prefs                 → { prefs: { [key]: { value, updatedAt } } }
 * GET /api/user/prefs?prefix=drawing: → only keys starting with the prefix
 * GET /api/user/prefs?keys=a,b        → only those keys
 */
export async function GET(req: Request) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const sp = new URL(req.url).searchParams;
  const keys = sp.get("keys")?.split(",").filter(Boolean);
  if (keys && (keys.length > 100 || !keys.every((k) => PREF_KEY_RE.test(k)))) return httpError(400, "Invalid keys");
  const prefix = sp.get("prefix") ?? undefined;
  const prefs = listPrefs(user.id, { keys, prefix });
  return json({ prefs: Object.fromEntries(prefs.map((p) => [p.key, { value: p.value, updatedAt: p.updatedAt }])) });
}
