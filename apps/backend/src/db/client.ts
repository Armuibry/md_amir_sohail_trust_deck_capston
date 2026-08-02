import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveDbPath(): string {
  // `||` (not `??`) deliberately: an empty-string TRUSTDESK_DB_PATH (e.g. from an unfilled .env
  // template) must fall back to the default too, not resolve to an anonymous/invalid db handle.
  return process.env.TRUSTDESK_DB_PATH || path.resolve(__dirname, "../../trustdesk.db");
}

let db: Database.Database | undefined;

export function getDb(): Database.Database {
  if (db) return db;
  db = new Database(resolveDbPath());
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  const schema = fs.readFileSync(path.resolve(__dirname, "schema.sql"), "utf-8");
  db.exec(schema);
  return db;
}

export function resetDb(): void {
  if (db) {
    db.close();
    db = undefined;
  }
  const dbPath = resolveDbPath();
  for (const p of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
}
