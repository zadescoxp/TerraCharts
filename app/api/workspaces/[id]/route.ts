import { httpError, json, readJson, requireUser } from "@/auth/session";
import { deleteWorkspace, getWorkspace, LIMITS, updateWorkspace } from "@/auth/store";
import { validateWorkspaceBody } from "@/auth/validate";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/workspaces/:id → { workspace } with layout + links */
export async function GET(req: Request, ctx: Ctx) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const w = getWorkspace(user.id, (await ctx.params).id);
  return w ? json({ workspace: w }) : httpError(404, "Workspace not found");
}

/** PUT /api/workspaces/:id { name?, layout?, links? } → { workspace } */
export async function PUT(req: Request, ctx: Ctx) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const body = await readJson(req, LIMITS.workspaceBytes);
  if (body instanceof Response) return body;
  const v = validateWorkspaceBody(body, true);
  if ("error" in v) return httpError(400, v.error);
  const w = updateWorkspace(user.id, (await ctx.params).id, v);
  return w ? json({ workspace: w }) : httpError(404, "Workspace not found");
}

/** DELETE /api/workspaces/:id → { ok: true } */
export async function DELETE(req: Request, ctx: Ctx) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  return deleteWorkspace(user.id, (await ctx.params).id) ? json({ ok: true }) : httpError(404, "Workspace not found");
}
