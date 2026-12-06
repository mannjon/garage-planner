import { NextResponse } from "next/server";
import {
  createSession,
  isLockedOut,
  normalizeEmail,
  normalizePin,
  recordAttempt,
  setSessionCookie,
  verifyPin,
} from "@/lib/auth";
import { query } from "@/lib/db";

// Generic failure message: never reveals whether the email exists.
const FAIL = { error: "Email or PIN didn't match. Try again." };

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const email = normalizeEmail(body?.email);
  const pin = normalizePin(body?.pin);
  if (!email || !pin) {
    return NextResponse.json(FAIL, { status: 401 });
  }
  if (await isLockedOut(email)) {
    return NextResponse.json(
      { error: "Too many tries. Wait 15 minutes and try again." },
      { status: 429 },
    );
  }
  const rows = await query<{ id: number; pin_hash: string }>(
    "SELECT id, pin_hash FROM users WHERE email = $1",
    [email],
  );
  const user = rows[0];
  const ok = user ? verifyPin(pin, user.pin_hash) : false;
  await recordAttempt(email, ok);
  if (!user || !ok) {
    return NextResponse.json(FAIL, { status: 401 });
  }
  const token = await createSession(user.id);
  await setSessionCookie(token);
  return NextResponse.json({ email });
}
