// ---------------------------------------------------------------------------
// The garage component catalog — replaces the Yard Planner's plants.tsx
// in the same role: the defs the drawer renders, the plan draws, and
// the 3D view builds. The list is exactly Jonathan's pieces at his
// stated sizes (photo estimates, for him to correct) — his seven,
// the 4-high and 5-high angled-bin stacks, and the six pieces from
// his 2026-12-24 photos — nothing else.
// ---------------------------------------------------------------------------

export type ComponentKind =
  | "shelfPlastic"
  | "shelfMetal"
  | "bin"
  | "angledBin"
  | "workbench"
  | "drawerTable"
  | "ladderMulti"
  | "ladderStep"
  | "bench"
  | "closetCubby"
  | "hookRack"
  | "fallback";

export interface ComponentDef {
  type: string;
  /** Footprint width in feet (east-west). */
  w: number;
  /** Footprint depth in feet (north-south). */
  d: number;
  /** Height in feet. */
  h: number;
  kind: ComponentKind;
  /** For a pre-stacked piece: how many single bins tall it is.
      Absent = a single piece. */
  stackCount?: number;
  /** Plan fill / outline colors. */
  fill: string;
  ring: string;
  /** Dimension text for the drawer tile, as Jonathan stated the size. */
  dims: string;
}

const IN = 1 / 12;

export const COMPONENTS: ComponentDef[] = [
  {
    type: "Plastic Tower Shelf",
    w: 18 * IN,
    d: 14 * IN,
    h: 72 * IN,
    kind: "shelfPlastic",
    fill: "rgba(52,52,56,0.85)",
    ring: "#9a9aa0",
    dims: "18″ × 14″ · H 72″",
  },
  {
    type: "Metal Double Shelf",
    w: 48 * IN,
    d: 18 * IN,
    h: 72 * IN,
    kind: "shelfMetal",
    fill: "rgba(150,155,160,0.5)",
    ring: "#d7dade",
    dims: "48″ × 18″ · H 72″",
  },
  {
    type: "Plastic Double Shelf",
    w: 36 * IN,
    d: 18 * IN,
    h: 72 * IN,
    kind: "shelfPlastic",
    fill: "rgba(52,52,56,0.85)",
    ring: "#9a9aa0",
    dims: "36″ × 18″ · H 72″",
  },
  {
    type: "Medium Black-and-Yellow Bin",
    w: 27 * IN,
    d: 17 * IN,
    h: 13 * IN,
    kind: "bin",
    fill: "rgba(16,16,18,0.9)",
    ring: "#f2b705",
    dims: "27″ × 17″ · H 13″",
  },
  {
    type: "Large Black-and-Yellow Bin",
    w: 31 * IN,
    d: 21 * IN,
    h: 15 * IN,
    kind: "bin",
    fill: "rgba(16,16,18,0.9)",
    ring: "#f2b705",
    dims: "31″ × 21″ · H 15″",
  },
  {
    type: "Stackable Angled Open Bin",
    w: 16 * IN,
    d: 11 * IN,
    h: 14.4 * IN,
    kind: "angledBin",
    fill: "rgba(24,24,28,0.88)",
    ring: "#8f8f96",
    dims: "16″ × 11″ · H 14.4″",
  },
  {
    type: "Stackable Angled Open Bin ×4",
    w: 16 * IN,
    d: 11 * IN,
    h: 57.6 * IN,
    kind: "angledBin",
    stackCount: 4,
    fill: "rgba(24,24,28,0.88)",
    ring: "#8f8f96",
    dims: "16″ × 11″ · H 57.6″",
  },
  {
    type: "Stackable Angled Open Bin ×5",
    w: 16 * IN,
    d: 11 * IN,
    h: 72 * IN,
    kind: "angledBin",
    stackCount: 5,
    fill: "rgba(24,24,28,0.88)",
    ring: "#8f8f96",
    dims: "16″ × 11″ · H 72″",
  },
  {
    type: "Workbench",
    w: 60 * IN,
    d: 24 * IN,
    h: 36 * IN,
    kind: "workbench",
    fill: "rgba(150,104,56,0.7)",
    ring: "#d8b078",
    dims: "60″ × 24″ · H 36″",
  },
  {
    type: "2-Drawer Wooden Side Table",
    w: 24 * IN,
    d: 16 * IN,
    h: 24 * IN,
    kind: "drawerTable",
    fill: "rgba(166,116,64,0.8)",
    ring: "#e0bc85",
    dims: "24″ × 16″ · H 24″",
  },
  {
    type: "Multi-Position Ladder",
    w: 24 * IN,
    d: 12 * IN,
    h: 66 * IN,
    kind: "ladderMulti",
    fill: "rgba(190,195,200,0.55)",
    ring: "#e8ebee",
    dims: "24″ × 12″ · H 66″",
  },
  {
    type: "Step Ladder",
    w: 18 * IN,
    d: 24 * IN,
    h: 44 * IN,
    kind: "ladderStep",
    fill: "rgba(140,145,150,0.6)",
    ring: "#cfd3d8",
    dims: "18″ × 24″ · H 44″",
  },
  {
    type: "Wooden Bench",
    w: 42 * IN,
    d: 16 * IN,
    h: 36 * IN,
    kind: "bench",
    fill: "rgba(190,140,80,0.75)",
    ring: "#e8c898",
    dims: "42″ × 16″ · H 36″",
  },
  {
    type: "Closet Cubby",
    w: 24 * IN,
    d: 16 * IN,
    h: 72 * IN,
    kind: "closetCubby",
    fill: "rgba(240,240,242,0.85)",
    ring: "#b9bcc2",
    dims: "24″ × 16″ · H 72″",
  },
  {
    type: "Wooden Hook Rack",
    w: 36 * IN,
    d: 4 * IN,
    h: 6 * IN,
    kind: "hookRack",
    fill: "rgba(170,120,70,0.85)",
    ring: "#e0bc85",
    dims: "36″ × 4″ · H 6″",
  },
];

