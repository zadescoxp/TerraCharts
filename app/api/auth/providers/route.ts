import { configuredProviders } from "@/auth/server";
import { kindeEnabled } from "@/auth/kindeConfig";

/** Which sign-in methods the dialog should show. */
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(kindeEnabled() ? { kinde: true, github: false, google: false } : { kinde: false, ...configuredProviders() });
}
