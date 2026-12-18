import { auth, ensureAuthSchema } from "@/auth/server";
import { handleKinde, kindeEnabled } from "@/auth/kinde";

// Kinde: /api/auth/login, /register, /logout, /kinde_callback, /get-session.
// Local accounts (Better Auth): /sign-in/email, /sign-up/email, /get-session,
// /sign-out, /sign-in/social, /callback/:provider ...
export const dynamic = "force-dynamic";

async function handle(req: Request) {
  await ensureAuthSchema();
  return kindeEnabled() ? handleKinde(req) : auth().handler(req);
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
