import { createHash, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { query } from "./db";

// ---------------------------------------------------------------------------
// Auth: email + 4-digit PIN (same model as Shokudex).
//  - PINs are stored ONLY as salted scrypt hashes. Plaintext PINs are never
//    stored, returned, or logged.
//  - Sessions are opaque random tokens; only their SHA-256 hash is stored.
//  - Login lockout: 5 failed attempts inside 15 minutes locks the account.
// ---------------------------------------------------------------------------

export const SESSION_COOKIE = "yp_session";
const SESSION_DAYS = 30;
const LOCKOUT_THRESHOLD = 5;
const LOCKOUT_MINUTES = 15;

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
    return null;
  return email;
}

export function normalizePin(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  return /^\d{4}$/.test(raw) ? raw : null;
}

// --- PIN hashing (scrypt, per-user random salt) ----------------------------

export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pin, salt, 32);
  return `scrypt:${salt.toString("hex")}:${hash.toString("hex")}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const salt = Buffer.from(parts[1], "hex");
  const expected = Buffer.from(parts[2], "hex");
  const actual = scryptSync(pin, salt, expected.length);
  return timingSafeEqual(actual, expected);
}

// --- Sessions ---------------------------------------------------------------

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId: number): Promise<string> {
  const token = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 3600 * 1000);
  await query(
    "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1,$2,$3)",
    [userId, hashToken(token), expires.toISOString()],
  );
  return token;
}

export async function setSessionCookie(token: string): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 3600,
    secure: process.env.NODE_ENV === "production",
  });
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await query("DELETE FROM sessions WHERE token_hash = $1", [
      hashToken(token),
    ]).catch(() => undefined);
  }
  jar.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

export interface SessionUser {
  id: number;
  email: string;
}

/** Returns the logged-in user for the current request, or null. */
export async function currentUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const rows = await query<{ id: number; email: string }>(
    `SELECT u.id, u.email FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  return rows[0] ?? null;
}

// --- Login lockout ------------------------------------------------------------

export async function isLockedOut(email: string): Promise<boolean> {
  const rows = await query<{ count: string }>(
    `SELECT count(*)::text AS count FROM login_attempts
      WHERE email = $1 AND success = false
        AND attempted_at > now() - ($2 || ' minutes')::interval`,
    [email, String(LOCKOUT_MINUTES)],
  );
  return parseInt(rows[0]?.count ?? "0", 10) >= LOCKOUT_THRESHOLD;
}

export async function recordAttempt(
  email: string,
  success: boolean,
): Promise<void> {
  await query("INSERT INTO login_attempts (email, success) VALUES ($1,$2)", [
    email,
    success,
  ]);
}
