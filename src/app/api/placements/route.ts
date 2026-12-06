import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { COMPONENT_MAP } from "@/lib/catalog";

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const type = body?.type;
  if (typeof type !== "string") {
    return NextResponse.json({ error: "Unknown component" }, { status: 400 });
  }
  if (!COMPONENT_MAP[type]) {
    return NextResponse.json({ error: "Unknown component" }, { status: 400 });
  }
  const x = Number(body?.x);
  const y = Number(body?.y);
  const rot = Number(body?.rot ?? 0);
  const groupId = typeof body?.groupId === "string" ? body.groupId : null;
  // Optional stored footprint (resizable components — the Raised Bed
  // stamped at a size). Absent/null keeps the def's footprint.
  const w = body?.w == null ? null : Number(body.w);
  const d = body?.d == null ? null : Number(body.d);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(rot)) {
    return NextResponse.json({ error: "Bad position" }, { status: 400 });
  }
  if ((w != null && !Number.isFinite(w)) || (d != null && !Number.isFinite(d))) {
    return NextResponse.json({ error: "Bad size" }, { status: 400 });
  }
  const rows = await query<{ id: number }>(
    `INSERT INTO placements (user_id, type, x, y, rot, group_id, w, d)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [user.id, type, x, y, rot, groupId, w, d],
  );
  return NextResponse.json({ id: rows[0].id });
}