const BY_TYPE = new Map(COMPONENTS.map((c) => [c.type, c]));

/** The def for a placement type: a catalog piece, else a plain
    fallback box (the API only accepts the catalog types, so the
    fallback should never be seen). */
export function componentByType(type: string): ComponentDef {
  return (
    BY_TYPE.get(type) ?? {
      type,
      w: 2,
      d: 2,
      h: 3,
      kind: "fallback" as const,
      fill: "rgba(90,90,96,0.55)",
      ring: "#c9c2ae",
      dims: "",
    }
  );
}

// ---------------------------------------------------------------------------
// Front-face glyphs, drawn in a 24×24 box — the role PlantGlyph plays
// in the Yard Planner: the same drawing serves the drawer tile and
// the placed piece's plan marker. Stroke color comes from the caller
// (currentColor via the `color` prop pattern the yard uses); the bin
// lid keeps its fixed yellow.
// ---------------------------------------------------------------------------

export function ComponentGlyph({
  kind,
  strokeWidth = 1.5,
  stackCount,
}: {
  kind: ComponentKind;
  strokeWidth?: number;
  /** Pre-stacked piece: draw the front repeated this many times. */
  stackCount?: number;
}) {
  const sw = strokeWidth;
  switch (kind) {
    case "shelfPlastic":
      return (
        <g fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round">
          <path d="M5 3v18M19 3v18" />
          <path d="M4 5h16M4 10h16M4 15h16M4 20h16" strokeWidth={sw + 0.7} />
        </g>
      );
    case "shelfMetal":
      return (
        <g fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round">
          <path d="M5 3v18M19 3v18" />
          <path d="M4 5h16M4 10h16M4 15h16M4 20h16" strokeWidth={sw * 0.7} />
          <path d="M5 5l14 5M19 5L5 10M5 15l14 5M19 15L5 20" strokeWidth={sw * 0.55} opacity={0.75} />
        </g>
      );
    case "bin":
      return (
        <g fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="4.5" width="16" height="3" fill="#f2b705" stroke="none" />
          <path d="M5.5 8.5 L7 20 h10 L18.5 8.5" />
          <path d="M9 8.5v3M15 8.5v3" strokeWidth={sw * 0.8} />
        </g>
      );
    case "angledBin": {
      if (stackCount && stackCount > 1) {
        // The single bin's front profile repeated per level, so the
        // tile reads as a stack of bins.
        const lh = 20 / stackCount;
        return (
          <g fill="none" stroke="currentColor" strokeWidth={sw * 0.85} strokeLinecap="round" strokeLinejoin="round">
            {Array.from({ length: stackCount }, (_, i) => {
              const t = 2 + i * lh;
              const b = t + lh;
              return (
                <g key={i}>
                  <path d={`M5 ${t}v${lh}h14v${-lh * 0.56}`} />
                  <path d={`M5 ${t + lh * 0.31} L19 ${t + lh * 0.59}`} />
                  <path d={`M5 ${b}h14`} strokeWidth={sw} />
                </g>
              );
            })}
          </g>
        );
      }
      return (
        <g fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 4v16h14v-9" />
          <path d="M5 9 L19 13.5" />
          <path d="M5 20h14" strokeWidth={sw + 0.5} />
        </g>
      );
    }
    case "workbench":
      return (
        <g fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 6h18" strokeWidth={sw + 0.8} />
          <path d="M5 6v14M19 6v14" />
          <rect x="9" y="8" width="6" height="3.5" />
          <path d="M5 16.5h14" strokeWidth={sw * 0.8} />
        </g>
      );
    case "drawerTable":
      return (
        <g fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 4.5h17" strokeWidth={sw + 0.8} />
          <rect x="4.5" y="5.5" width="15" height="14" />
          <path d="M4.5 12.5h15" />
          <path d="M9.5 8.2h5M9.5 15.7h5" strokeWidth={sw + 0.5} />
        </g>
      );
    case "ladderMulti":
      return (
        <g fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 3v18M17 3v18" strokeWidth={sw + 0.4} />
          <path d="M7 6.5h10M7 10h10M7 13.5h10M7 17h10" strokeWidth={sw * 0.85} />
          <circle cx="7" cy="3.4" r="1.3" fill="#c63a2e" stroke="none" />
          <circle cx="17" cy="3.4" r="1.3" fill="#c63a2e" stroke="none" />
        </g>
      );
    case "ladderStep":
      return (
        <g fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <path d="M8.5 6.5a3.5 3.5 0 0 1 7 0" />
          <path d="M8.5 6.5L5.5 21M15.5 6.5L18.5 21" strokeWidth={sw + 0.3} />
          <path d="M7.3 11h9.4M6.5 15h11M5.8 19h12.4" strokeWidth={sw + 0.6} />
        </g>
      );
    case "bench":
      return (
        <g fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 13V6.5a2.7 2.7 0 0 1 5.3 0a2.7 2.7 0 0 1 5.4 0a2.7 2.7 0 0 1 5.3 0V13" />
          <path d="M3 14.5h18" strokeWidth={sw + 0.8} />
          <path d="M4.5 14.5v6M19.5 14.5v6M4.5 18.5h15" strokeWidth={sw * 0.85} />
        </g>
      );
    case "closetCubby":
      return (
        <g fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <rect x="5" y="2.5" width="14" height="19" />
          <path d="M6.5 6h11" strokeWidth={sw + 0.3} />
          <path d="M9 6v1.6M12 6v1.6M15 6v1.6" strokeWidth={sw * 0.8} />
          <path d="M5 12.5h14M5 16.5h14" />
        </g>
      );
    case "hookRack":
      return (
        <g fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <rect x="2.5" y="8.5" width="19" height="3" />
          <path d="M4.2 11.5v3a1.2 1.2 0 0 0 2.4 0M7.7 11.5v3a1.2 1.2 0 0 0 2.4 0M11.2 11.5v3a1.2 1.2 0 0 0 2.4 0M14.7 11.5v3a1.2 1.2 0 0 0 2.4 0M18.2 11.5v3a1.2 1.2 0 0 0 2.4 0" strokeWidth={sw * 0.9} />
        </g>
      );
    default:
      return (
        <g fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round">
          <rect x="5" y="5" width="14" height="14" strokeDasharray="2.5 2" />
          <path d="M12 9v6M9 12h6" />
        </g>
      );
  }
}

/** The tile-sized icon (the PlantIcon role): an svg wrapper around
    the glyph. */
export function ComponentIcon({
  kind,
  size = 30,
  color = "#f2ecd9",
  strokeWidth = 1.5,
  stackCount,
}: {
  kind: ComponentKind;
  size?: number;
  color?: string;
  strokeWidth?: number;
  stackCount?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={{ color, display: "block" }}
      aria-hidden="true"
    >
      <ComponentGlyph kind={kind} strokeWidth={strokeWidth} stackCount={stackCount} />
    </svg>
  );
}
