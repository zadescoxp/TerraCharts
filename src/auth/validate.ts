import "server-only";
import { LIMITS, type WorkspaceLinks } from "./store";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const strMap = (v: unknown) =>
  isObj(v) && Object.entries(v).every(([k, s]) => k.length <= 32 && typeof s === "string" && s.length <= 200);

/** Returns an error message, or null when valid. `partial` allows missing fields (PUT). */
export function validateWorkspaceBody(
  b: unknown,
  partial: boolean,
): { error: string } | { name?: string; layout?: unknown; links?: WorkspaceLinks } {
  if (!isObj(b)) return { error: "Body must be an object" };
  const out: { name?: string; layout?: unknown; links?: WorkspaceLinks } = {};
  if (b.name !== undefined || !partial) {
    if (typeof b.name !== "string" || !b.name.trim()) return { error: "name is required" };
    if (b.name.trim().length > LIMITS.nameLength) return { error: `name is longer than ${LIMITS.nameLength}` };
    out.name = b.name.trim();
  }
  if (b.layout !== undefined || !partial) {
    if (!isObj(b.layout) || !isObj(b.layout.grid) || !isObj(b.layout.panels))
      return { error: "layout must be a dockview api.toJSON() object" };
    out.layout = b.layout;
  }
  if (b.links !== undefined) {
    if (!isObj(b.links)) return { error: "links must be an object" };
    const { channels, optionsUnderlying } = b.links;
    if (channels !== undefined && !strMap(channels)) return { error: "links.channels must map channel → id" };
    if (optionsUnderlying !== undefined && !strMap(optionsUnderlying))
      return { error: "links.optionsUnderlying must map channel → base" };
    out.links = {
      ...(channels ? { channels: channels as Record<string, string> } : {}),
      ...(optionsUnderlying ? { optionsUnderlying: optionsUnderlying as Record<string, string> } : {}),
    };
  } else if (!partial) out.links = {};
  return out;
}
