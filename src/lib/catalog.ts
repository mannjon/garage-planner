// ---------------------------------------------------------------------------
// Shared data contract between the API routes and the client.
// Cloned from the Yard Planner's catalog module (same shape, same role):
// the placements API validates the `type` of a new placement against
// COMPONENT_MAP.
// The yard's plant/terrain/wire lists are gone: the component list is
// exactly Jonathan's seven garage pieces, nothing else.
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

export interface LayoutData {
  placements: Placement[];
  settings: Record<string, string>;
}

/** Component types the API accepts — exactly Jonathan's seven. */
export const COMPONENT_TYPES = [
  "Plastic Tower Shelf",
  "Metal Double Shelf",
  "Plastic Double Shelf",
  "Medium Black-and-Yellow Bin",
  "Large Black-and-Yellow Bin",
  "Stackable Angled Open Bin",
  "Workbench",
] as const;

export const COMPONENT_MAP: Record<string, { type: string }> =
  Object.fromEntries(COMPONENT_TYPES.map((type) => [type, { type }]));
