/** A terminal opens with a burst of requests, then settles at a few a second. */
const BURST = 300;
const PER_SECOND = 10;
const MAX_VISITORS = 20_000;

const visitors = new Map<string, { left: number; at: number }>();

/** One home or phone usually holds a whole IPv6 /64, so count that as one visitor. */
export function visitorKey(ip: string) {
  if (!ip.includes(":") || ip.startsWith("::ffff:")) return ip;
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":");
}

/** Seconds to wait, or 0 when the request may go ahead. */
export function takeRequest(ip: string, now = Date.now()): number {
  const key = visitorKey(ip);
  const seen = visitors.get(key);
  const left = seen ? Math.min(BURST, seen.left + ((now - seen.at) / 1000) * PER_SECOND) : BURST;
  // Re-inserting keeps the map in order of last use, so the oldest is dropped first.
  visitors.delete(key);
  if (visitors.size >= MAX_VISITORS) visitors.delete(visitors.keys().next().value!);
  visitors.set(key, { left: left >= 1 ? left - 1 : left, at: now });
  return left >= 1 ? 0 : Math.ceil((1 - left) / PER_SECOND);
}
