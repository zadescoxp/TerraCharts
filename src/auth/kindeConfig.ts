/** Kept free of server imports: proxy.ts uses it on every page request. */
const REQUIRED = ["KINDE_ISSUER_URL", "KINDE_CLIENT_ID", "KINDE_CLIENT_SECRET", "KINDE_SITE_URL"] as const;

export function kindeEnabled(): boolean {
  const set = REQUIRED.filter((k) => process.env[k]);
  // Half a configuration is a mistake. Falling back to local accounts would hide it.
  if (set.length && set.length < REQUIRED.length) {
    throw new Error(`Kinde is partly configured. Missing: ${REQUIRED.filter((k) => !process.env[k]).join(", ")}`);
  }
  return set.length === REQUIRED.length;
}
