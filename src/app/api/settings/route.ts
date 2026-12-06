import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { query } from "@/lib/db";

export async function PUT(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const key = body?.key;
  const value = body?.value;
  if (typeof key !== "string" || typeof value !== "string" || key.length > 64) {
    return NextResponse.json({ error: "Bad setting" }, { status: 400 });
  }
  await query(
    `INSERT INTO settings (user_id, key, value) VALUES ($1,$2,$3)
     ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value`,
    [user.id, key, value],
  );
  return NextResponse.json({ ok: true });
}
