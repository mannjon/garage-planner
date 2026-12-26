// ---------------------------------------------------------------------------
// Shared data contract between the API routes and the client.
// Cloned from the Yard Planner's catalog module (same shape, same role):
// the placements API validates the `type` of a new placement against
// COMPONENT_MAP.
// The yard's plant/terrain/wire lists are gone: the component list is
// exactly Jonathan's garage pieces (his seven, the 4-high and 5-high
// angled-bin stacks, and the six pieces from his 2026-12-24 photos),
// nothing else.
// ---------------------------------------------------------------------------

export interface Placement {
  id: number;
  type: string;
  x: number;
  y: number;
  /** Elevation above the floor in feet (the 3D view's up/down
      axis); 0 = sitting on the floor. */
  z: number;
  rot: number;
  groupId: string | null;
  /** Stored footprint (feet); null = the catalog def's footprint. */
  w: number | null;
  d: number | null;
}

/** A painted floor tile (the Yard Planner's terrain tile, transplanted
    for floor-tile editing): 1' tile coordinates, type as stored.
    Only non-default tiles are stored — Epoxy is the default floor and
    painting it erases the tile, so stored rows are Rubber Mat. */
export interface FloorTile {
  x: number;
  y: number;
  type: string;
}

export interface LayoutData {
  placements: Placement[];
  tiles: FloorTile[];
  settings: Record<string, string>;
}

/** Floor tile type names as stored through the tiles API ("Epoxy"
    erases back to the default floor). */
export const TILE_TYPES = ["Rubber Mat"] as const;

/** Component types the API accepts — exactly Jonathan's pieces. */
export const COMPONENT_TYPES = [
  "Plastic Tower Shelf",
  "Metal Double Shelf",
  "Plastic Double Shelf",
  "Medium Black-and-Yellow Bin",
  "Large Black-and-Yellow Bin",
  "Stackable Angled Open Bin",
  "Stackable Angled Open Bin ×4",
  "Stackable Angled Open Bin ×5",
  "Workbench",
  "2-Drawer Wooden Side Table",
  "Multi-Position Ladder",
  "Step Ladder",
  "Wooden Bench",
  "Closet Cubby",
  "Wooden Hook Rack",
] as const;

export const COMPONENT_MAP: Record<string, { type: string }> =
  Object.fromEntries(COMPONENT_TYPES.map((type) => [type, { type }]));
