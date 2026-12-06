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

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id          SERIAL PRIMARY KEY,
  email       TEXT NOT NULL UNIQUE,
  pin_hash    TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

CREATE TABLE IF NOT EXISTS login_attempts (
  id           SERIAL PRIMARY KEY,
  email        TEXT NOT NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  success      BOOLEAN NOT NULL
);
CREATE INDEX IF NOT EXISTS login_attempts_email_idx
  ON login_attempts(email, attempted_at);

CREATE TABLE IF NOT EXISTS placements (
  id        SERIAL PRIMARY KEY,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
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

CREATE TABLE IF NOT EXISTS settings (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key     TEXT NOT NULL,
  value   TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);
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
