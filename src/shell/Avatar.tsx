"use client";

import { useEntitlements } from "@/core/entitlements";
import { useSettings } from "@/core/settings";

/** The name shown in the app: the person's own choice, or the one on their account. */
export function useDisplayName() {
  const own = useSettings((s) => s.displayName);
  const user = useEntitlements((s) => s.user);
  return own || user?.name || user?.email || "Guest";
}

export function Avatar({ size = 24 }: { size?: number }) {
  const image = useEntitlements((s) => s.user?.image);
  const color = useSettings((s) => s.avatarColor);
  const name = useDisplayName();
  if (image)
    // eslint-disable-next-line @next/next/no-img-element -- small remote picture from the sign-in provider
    return <img src={image} alt="" width={size} height={size} className="rounded-full" referrerPolicy="no-referrer" />;
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: size * 0.44, background: color }}
      className="flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
    >
      {name.trim()[0]?.toUpperCase()}
    </span>
  );
}
