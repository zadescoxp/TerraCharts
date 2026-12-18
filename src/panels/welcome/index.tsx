import { Sparkles } from "lucide-react";
import { registerPanel } from "@/core/panels";
import { usePalette } from "@/shell/palette";

function Welcome() {
  const show = usePalette((s) => s.show);
  return (
    <div className="flex h-full flex-col justify-center gap-3 p-6">
      <h3 className="text-base font-semibold">Futures, perps & options in one terminal</h3>
      <p className="text-sm leading-relaxed text-muted">
        Press <kbd className="rounded border border-line px-1">⌘K</kbd> / <kbd className="rounded border border-line px-1">Ctrl K</kbd> to
        search any market or open a window. Drag tabs to split, resize and float windows.
      </p>
      <button onClick={show} className="w-fit rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-white/5">
        Open search
      </button>
    </div>
  );
}

registerPanel({
  id: "welcome",
  title: "Start",
  category: "tools",
  icon: Sparkles,
  description: "How to search and arrange windows",
  component: Welcome,
});
