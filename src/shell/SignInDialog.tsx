"use client";

import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Loader2, Lock, X } from "lucide-react";
import { FEATURE_COPY, useEntitlements } from "@/core/entitlements";
import { LogoMark } from "./Logo";
import { authClient, loadProviders, startKinde, type OAuthProviders } from "@/auth/client";
import { LogoLoader } from "@/shell/LogoLoader";

/**
 * Sign-in / create-account modal. Opened by `gate(feature)` (contextual copy
 * from FEATURE_COPY) or manually from the top bar. On success it only closes:
 * the user retries the action that prompted it.
 */

type Tab = "signin" | "signup";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function GitHubMark() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8" />
    </svg>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden>
      <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.24 1.4-1.66 4.1-5.5 4.1-3.3 0-6-2.74-6-6.1s2.7-6.1 6-6.1c1.88 0 3.14.8 3.86 1.49l2.63-2.54C16.8 3.36 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.54 0 9.2-3.9 9.2-9.38 0-.63-.07-1.11-.16-1.6H12z" />
    </svg>
  );
}

function errorText(e: { status?: number; code?: string; message?: string } | null | undefined, tab: Tab) {
  if (!e) return "Something went wrong. Try again.";
  if (e.status === 429) return "Too many attempts. Wait a minute and try again.";
  switch (e.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "That email and password don't match.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "An account with this email already exists. Sign in instead.";
    case "PASSWORD_TOO_SHORT":
      return "Use at least 8 characters.";
    case "PASSWORD_TOO_LONG":
      return "Use at most 128 characters.";
    case "INVALID_EMAIL":
      return "Enter a valid email address.";
  }
  return e.message || (tab === "signin" ? "Couldn't sign in." : "Couldn't create the account.");
}

export function SignInDialog() {
  const prompt = useEntitlements((s) => s.prompt);
  // Kinde could not complete the sign-in and sent the visitor back.
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("signin") !== "failed") return;
    url.searchParams.delete("signin");
    window.history.replaceState(null, "", url);
    const t = setTimeout(() => {
      setFailed(true);
      useEntitlements.getState().openPrompt("manual");
    });
    return () => clearTimeout(t);
  }, []);
  return prompt ? <SignInBody prompt={prompt} failed={failed} /> : null;
}

