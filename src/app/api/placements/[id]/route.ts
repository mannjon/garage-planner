import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { query } from "@/lib/db";

// PATCH/DELETE one placement. The WHERE clause always includes user_id, so
// a placement belonging to another account simply does not exist here.
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const id = parseInt((await params).id, 10);
  if (!Number.isFinite(id)) {
    return NextResponse.json({ error: "Bad id" }, { status: 400 });
  }
  const body = await req.json().catch(() => null);
  const sets: string[] = [];
  const values: unknown[] = [];
  const push = (col: string, val: unknown) => {
    values.push(val);
    sets.push(`${col} = $${values.length}`);
  };
  if (Number.isFinite(Number(body?.x))) push("x", Number(body.x));
  if (Number.isFinite(Number(body?.y))) push("y", Number(body.y));
  if (Number.isFinite(Number(body?.rot))) push("rot", Number(body.rot));
  // Stored footprint (resizable components): an explicit null clears
  // it back to the def's footprint, a finite number sets it.
  if (body && "w" in body) {
    const wv = body.w == null ? null : Number(body.w);
    if (wv == null || Number.isFinite(wv)) push("w", wv);
  }
  if (body && "d" in body) {
    const dv = body.d == null ? null : Number(body.d);
    if (dv == null || Number.isFinite(dv)) push("d", dv);
  }
  if (body && "groupId" in body) {
    push("group_id", typeof body.groupId === "string" ? body.groupId : null);
  }
  if (sets.length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }
  values.push(id, user.id);
  await query(
    `UPDATE placements SET ${sets.join(", ")}
      WHERE id = $${values.length - 1} AND user_id = $${values.length}`,
    values,
  );
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const id = parseInt((await params).id, 10);
  if (!Number.isFinite(id)) {
    return NextResponse.json({ error: "Bad id" }, { status: 400 });
  }
  await query("DELETE FROM placements WHERE id = $1 AND user_id = $2", [
    id,
    user.id,
  ]);
  return NextResponse.json({ ok: true });
}
