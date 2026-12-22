"use client";

import { useEffect, useState } from "react";
import { ArrowLeftRight, Bell, CandlestickChart, Keyboard, SlidersHorizontal, UserRound, type LucideIcon } from "lucide-react";
import { chime } from "@/alerts/engine";
import { signOut } from "@/auth/client";
import { SWATCHES } from "@/charting/palette";
import { ALL_TOOLS } from "@/charting/tools";
import { registerCommand } from "@/core/commands";
import { useEntitlements } from "@/core/entitlements";
import { DEFAULT_APP_SETTINGS, ZONES, setSettings, useSettings, zoneLabel, type Settings } from "@/core/settings";
import { closeSettings, openSettings, useSettingsDialog, type SettingsSection } from "@/core/settingsDialog";
import { useWorkspace } from "@/core/workspace";
import { PaperSettings } from "@/paper/PaperSettings";
import { Modal, Swatch, cx } from "@/panels/chart/ui";
import { Avatar, useDisplayName } from "./Avatar";
import { GA_ID, setConsent, useConsent } from "./consent";
import { Slider } from "./Slider";
import { applyDefaultLayout } from "./layouts";

const SECTIONS: [SettingsSection, string, LucideIcon][] = [
  ["profile", "Profile", UserRound],
  ["chart", "Charts", CandlestickChart],
  ["alerts", "Alerts", Bell],
  ["paper", "Paper trading", ArrowLeftRight],
  ["shortcuts", "Shortcuts", Keyboard],
  ["general", "General", SlidersHorizontal],
];

export function SettingsDialog() {
  const section = useSettingsDialog((s) => s.section);

  useEffect(() => {
    const offs = SECTIONS.map(([id, label, icon]) =>
      registerCommand({
        id: `settings.${id}`, group: "General", title: id === "profile" ? "Profile and settings" : `Settings: ${label}`, icon,
        shortcut: id === "shortcuts" ? "?" : undefined, keywords: ["preferences", "options", "account"], run: () => openSettings(id),
      }),
    );
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "?" || t?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t?.tagName ?? "")) return;
      if (!document.querySelector('[role="dialog"]')) openSettings("shortcuts");
    };
    window.addEventListener("keydown", key);
    return () => {
      offs.forEach((off) => off());
      window.removeEventListener("keydown", key);
    };
  }, []);

  if (!section) return null;
  return (
    <Modal open onClose={closeSettings} title="Settings" width={760}>
      <div className="flex h-[min(560px,74vh)] max-sm:flex-col">
        <nav aria-label="Settings" className="flex shrink-0 gap-0.5 overflow-x-auto border-line p-2 sm:w-44 sm:flex-col sm:border-r">
          {SECTIONS.map(([id, label, Icon]) => (
            <button
              key={id}
              aria-current={section === id ? "page" : undefined}
              onClick={() => openSettings(id)}
              className={cx(
                "flex h-8 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 text-left text-[13px]",
                section === id ? "bg-white/8 text-text" : "text-muted hover:bg-white/4 hover:text-text",
              )}
            >
              <Icon size={15} />
              {label}
            </button>
          ))}
        </nav>
        <div className="min-w-0 flex-1 overflow-y-auto px-5 py-3">
          {section === "profile" && <Profile />}
          {section === "chart" && <Charts />}
          {section === "alerts" && <AlertSettings />}
          {section === "paper" && <PaperSettings />}
          {section === "shortcuts" && <Shortcuts />}
          {section === "general" && <General />}
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- pieces

export function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-5 border-b border-line py-2.5 last:border-0">
      <div className="min-w-0">
        <div className="text-[13px]">{label}</div>
        {hint && <div className="mt-0.5 text-[12px] leading-snug text-muted">{hint}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">{children}</div>
    </div>
  );
}

type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

export function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={cx("relative h-5 w-9 rounded-full transition-colors", on ? "bg-terra" : "bg-white/12")}
    >
      <span className={cx("absolute top-0.5 size-4 rounded-full bg-white transition-all", on ? "left-[18px]" : "left-0.5")} />
    </button>
  );
}

function Toggle({ k, label, hint }: { k: Flag; label: string; hint?: string }) {
  const on = useSettings((s) => s[k]);
  return (
    <Row label={label} hint={hint}>
      <Switch on={on} label={label} onChange={(v) => setSettings({ [k]: v })} />
    </Row>
  );
}

