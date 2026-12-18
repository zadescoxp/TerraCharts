import "server-only";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

/**
 * Single local SQLite file used for the backfill cache, auth and
 * saved workspaces. Point TERRACHARTS_DATA_DIR at persistent storage.
 */
const DATA_DIR = process.env.TERRACHARTS_DATA_DIR || path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "terracharts.db");

declare global {
  var __terraDb: Database.Database | undefined;
}

function open() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS candles (
      instrument TEXT NOT NULL,
      res TEXT NOT NULL,
      time INTEGER NOT NULL,
      open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL,
      volume REAL NOT NULL, turnover REAL,
      PRIMARY KEY (instrument, res, time)
    ) WITHOUT ROWID;

    -- Generic timestamped series: open interest, funding, basis, IV, DVOL ...
    CREATE TABLE IF NOT EXISTS series (
      key TEXT NOT NULL,      -- e.g. "oi:binance:perp:BTCUSDT:1h"
      time INTEGER NOT NULL,
      value REAL NOT NULL,
      PRIMARY KEY (key, time)
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated INTEGER NOT NULL
    );
  `);
  return db;
}

export function db() {
  if (!globalThis.__terraDb) globalThis.__terraDb = open();
  return globalThis.__terraDb;
}

/** Tiny TTL cache over the kv table, for instrument lists and snapshots. */
export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const row = db().prepare("SELECT value, updated FROM kv WHERE key = ?").get(key) as
    | { value: string; updated: number }
    | undefined;
  if (row && Date.now() - row.updated < ttlMs) return JSON.parse(row.value) as T;
  try {
    const value = await load();
    try {
      db().prepare("INSERT OR REPLACE INTO kv (key, value, updated) VALUES (?, ?, ?)")
        .run(key, JSON.stringify(value), Date.now());
    } catch (e) {
      console.error("[cache] write:", (e as Error).message); // still return what we loaded
    }
    return value;
  } catch (e) {
    if (row) return JSON.parse(row.value) as T; // stale beats nothing
    throw e;
  }
}
