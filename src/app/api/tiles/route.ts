import { NextResponse } from "next/server";
import { OWNER_ID, query } from "@/lib/db";
import { TILE_TYPES } from "@/lib/catalog";

// PUT a batch of floor-tile changes: [{x, y, type}] paints a tile;
// type null (or "Epoxy") erases it back to the default floor.
// Transplanted from the Yard Planner's terrain route, scoped to the
// garage's single shared layout (no login, fixed owner key).
export async function PUT(req: Request) {
  const body = await req.json().catch(() => null);
  const tiles: unknown[] = Array.isArray(body?.tiles) ? body.tiles : [];
  for (const raw of tiles) {
    const t = raw as { x?: unknown; y?: unknown; type?: unknown };
    const x = Math.round(Number(t.x));
    const y = Math.round(Number(t.y));
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    // 1' tiles inside the 20'-4" x 20'-7" room.
    if (x < 0 || x > 20 || y < 0 || y > 20) continue;
    if (
      t.type === null ||
      t.type === undefined ||
      t.type === "Epoxy" ||
      !(TILE_TYPES as readonly string[]).includes(t.type as string)
    ) {
      if (t.type !== null && t.type !== undefined && t.type !== "Epoxy")
        continue;
      await query(
        "DELETE FROM floor_tiles WHERE user_id = $1 AND x = $2 AND y = $3",
        [OWNER_ID, x, y],
      );
    } else {
      await query(
        `INSERT INTO floor_tiles (user_id, x, y, type) VALUES ($1,$2,$3,$4)
         ON CONFLICT (user_id, x, y) DO UPDATE SET type = EXCLUDED.type`,
        [OWNER_ID, x, y, t.type],
      );
    }
  }
  return NextResponse.json({ ok: true });
}
