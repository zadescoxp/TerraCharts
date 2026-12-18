"use client";

import { Component, type ReactNode } from "react";
import { RotateCw, TriangleAlert } from "lucide-react";

/** Keeps a failure inside one window: the rest of the terminal carries on. */
export class PanelBoundary extends Component<{ title: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown) {
    console.error(`[panel] ${this.props.title}`, error);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    // After a new release, an open page can ask for code that no longer exists.
    const outdated = /chunk|dynamically imported module/i.test(`${error.name} ${error.message}`);
    return (
      <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <TriangleAlert size={20} className="text-amber" />
        <div>
          <p className="text-[13px] font-medium">{outdated ? "A newer version is available" : `${this.props.title} stopped working`}</p>
          <p className="mt-1 max-w-[320px] text-[12px] text-muted">
            {outdated ? "Reload the page to open this window." : "Your other windows are not affected."}
          </p>
        </div>
        <button
          onClick={() => (outdated ? window.location.reload() : this.setState({ error: null }))}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[12px] font-medium hover:bg-raised"
        >
          <RotateCw size={12} /> {outdated ? "Reload page" : "Restart window"}
        </button>
      </div>
    );
  }
}
