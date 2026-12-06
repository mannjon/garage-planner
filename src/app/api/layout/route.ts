import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { query } from "@/lib/db";
import type { LayoutData } from "@/lib/catalog";

// GET the signed-in user's full layout. Every query is scoped to the
// session user — there is no way to read another account's layout.
// (Cloned from the Yard Planner's layout route, minus the yard's
// terrain and wire queries.)
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const [placements, settingsRows] = await Promise.all([
    query<{ id: number; type: string; x: number; y: number; rot: number; group_id: string | null; w: number | null; d: number | null }>(
      "SELECT id, type, x, y, rot, group_id, w, d FROM placements WHERE user_id = $1 ORDER BY id",
      [user.id],
    ),
    query<{ key: string; value: string }>(
      "SELECT key, value FROM settings WHERE user_id = $1",
      [user.id],
    ),
  ]);

  const settings: Record<string, string> = {};
  for (const r of settingsRows) settings[r.key] = r.value;

  const data: LayoutData = {
    placements: placements.map((p) => ({
      id: p.id,
      type: p.type,
      x: p.x,
      y: p.y,
      rot: p.rot,
      groupId: p.group_id,
      w: p.w,
      d: p.d,
    })),
    settings,
  };
  return NextResponse.json(data);
}