function SignInBody({ prompt, failed }: { prompt: NonNullable<ReturnType<typeof useEntitlements.getState>["prompt"]>; failed: boolean }) {
  const closePrompt = useEntitlements((s) => s.closePrompt);
  const [tab, setTab] = useState<Tab>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState<null | "email" | "github" | "google" | Tab>(null);
  const [error, setError] = useState<string | null>(failed ? "Sign-in did not finish. Try again." : null);
  const [providers, setProviders] = useState<OAuthProviders | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadProviders().then(setProviders, (e: Error) => setError(`${e.message}. Close this and try again.`));
  }, []);
  useEffect(() => {
    if (providers && !providers.kinde) emailRef.current?.focus();
  }, [providers]);

  const copy =
    prompt === "manual"
      ? "Unlock every window, alerts, grid layouts and unlimited indicators and drawings, saved across your devices."
      : FEATURE_COPY[prompt];

  const switchTab = (t: Tab) => {
    setTab(t);
    setError(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const em = email.trim().toLowerCase();
    if (!EMAIL_RE.test(em)) return setError("Enter a valid email address.");
    if (password.length < 8) return setError("Passwords are at least 8 characters.");
    if (password.length > 128) return setError("Use at most 128 characters.");
    setBusy("email");
    setError(null);
    const res =
      tab === "signin"
        ? await authClient.signIn.email({ email: em, password })
        : await authClient.signUp.email({ email: em, password, name: name.trim() || em.split("@")[0] });
    setBusy(null);
    if (res.error) {
      setError(errorText(res.error, tab));
      if (res.error.code?.startsWith("USER_ALREADY_EXISTS")) setTab("signin");
      return;
    }
    setPassword("");
    closePrompt();
  };

  const social = async (provider: "github" | "google") => {
    setBusy(provider);
    setError(null);
    const here = window.location.pathname + window.location.search;
    const res = await authClient.signIn.social({ provider, callbackURL: here, errorCallbackURL: here });
    if (res?.error) {
      setBusy(null);
      setError(errorText(res.error, "signin"));
    }
    // On success the browser navigates to the provider.
  };

  const anyOAuth = providers?.github || providers?.google;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 backdrop-blur-sm"
      onMouseDown={closePrompt}
      onKeyDown={(e) => e.key === "Escape" && closePrompt()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="signin-title"
        className="relative w-[400px] max-w-[92vw] sheet p-6"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          onClick={closePrompt}
          className="absolute right-4 top-4 rounded-md p-1 text-faint hover:bg-white/5 hover:text-text"
          aria-label="Close"
        >
          <X size={16} />
        </button>

        <LogoMark size={64} className="-ml-1.5 mb-3" />
        <h2 id="signin-title" className="text-lg font-semibold">
          {tab === "signin" ? "Sign in to TerraCharts" : "Create your TerraCharts account"}
        </h2>
        <p className="mt-1.5 flex items-start gap-1.5 text-sm text-muted">
          {prompt !== "manual" && <Lock size={13} className="mt-[3px] shrink-0 text-terra" />}
          {copy}
        </p>

        {!providers && !error && <div className="mt-6"><LogoLoader size={36} /></div>}
        {error && !(providers && !providers.kinde) && (
          <p role="alert" className="mt-4 rounded-lg bg-down-soft px-3 py-2 text-[12px] text-down">{error}</p>
        )}
        {providers?.kinde && (
          <div className="mt-5 flex flex-col gap-2">
            {(
              [
                ["signup", "register", "Create account"],
                ["signin", "login", "Sign in"],
              ] as const
            ).map(([id, flow, label]) => (
              <button
                key={id}
                type="button"
                autoFocus={id === "signin"}
                disabled={!!busy}
                onClick={() => {
                  setBusy(id);
                  startKinde(flow);
                }}
                className={`flex h-10 items-center justify-center gap-2 rounded-lg text-[13px] font-semibold disabled:opacity-60 ${id === "signup" ? "btn-primary" : "border border-line-strong bg-surface hover:bg-raised"}`}
              >
                {busy === id && <Loader2 size={14} className="animate-spin" />}
                {label}
              </button>
            ))}
            <p className="mt-2 text-center text-[12px] text-muted">You continue on our secure sign-in page, then come straight back.</p>
          </div>
        )}

        {providers && !providers.kinde && (<>
        <div className="mt-5 grid grid-cols-2 rounded-lg border border-line bg-surface p-0.5 text-[13px]">
          {(
            [
              ["signin", "Sign in"],
              ["signup", "Create account"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => switchTab(id)}
              className={`h-8 rounded-md ${tab === id ? "bg-raised text-text shadow-sm" : "text-muted hover:text-text"}`}
            >
              {label}
            </button>
          ))}
        </div>

        {anyOAuth && (
          <>
            <div className="mt-4 flex flex-col gap-2">
              {providers?.github && (
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => void social("github")}
                  className="flex h-9 items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface text-[13px] hover:bg-raised disabled:opacity-60"
                >
                  {busy === "github" ? <Loader2 size={14} className="animate-spin" /> : <GitHubMark />}
                  Continue with GitHub
                </button>
              )}
              {providers?.google && (
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => void social("google")}
                  className="flex h-9 items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface text-[13px] hover:bg-raised disabled:opacity-60"
                >
                  {busy === "google" ? <Loader2 size={14} className="animate-spin" /> : <GoogleMark />}
                  Continue with Google
                </button>
              )}
            </div>
            <div className="my-4 flex items-center gap-3 text-[12px] text-faint">
              <span className="h-px flex-1 bg-line" />
              or with email
              <span className="h-px flex-1 bg-line" />
            </div>
          </>
        )}

        <form onSubmit={submit} className={`${anyOAuth ? "" : "mt-4"} flex flex-col gap-3`} noValidate>
          {tab === "signup" && (
            <Field label="Name" hint="optional">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                maxLength={64}
                placeholder="How should we call you?"
                className={inputCls}
              />
            </Field>
          )}
          <Field label="Email">
            <input
              ref={emailRef}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              placeholder="you@example.com"
              className={inputCls}
              required
            />
          </Field>
          <Field label="Password" hint={tab === "signup" ? "8+ characters" : undefined}>
            <div className="relative">
              <input
                type={showPw ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={tab === "signin" ? "current-password" : "new-password"}
                minLength={8}
                maxLength={128}
                className={`${inputCls} pr-9`}
                required
              />
              <button
                type="button"
                onClick={() => setShowPw((s) => !s)}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-faint hover:text-text"
                aria-label={showPw ? "Hide password" : "Show password"}
              >
                {showPw ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </Field>

          {error && (
            <p role="alert" className="rounded-lg bg-down-soft px-3 py-2 text-[12px] text-down">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!!busy}
            className="mt-1 flex h-9 items-center justify-center gap-2 rounded-lg btn-primary text-[13px] font-semibold text-white disabled:opacity-60"
          >
            {busy === "email" && <Loader2 size={14} className="animate-spin" />}
            {tab === "signin" ? "Sign in" : "Create account"}
          </button>
        </form>

        <p className="mt-4 text-center text-[12px] text-faint">
          {tab === "signin" ? "New here? " : "Already have an account? "}
          <button
            type="button"
            onClick={() => switchTab(tab === "signin" ? "signup" : "signin")}
            className="text-terra hover:underline"
          >
            {tab === "signin" ? "Create an account" : "Sign in"}
          </button>
        </p>
        </>)}
      </div>
    </div>
  );
}

const inputCls =
  "h-9 w-full rounded-lg border border-line bg-surface px-3 text-[13px] outline-none placeholder:text-faint focus:border-terra/60";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-baseline justify-between text-[12px] text-muted">
        {label}
        {hint && <span className="text-[11px] text-faint">{hint}</span>}
      </span>
      {children}
    </label>
  );
}
