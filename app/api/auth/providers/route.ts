import { configuredProviders } from "@/auth/server";

/** Which OAuth buttons the sign-in dialog should show. */
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(configuredProviders());
}
