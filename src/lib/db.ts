import { Pool } from "pg";

// ---------------------------------------------------------------------------
// Database access: plain `pg` Pool (no ORM). The schema is created with
// idempotent CREATE TABLE IF NOT EXISTS statements on first use, so a fresh
// Neon database needs no separate migration step at deploy time.
// DATABASE_URL is the only configuration (Neon-compatible Postgres).
// ---------------------------------------------------------------------------

let pool: Pool | null = null;
let schemaReady: Promise<void> | null = null;

export function getPool(): Pool {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    pool = new Pool({
      connectionString: url,
      // Neon requires TLS; local Postgres usually does not offer it.
      ssl: /localhost|127\.0\.0\.1/.test(url)
        ? undefined
        : { rejectUnauthorized: false },
      max: 5,
    });
  }
  return pool;
}

// The Garage Planner has no login and no accounts (Jonathan's order,
// 2026-12-06): there is exactly ONE layout, stored under this fixed
// owner key. No code reads or writes any users/sessions/login table.
export const OWNER_ID = 0;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS placements (
  id        SERIAL PRIMARY KEY,
  user_id   INTEGER NOT NULL DEFAULT 0,
  type      TEXT NOT NULL,
  x         DOUBLE PRECISION NOT NULL,
  y         DOUBLE PRECISION NOT NULL,
  rot       DOUBLE PRECISION NOT NULL DEFAULT 0,
  group_id  TEXT
);
CREATE INDEX IF NOT EXISTS placements_user_idx ON placements(user_id);

-- Resizable components (the Raised Bed) store their own footprint in
-- feet; NULL means "the catalog def's footprint", which is what every
-- pre-existing row means. Added as separate ALTERs so databases
-- created before the columns existed gain them idempotently.
ALTER TABLE placements ADD COLUMN IF NOT EXISTS w DOUBLE PRECISION;
ALTER TABLE placements ADD COLUMN IF NOT EXISTS d DOUBLE PRECISION;

-- Elevation (the 3D view's up/down axis, Jonathan's order
-- 2026-12-07): feet above the floor, 0 for every pre-existing row.
ALTER TABLE placements ADD COLUMN IF NOT EXISTS z DOUBLE PRECISION NOT NULL DEFAULT 0;

-- Group membership (stack/group, Jonathan's order 2026-12-10):
-- pieces sharing a group id move together; NULL = ungrouped, which
-- is what every pre-existing row means.
ALTER TABLE placements ADD COLUMN IF NOT EXISTS group_id TEXT;

-- Painted floor tiles (floor-tile editing transplanted from the Yard
-- Planner's terrain tiles): one row per non-default 1' tile; Epoxy is
-- the default floor and is never stored.
CREATE TABLE IF NOT EXISTS floor_tiles (
  id      SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL DEFAULT 0,
  x       INTEGER NOT NULL,
  y       INTEGER NOT NULL,
  type    TEXT NOT NULL,
  UNIQUE (user_id, x, y)
);

CREATE TABLE IF NOT EXISTS settings (
  user_id INTEGER NOT NULL DEFAULT 0,
  key     TEXT NOT NULL,
  value   TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);

-- No-login consolidation (2026-12-06): the first hosted build scoped
-- layouts per account, so on databases created by it the placements
-- and settings tables carry a foreign key to a users table and rows
-- sit under account ids. Detach both tables from users and fold every
-- legacy account's rows into the single shared layout (user_id = 0).
-- Idempotent: each statement is a no-op once applied, and on a fresh
-- database (new schema above) there is nothing to detach or fold.
ALTER TABLE placements DROP CONSTRAINT IF EXISTS placements_user_id_fkey;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS settings_user_id_fkey;
UPDATE placements SET user_id = 0 WHERE user_id <> 0;
DELETE FROM settings s
 WHERE s.user_id <> 0
   AND EXISTS (SELECT 1 FROM settings o
                WHERE o.user_id = 0 AND o.key = s.key);
UPDATE settings SET user_id = 0 WHERE user_id <> 0;
`;

/** Ensures the schema exists exactly once per process. */
export async function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = getPool().query(SCHEMA_SQL).then(() => undefined);
  }
  return schemaReady;
}

export async function query<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  await ensureSchema();
  const res = await getPool().query(text, params);
  return res.rows as T[];
}
