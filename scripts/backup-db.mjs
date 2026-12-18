// Consistent copy of the live database (accounts, layouts, market history). Keeps the newest 7.
//   node scripts/backup-db.mjs [target directory, default <data>/backups]
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const data = process.env.TERRACHARTS_DATA_DIR || path.join(process.cwd(), "data");
const target = process.argv[2] ?? path.join(data, "backups");
fs.mkdirSync(target, { recursive: true });
const file = path.join(target, `terracharts-${new Date().toISOString().replace(/[:.]/g, "-")}.db`);

const db = new Database(path.join(data, "terracharts.db"), { readonly: true, fileMustExist: true });
await db.backup(file);
db.close();

const copy = new Database(file, { readonly: true });
const check = copy.pragma("quick_check", { simple: true });
copy.close();
if (check !== "ok") {
  console.error(`Backup failed its integrity check: ${check}`);
  process.exit(1); // keep the older copies
}
const old = fs.readdirSync(target).filter((f) => /^terracharts-.*\.db$/.test(f)).sort().slice(0, -7);
for (const f of old) fs.rmSync(path.join(target, f));
console.log(`${file} (${(fs.statSync(file).size / 1e6).toFixed(0)} MB)`);
