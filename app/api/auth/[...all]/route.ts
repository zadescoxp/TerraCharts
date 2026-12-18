import { auth, ensureAuthSchema } from "@/auth/server";

// Better Auth endpoints: /api/auth/sign-in/email, /sign-up/email, /get-session,
// /sign-out, /sign-in/social, /callback/:provider ...
export const dynamic = "force-dynamic";

async function handle(req: Request) {
  await ensureAuthSchema();
  return auth().handler(req);
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
