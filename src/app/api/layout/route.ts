import { NextResponse } from "next/server";
import { OWNER_ID, query } from "@/lib/db";
import type { LayoutData } from "@/lib/catalog";

// GET the single shared layout. The Garage Planner has no accounts
// (Jonathan's order, 2026-12-06): every placement and setting lives
// under the one fixed owner key.
// (Cloned from the Yard Planner's layout route, minus the yard's
// wire queries; the terrain query is back as floor tiles.)
export async function GET() {
  const [placements, tiles, settingsRows] = await Promise.all([
    query<{ id: number; type: string; x: number; y: number; z: number | null; rot: number; group_id: string | null; w: number | null; d: number | null }>(
      "SELECT id, type, x, y, rot, group_id, w, d, z FROM placements WHERE user_id = $1 ORDER BY id",
      [OWNER_ID],
    ),
    query<{ x: number; y: number; type: string }>(
      "SELECT x, y, type FROM floor_tiles WHERE user_id = $1 ORDER BY y, x",
      [OWNER_ID],
    ),
    query<{ key: string; value: string }>(
      "SELECT key, value FROM settings WHERE user_id = $1",
      [OWNER_ID],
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
      z: p.z ?? 0,
      rot: p.rot,
      groupId: p.group_id,
      w: p.w,
      d: p.d,
    })),
    tiles: tiles.map((t) => ({ x: t.x, y: t.y, type: t.type })),
    settings,
  };
  return NextResponse.json(data);
}