function Colors({ k, label }: { k: "upColor" | "downColor" | "avatarColor"; label: string }) {
  const value = useSettings((s) => s[k]);
  return (
    <Row label={label}>
      {SWATCHES.slice(0, 7).map((c) => (
        <Swatch key={c} color={c} active={value === c} onClick={() => setSettings({ [k]: c })} />
      ))}
      <input
        type="color"
        aria-label={`${label}, custom`}
        value={value}
        onChange={(e) => setSettings({ [k]: e.target.value })}
        className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
      />
    </Row>
  );
}

export const quiet = "h-8 rounded-lg border border-line-strong px-3 text-[12px] text-muted hover:text-text disabled:opacity-40";

// ---------------------------------------------------------------- sections

function Profile() {
  const { signedIn, user, openPrompt } = useEntitlements();
  const name = useDisplayName();
  const own = useSettings((s) => s.displayName);

  return (
    <>
      <div className="flex items-center gap-4 py-3">
        <Avatar size={56} />
        <div className="min-w-0">
          <div className="truncate text-[17px] font-semibold">{name}</div>
          <div className="truncate text-[13px] text-muted">{signedIn ? user?.email : "Not signed in"}</div>
        </div>
        {!signedIn && (
          <button
            onClick={() => (closeSettings(), openPrompt("manual"))}
            className="btn-primary ml-auto h-8 shrink-0 rounded-lg px-3.5 text-[13px] font-semibold"
          >
            Sign in
          </button>
        )}
      </div>
      {!signedIn && (
        <p className="pb-2 text-[12px] leading-relaxed text-muted">
          Your work is saved on this device. Sign in to keep layouts, drawings, alerts and paper trades on all your devices.
        </p>
      )}
      <Row label="Display name" hint="Shown in the app only">
        <input
          key={user?.id ?? "guest"}
          aria-label="Display name"
          defaultValue={own}
          placeholder={user?.name || "Your name"}
          maxLength={60}
          onBlur={(e) => e.target.value.trim() !== own && setSettings({ displayName: e.target.value.trim() })}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="h-8 w-52 rounded-lg border border-line-strong bg-surface px-2.5 text-[13px] outline-none focus:border-terra"
        />
      </Row>
      {!user?.image && <Colors k="avatarColor" label="Avatar colour" />}
      {signedIn && <AccountData userId={user!.id} />}
    </>
  );
}

function AccountData({ userId }: { userId: string }) {
  const [counts, setCounts] = useState<{ workspaces: number; drawings: number; alerts: number }>();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/user/data?summary=1", { signal: stop.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setCounts, () => {});
    return () => stop.abort();
  }, []);

  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/user/data", { method: "DELETE", headers: { "X-Terra-User": userId } });
      if (!r.ok) throw new Error();
      // This device's copies would otherwise be saved to the account again.
      for (const k of Object.keys(localStorage)) if (k.includes(userId)) localStorage.removeItem(k);
      window.location.reload();
    } catch {
      setBusy(false);
      setError("Nothing was deleted. Check your connection and try again.");
    }
  };

  const n = (v: number, word: string) => `${v} ${word}${v === 1 ? "" : "s"}`;
  return (
    <>
      <Row
        label="Saved to your account"
        hint={counts ? `${n(counts.workspaces, "workspace")}, ${n(counts.drawings, "drawing")}, ${n(counts.alerts, "alert")}` : "Layouts, drawings, alerts, paper trades and settings"}
      >
        <a href="/api/user/data" download="terracharts-data.json" className={cx(quiet, "flex items-center")}>Download</a>
      </Row>
      <Row label="Delete saved data" hint={error || "Removes your workspaces, drawings, alerts, paper trades and settings. Your account stays."}>
        {sure ? (
          <>
            <button className={quiet} disabled={busy} onClick={() => setSure(false)}>Cancel</button>
            <button className="h-8 rounded-lg bg-down px-3 text-[12px] font-medium text-white disabled:opacity-40" disabled={busy} onClick={remove}>
              Delete for good
            </button>
          </>
        ) : (
          <button className={quiet} onClick={() => setSure(true)}>Delete…</button>
        )}
      </Row>
      <Row label="Sign out">
        <button className={quiet} onClick={() => void signOut().then(closeSettings, () => {})}>Sign out</button>
      </Row>
    </>
  );
}

function Charts() {
  const zone = useSettings((s) => s.timezone);
  return (
    <>
      <p className="py-2 text-[12px] text-muted">Used by every chart. A chart&apos;s own settings can still differ.</p>
      <Colors k="upColor" label="Up colour" />
      <Colors k="downColor" label="Down colour" />
      <Toggle k="grid" label="Grid lines" />
      <Toggle k="lastPriceLine" label="Last price line" />
      <Toggle k="highLowMarks" label="High and low marks" />
      <Row label="Time zone" hint="For charts and the clock">
        <select
          aria-label="Time zone"
          value={zone}
          onChange={(e) => setSettings({ timezone: e.target.value })}
          className="h-8 rounded-lg border border-line-strong bg-surface px-2 text-[12px] outline-none"
        >
          {ZONES.map((z) => <option key={z} value={z}>{zoneLabel(z)}</option>)}
        </select>
      </Row>
    </>
  );
}

