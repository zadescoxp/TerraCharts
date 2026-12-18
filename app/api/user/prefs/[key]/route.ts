import { httpError, json, readJson, requireUser } from "@/auth/session";
import { countPrefs, deletePref, getPref, LIMITS, PREF_KEY_RE, putPref } from "@/auth/store";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ key: string }> };

async function keyOf(ctx: Ctx) {
  const key = decodeURIComponent((await ctx.params).key);
  return PREF_KEY_RE.test(key) ? key : null;
}

/** GET /api/user/prefs/:key → { key, value, updatedAt } | 404 */
export async function GET(req: Request, ctx: Ctx) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const key = await keyOf(ctx);
  if (!key) return httpError(400, "Invalid key");
  const p = getPref(user.id, key);
  return p ? json(p) : httpError(404, "Not set");
}

/** PUT /api/user/prefs/:key { value } → { key, value, updatedAt } (upsert) */
export async function PUT(req: Request, ctx: Ctx) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const key = await keyOf(ctx);
  if (!key) return httpError(400, "Invalid key");
  const body = await readJson<{ value?: unknown }>(req, LIMITS.prefBytes);
  if (body instanceof Response) return body;
  if (!body || typeof body !== "object" || !("value" in body)) return httpError(400, "Body must be { value }");
  if (!getPref(user.id, key) && countPrefs(user.id) >= LIMITS.prefsPerUser)
    return httpError(409, `Up to ${LIMITS.prefsPerUser} keys per user`);
  return json(putPref(user.id, key, body.value));
}

/** DELETE /api/user/prefs/:key → { ok } */
export async function DELETE(req: Request, ctx: Ctx) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const key = await keyOf(ctx);
  if (!key) return httpError(400, "Invalid key");
  return json({ ok: deletePref(user.id, key) });
}
