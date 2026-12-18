import "server-only";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { db } from "@/server/db";
import { kindeEnabled } from "./kindeConfig";

/**
 * Better Auth on the shared SQLite file (`data/terracharts.db`).
 *
 * - Email + password always; GitHub / Google only when their env vars are set.
 * - Sessions live in httpOnly cookies (Better Auth defaults, SameSite=Lax).
 * - The auth schema and our own user tables are migrated on first use, so a
 *   fresh clone works with no manual step (`ensureAuthSchema`).
 */

const DEV_SECRET = "terracharts-dev-secret-do-not-use-in-production-0000";

function resolveSecret(): string {
  const s = process.env.BETTER_AUTH_SECRET;
  if (s && s.length >= 32) return s;
  // With Kinde, Better Auth only creates the tables and never signs a session.
  if (kindeEnabled()) return DEV_SECRET;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "BETTER_AUTH_SECRET is missing or shorter than 32 chars. Generate one with `openssl rand -base64 32`.",
    );
  }
  console.warn(
    "\n\x1b[33m⚠️  BETTER_AUTH_SECRET is not set — using an insecure built-in dev secret.\n" +
      "   Sessions are NOT safe. Set BETTER_AUTH_SECRET in .env.local (openssl rand -base64 32).\x1b[0m\n",
  );
  return DEV_SECRET;
}

export interface OAuthProviders {
  github: boolean;
  google: boolean;
}

export function configuredProviders(): OAuthProviders {
  return {
    github: !!(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET),
    google: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  };
}

function options() {
  const p = configuredProviders();
  return {
    appName: "TerraCharts",
    secret: resolveSecret(),
    // Leave unset to infer from the request (any dev port works).
    baseURL: process.env.BETTER_AUTH_URL || undefined,
    basePath: "/api/auth",
    database: db(),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: true,
      requireEmailVerification: false,
    },
    socialProviders: {
      ...(p.github && {
        github: {
          clientId: process.env.GITHUB_CLIENT_ID!,
          clientSecret: process.env.GITHUB_CLIENT_SECRET!,
        },
      }),
      ...(p.google && {
        google: {
          clientId: process.env.GOOGLE_CLIENT_ID!,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
        },
      }),
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 days
      updateAge: 60 * 60 * 24, // refresh daily
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    rateLimit: {
      enabled: true, // also in dev, so the limits are exercised
      window: 60,
      max: 100,
      storage: "memory" as const,
      customRules: {
        "/sign-in/email": { window: 60, max: 8 },
        "/sign-up/email": { window: 60 * 10, max: 5 },
        "/sign-in/social": { window: 60, max: 10 },
      },
    },
    advanced: {
      cookiePrefix: "terra",
    },
    telemetry: { enabled: false },
  } satisfies Parameters<typeof betterAuth>[0];
}

function build() {
  return betterAuth(options());
}

export type Auth = ReturnType<typeof build>;

declare global {
  var __terraAuth: Auth | undefined;
  var __terraAuthSchema: Promise<void> | undefined;
}

/** Lazily created so `next build` never needs a secret. */
export function auth(): Auth {
  if (!globalThis.__terraAuth) globalThis.__terraAuth = build();
  return globalThis.__terraAuth;
}

/** Better Auth tables + TerraCharts user tables. Idempotent, runs once per process. */
export function ensureAuthSchema(): Promise<void> {
  if (!globalThis.__terraAuthSchema) {
    globalThis.__terraAuthSchema = (async () => {
      const { runMigrations, toBeCreated, toBeAdded } = await getMigrations(options());
      if (toBeCreated.length || toBeAdded.length) {
        await runMigrations();
        console.info(
          `[auth] migrated: ${[...toBeCreated, ...toBeAdded].map((t) => t.table).join(", ")}`,
        );
      }
      db().exec(`
        CREATE TABLE IF NOT EXISTS user_workspace (
          id TEXT PRIMARY KEY,
          userId TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          layout TEXT NOT NULL,      -- dockview api.toJSON()
          links TEXT NOT NULL,       -- { channels, optionsUnderlying }
          createdAt INTEGER NOT NULL,
          updatedAt INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS user_workspace_user ON user_workspace(userId, updatedAt);

        CREATE TABLE IF NOT EXISTS user_pref (
          userId TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
          key TEXT NOT NULL,
          value TEXT NOT NULL,       -- JSON
          updatedAt INTEGER NOT NULL,
          PRIMARY KEY (userId, key)
        ) WITHOUT ROWID;
      `);
    })().catch((e) => {
      globalThis.__terraAuthSchema = undefined; // retry on next request
      throw e;
    });
  }
  return globalThis.__terraAuthSchema;
}