function AlertSettings() {
  const { alertSound, alertVolume, alertDesktop } = useSettings((s) => s);
  const [permission, setPermission] = useState(() => ("Notification" in window ? Notification.permission : "denied"));
  const desktop = async (on: boolean) => {
    if (on && permission === "default") {
      const p = await Notification.requestPermission();
      setPermission(p);
      if (p !== "granted") return;
    }
    setSettings({ alertDesktop: on });
  };
  return (
    <>
      <Toggle k="alertSound" label="Sound" />
      {alertSound && (
        <Row label="Volume">
          <Slider label="" value={alertVolume} min={0} max={100} step={5} origin={0} format={(v) => `${v}%`} onChange={(v) => setSettings({ alertVolume: v })} />
          <button className={quiet} onClick={() => chime(alertVolume / 100)}>Test</button>
        </Row>
      )}
      <Row
        label="Desktop notifications"
        hint={permission === "denied" ? "Blocked by your browser. Allow notifications for this site in its settings." : "When TerraCharts is open behind another window"}
      >
        <Switch on={alertDesktop && permission === "granted"} label="Desktop notifications" onChange={(v) => void desktop(v && permission !== "denied")} />
      </Row>
    </>
  );
}

function Keys({ children }: { children: string }) {
  return <kbd className="num min-w-6 rounded-md border border-line-strong bg-surface px-1.5 py-0.5 text-center text-[12px] text-text">{children}</kbd>;
}

function Shortcuts() {
  const list: [string, string][] = [
    ["⌘K", "Search everything"],
    ["/", "Indicators"],
    ["A", "New alert"],
    ["Esc", "Stop drawing"],
    ["⌫", "Delete the selected drawing"],
    ["⌘Z", "Undo drawing"],
    ["⌘⇧Z", "Redo drawing"],
    ["?", "This list"],
  ];
  const item = ([key, label]: [string, string]) => (
    <div key={label} className="flex h-8 items-center justify-between gap-3 break-inside-avoid text-[13px] text-muted">
      {label}
      <Keys>{key}</Keys>
    </div>
  );
  return (
    <>
      <Toggle k="toolKeys" label="Single-key drawing shortcuts" hint="Press a letter to start drawing. With this off, hold Alt (⌥) and press the letter." />
      <div className="pb-1 pt-4 text-[12px] text-faint">Drawing</div>
      <div className="gap-x-10 sm:columns-2">{ALL_TOOLS.filter((t) => t.key).map((t) => item([t.key!, t.label]))}</div>
      <div className="pb-1 pt-4 text-[12px] text-faint">Everywhere</div>
      <div className="gap-x-10 sm:columns-2">{list.map(item)}</div>
    </>
  );
}

function General() {
  const intro = useSettings((s) => s.intro);
  const analytics = useConsent() === "yes";
  return (
    <>
      <Row label="Play the opening animation every time" hint="It always plays in full on your first visit.">
        <Switch on={intro === "always"} label="Play the opening animation every time" onChange={(v) => setSettings({ intro: v ? "always" : "first" })} />
      </Row>
      <Row label="Window layout" hint="Puts back the windows you started with.">
        <button
          className={quiet}
          onClick={() => {
            const api = useWorkspace.getState().api;
            if (api) applyDefaultLayout(api);
            closeSettings();
          }}
        >
          Reset layout
        </button>
      </Row>
      <Row label="All settings" hint="Keeps your name, alerts and drawings.">
        <button
          className={quiet}
          onClick={() => {
            const { displayName: _n, avatarColor: _a, updatedAt: _u, ...rest } = DEFAULT_APP_SETTINGS;
            setSettings(rest);
          }}
        >
          Restore defaults
        </button>
      </Row>
      {GA_ID && (
        <Row label="Analytics cookies" hint="Shows us which pages people use. No ads.">
          <Switch on={analytics} label="Analytics cookies" onChange={setConsent} />
        </Row>
      )}
      <Row label="Legal">
        <a href="/privacy" target="_blank" className={cx(quiet, "flex items-center")}>Privacy</a>
        <a href="/terms" target="_blank" className={cx(quiet, "flex items-center")}>Terms</a>
      </Row>
    </>
  );
}
