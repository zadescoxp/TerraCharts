"use client";

import { useEffect, useRef } from "react";
import { scene } from "./scene";

/** Text that stays readable: the heat behind it never gets past blue. */
export function Cool({ title, className, children }: { title?: boolean; className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    scene.cool.add(el);
    if (title) scene.title = el;
    return () => {
      scene.cool.delete(el);
      if (title) scene.title = null;
    };
  }, [title]);
  return <div ref={ref} className={className}>{children}</div>;
}
