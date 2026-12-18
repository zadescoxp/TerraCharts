import { httpError, json, readJson, requireUser } from "@/auth/session";
import { countWorkspaces, createWorkspace, LIMITS, listWorkspaces } from "@/auth/store";
import { validateWorkspaceBody } from "@/auth/validate";

export const dynamic = "force-dynamic";

/** GET /api/workspaces → { workspaces: WorkspaceSummary[] } (newest first, no layout payload). */
export async function GET(req: Request) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  return json({ workspaces: listWorkspaces(user.id) });
}

/** POST /api/workspaces { name, layout, links? } → 201 { workspace } */
export async function POST(req: Request) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const body = await readJson(req, LIMITS.workspaceBytes);
  if (body instanceof Response) return body;
  const v = validateWorkspaceBody(body, false);
  if ("error" in v) return httpError(400, v.error);
  if (countWorkspaces(user.id) >= LIMITS.workspacesPerUser)
    return httpError(409, `You can keep up to ${LIMITS.workspacesPerUser} workspaces`);
  return json({ workspace: createWorkspace(user.id, v.name!, v.layout, v.links ?? {}) }, 201);
}
