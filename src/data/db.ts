// The SQLite database connection.
//
// Version 1 kept all data in plain arrays inside store.ts, which
// meant everything vanished on restart. Version 2 swaps the storage
// engine: data now lives in a real SQLite database, so it survives
// restarts. This module OWNS the database connection - nothing else
// in the codebase opens a database. Other modules call getDb() when
// they need to talk to it.
//
// HOW THE DATABASE FILE IS CHOSEN (important!):
// - Under tests (NODE_ENV=test): a ":memory:" database. It lives in
//   RAM only, is private to this process, and vanishes when the
//   process exits. This guarantees automated tests NEVER touch (or
//   wipe!) a real database file, no matter how they are run.
// - Anywhere else: the file named by the DB_PATH environment
//   variable, or "courses-api.sqlite3" in the project root if
//   DB_PATH is unset. This file is git-ignored - it is DATA, not
//   code, and everyone's data is their own.
//
// One deliberate simplification: SQL column names use the SAME
// spelling as the TypeScript properties ("studentId", not the SQL
// convention "student_id"). SQLite accepts either, and skipping the
// name mapping keeps the store functions tiny: a query's row comes
// back with exactly the keys the domain types expect.
//
// Note: Node prints an "ExperimentalWarning: SQLite" line on
// startup. It is harmless - the module works - and it disappears
// once Node stabilizes the API.

import { DatabaseSync } from "node:sqlite";

/**
 * The lazily-created singleton connection. `null` until the first
 * getDb() call - so merely importing this module opens nothing.
 */
let db: DatabaseSync | null = null;

/**
 * Returns the shared database connection, opening it and creating
 * the schema (tables) if this is the first call. Subsequent calls
 * return the same connection instantly - that is what "singleton"
 * means: exactly one database handle per process, shared by all.
 */
export function getDb(): DatabaseSync {
  if (db === null) {
    db = new DatabaseSync(databasePath());
    // Enforce FOREIGN KEY constraints (e.g. an enrollment pointing
    // at a studentId that does not exist is rejected by the database
    // itself). SQLite turns this check OFF by default, so it must be
    // switched on for every connection - here, once, forever.
    db.exec("PRAGMA foreign_keys = ON;");
    createTables(db);
  }
  return db;
}

/** Decides WHICH file to open, per the rules in the header comment. */
function databasePath(): string {
  if (process.env.NODE_ENV === "test") {
    return ":memory:";
  }
  return process.env.DB_PATH ?? "courses-api.sqlite3";
}

/**
 * The schema: what tables exist and which columns they have. Each
 * table mirrors one TypeScript interface from src/types.ts, column
 * for column. UUIDs and ISO timestamps are stored as TEXT (SQLite
 * has no date type - text ISO strings sort correctly, which is all
 * we need). "IF NOT EXISTS" makes this idempotent: running it on an
 * existing database changes nothing.
 */
function createTables(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS courses (
      id          TEXT PRIMARY KEY,
      title       TEXT NOT NULL,
      description TEXT NOT NULL,
      capacity    INTEGER NOT NULL CHECK (capacity > 0),
      status      TEXT NOT NULL CHECK (status IN ('draft', 'published')),
      createdAt   TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS students (
      id    TEXT PRIMARY KEY,
      name  TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS enrollments (
      id          TEXT PRIMARY KEY,
      studentId   TEXT NOT NULL REFERENCES students(id),
      courseId    TEXT NOT NULL REFERENCES courses(id),
      status      TEXT NOT NULL CHECK (status IN ('active', 'cancelled')),
      createdAt   TEXT NOT NULL,
      cancelledAt TEXT
    );

    CREATE TABLE IF NOT EXISTS users (
      id           TEXT PRIMARY KEY,
      name         TEXT NOT NULL,
      email        TEXT NOT NULL UNIQUE,
      passwordHash TEXT NOT NULL,
      role         TEXT NOT NULL CHECK (role IN ('admin', 'student')),
      createdAt    TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token     TEXT PRIMARY KEY,
      userId    TEXT NOT NULL REFERENCES users(id),
      createdAt TEXT NOT NULL
    );
  `);
}
