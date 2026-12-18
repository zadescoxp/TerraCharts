import { json, requireUser } from "@/auth/session";
import { deleteUserData, getWorkspace, listPrefs, listWorkspaces } from "@/auth/store";

export const dynamic = "force-dynamic";

/** GET /api/user/data → everything saved for the signed-in user. `?summary=1` → counts only. */
export async function GET(req: Request) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const workspaces = listWorkspaces(user.id);
  const prefs = listPrefs(user.id);
  const headers = { "Cache-Control": "no-store" };
  if (new URL(req.url).searchParams.has("summary")) {
    const size = (v: unknown) => (Array.isArray(v) ? v.filter((x) => !x?.deleted).length : 0);
    return json(
      {
        workspaces: workspaces.length,
        drawings: prefs.filter((p) => p.key.startsWith("drawings:")).reduce((n, p) => n + size(p.value), 0),
        alerts: size(prefs.find((p) => p.key === "alerts")?.value),
      },
      { headers },
    );
  }
  return json(
    {
      exportedAt: new Date().toISOString(),
      profile: { name: user.name, email: user.email },
      workspaces: workspaces.map((w) => getWorkspace(user.id, w.id)),
      preferences: Object.fromEntries(prefs.map((p) => [p.key, p.value])),
    },
    { headers },
  );
}

/** DELETE /api/user/data → removes saved workspaces and preferences. The account itself stays. */
export async function DELETE(req: Request) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  deleteUserData(user.id);
  return json({ ok: true });
}
