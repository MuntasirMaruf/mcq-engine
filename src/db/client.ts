import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";

export type AppDb = BetterSQLite3Database<typeof schema>;

export function createDbConnection(dbPath: string): {
    sqlite: Database.Database;
    db: AppDb;
} {
    if (dbPath !== ":memory:") {
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }

    const sqlite = new Database(dbPath);
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");
    sqlite.pragma("synchronous = NORMAL");
    sqlite.pragma("busy_timeout = 5000");

    const db = drizzle(sqlite, { schema });
    return { sqlite, db };
}

const DEFAULT_DB_PATH =
    process.env.EXAM_DB_PATH ?? path.join(process.cwd(), "data", "exam.db");

const globalForDb = globalThis as unknown as {
    __mcqSqlite?: Database.Database;
    __mcqDb?: AppDb;
};

if (!globalForDb.__mcqSqlite || !globalForDb.__mcqDb) {
    const conn = createDbConnection(DEFAULT_DB_PATH);
    globalForDb.__mcqSqlite = conn.sqlite;
    globalForDb.__mcqDb = conn.db;
}

export const sqlite = globalForDb.__mcqSqlite;
export const db = globalForDb.__mcqDb;