import { NextResponse } from "next/server";
import {
  createSession,
  hashPin,
  normalizeEmail,
  normalizePin,
  setSessionCookie,
} from "@/lib/auth";
import { query } from "@/lib/db";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const email = normalizeEmail(body?.email);
  const pin = normalizePin(body?.pin);
  if (!email || !pin) {
    return NextResponse.json(
      { error: "Enter a valid email and a 4-digit PIN." },
      { status: 400 },
    );
  }
  const existing = await query("SELECT id FROM users WHERE email = $1", [
    email,
  ]);
  if (existing.length > 0) {
    return NextResponse.json(
      { error: "An account with that email already exists. Log in instead." },
      { status: 409 },
    );
  }
  const rows = await query<{ id: number }>(
    "INSERT INTO users (email, pin_hash) VALUES ($1,$2) RETURNING id",
    [email, hashPin(pin)],
  );
  const token = await createSession(rows[0].id);
  await setSessionCookie(token);
  return NextResponse.json({ email });
}
