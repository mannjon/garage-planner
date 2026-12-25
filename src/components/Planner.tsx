"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  COMPONENTS,
  ComponentGlyph,
  ComponentIcon,
  componentByType,
  type ComponentDef,
} from "./components";
import { Garage3D } from "./Garage3D";
import { EPOXY_TEXTURE_URI } from "../lib/epoxy";

// ---------------------------------------------------------------------------
// REST data layer. This planner is the hosted Yard Planner's planner
// cloned and re-contented for the garage (Jonathan's order, 2026-12-05:
// use the code from the working garden planner app — clone the repo,
// remove its components, replace with the relevant ones). Every
// planner behavior below is the Yard Planner's, unchanged in kind:
// only persistence differs from the original Space builds, and it
// follows the cloned app's pattern — load /api/layout once,
// placements POST/PATCH/DELETE (creates carry a temporary negative
// id that is swapped for the server id when the POST returns).
// There is one shared layout (no accounts, no sign-in): the API
// serves the single owner layout to everyone who opens the app.
// ---------------------------------------------------------------------------

/** A placement in the planner's own terms (the cloned app's shape). */
interface PlacementRow {
  id: number;
  plantType: string;
  x: number;
  y: number;
  /** Elevation above the floor in feet (3D up/down axis); 0 = floor. */
  z: number;
  rot: number;
  /** Shared group id (stack/group); null = ungrouped. */
  groupId: string | null;
  /** Stored footprint in feet; null = the def's footprint. The
      garage has no resizable pieces, so this stays null in play. */
  w: number | null;
  d: number | null;
}

interface GarageState {
  placements: PlacementRow[];
}

interface LayoutResponse {
  placements: Array<{
    id: number;
    type: string;
    x: number;
    y: number;
    z: number;
    rot: number;
    groupId: string | null;
    w: number | null;
    d: number | null;
  }>;
  settings: Record<string, string>;
}

async function fetchLayout(): Promise<GarageState> {
  const r = await fetch("/api/layout");
  if (!r.ok) throw new Error(`Couldn’t load the garage plan (${r.status}).`);
  const data = (await r.json()) as LayoutResponse;
  return {
    placements: data.placements.map((p) => ({
      id: p.id,
      plantType: p.type,
      x: p.x,
      y: p.y,
      z: p.z ?? 0,
      rot: p.rot,
      groupId: p.groupId ?? null,
      w: p.w ?? null,
      d: p.d ?? null,
    })),
  };
}

// ---------------------------------------------------------------------------
// Garage geometry (feet). Origin at the garage-door / house-wall
// corner: x = east from the house wall toward the window wall,
// y = north from the garage door toward the back wall. The room is
// 20'-4" × 20'-7" (Murphy Baldwin "D" first-floor drawing, Jonathan's
// locked dimensions): 244" parallel to the garage door, 247" deep.
// ---------------------------------------------------------------------------
const WORLD_W = 244 / 12;
const WORLD_H = 247 / 12;
const CX = WORLD_W / 2;
const CY = WORLD_H / 2;
const HEADER_H = 40;

interface View {
  scale: number; // screen px per foot
  tx: number;
  ty: number;
  rot: number; // degrees clockwise, continuous (two-finger twist)
  fit: number; // fit-to-window scale, the zoom range reference
}

function rotPt(u: number, v: number, rot: number): [number, number] {
  const dx = u - CX;
  const dy = v - CY;
  const rad = (rot * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [CX + dx * c - dy * s, CY + dx * s + dy * c];
}

/** Rotated bounds of the (padded) room rect in plan coordinates. */
function rotatedBounds(rot: number): {
  minU: number;
  maxU: number;
  minV: number;
  maxV: number;
} {
  const pad = 2;
  const corners: Array<[number, number]> = [
    [-pad, -pad],
    [WORLD_W + pad, -pad],
    [-pad, WORLD_H + pad],
    [WORLD_W + pad, WORLD_H + pad],
  ];
  let minU = Infinity,
    maxU = -Infinity,
    minV = Infinity,
    maxV = -Infinity;
  for (const [u, v] of corners) {
    const [ru, rv] = rotPt(u, v, rot);
    minU = Math.min(minU, ru);
    maxU = Math.max(maxU, ru);
    minV = Math.min(minV, rv);
    maxV = Math.max(maxV, rv);
  }
  return { minU, maxU, minV, maxV };
}

function fitView(w: number, h: number, rot: number): View {
  const b = rotatedBounds(rot);
  const scale =
    Math.min(w / (b.maxU - b.minU), h / (b.maxV - b.minV)) * 0.98;
  return {
    scale,
    fit: scale,
    rot,
    tx: w / 2 - ((b.minU + b.maxU) / 2) * scale,
    ty: h / 2 - ((b.minV + b.maxV) / 2) * scale,
  };
}

function clampView(view: View, w: number, h: number): View {
  const b = rotatedBounds(view.rot);
  const margin = 70;
  let { tx, ty } = view;
  const left = tx + b.minU * view.scale;
  const right = tx + b.maxU * view.scale;
  const top = ty + b.minV * view.scale;
  const bottom = ty + b.maxV * view.scale;
  if (right < margin) tx += margin - right;
  if (left > w - margin) tx -= left - (w - margin);
  if (bottom < margin) ty += margin - bottom;
  if (top > h - margin) ty -= top - (h - margin);
  return { ...view, tx, ty };
}

function invertView(view: View, sx: number, sy: number): [number, number] {
  const ru = (sx - view.tx) / view.scale;
  const rv = (sy - view.ty) / view.scale;
  return rotPt(ru, rv, -view.rot);
}

/** Rotate the view by deltaDeg around the screen point (sx, sy), keeping
    the world point under that screen point glued to it. */
function rotateAt(view: View, sx: number, sy: number, deltaDeg: number): View {
  const [u, v] = invertView(view, sx, sy);
  const rot = (((view.rot + deltaDeg) % 360) + 360) % 360;
  const [ru, rv] = rotPt(u, v, rot);
  return { ...view, rot, tx: sx - ru * view.scale, ty: sy - rv * view.scale };
}

function zoomAt(view: View, sx: number, sy: number, factor: number): View {
  const [u, v] = invertView(view, sx, sy);
  const scale = Math.min(
    view.fit * 100,
    Math.max(view.fit * 0.25, view.scale * factor),
  );
  const [ru, rv] = rotPt(u, v, view.rot);
  return { ...view, scale, tx: sx - ru * scale, ty: sy - rv * scale };
}

function snapHalf(n: number): number {
  return Math.round(n * 2) / 2;
}

/** Wall-flush settle (Jonathan's order, 2026-12-07): after the
    half-foot center snap, if a piece's rotated footprint edge sits
    within half a foot of a wall — a small gap OR a small overlap —
    pull the center so the edge lands exactly flush with that wall.
    Applied at every settle point so placement, drag, and copy all
    settle identically. */
function flushToWalls(
  cx: number,
  cy: number,
  w: number,
  d: number,
  rotDeg: number,
): [number, number] {
  const rad = (rotDeg * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  const hx = (w * c + d * s) / 2;
  const hy = (w * s + d * c) / 2;
  let x = cx;
  let y = cy;
  if (Math.abs(cx - hx) <= 0.5) x = hx;
  else if (Math.abs(WORLD_W - (cx + hx)) <= 0.5) x = WORLD_W - hx;
  if (Math.abs(cy - hy) <= 0.5) y = hy;
  else if (Math.abs(WORLD_H - (cy + hy)) <= 0.5) y = WORLD_H - hy;
  return [x, y];
}

/** Normalize a rotation to [0, 360). */
function normRot(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Snap a rotation to the nearest 15° increment (Jonathan's explicit
    order for this app, 2026-12-05 — the cloned code's own snap). */
function snap15(deg: number): number {
  return normRot(Math.round(deg / 15) * 15);
}

/** The room is a rectangle: inside is a bounds check. */
function inRoom(x: number, y: number): boolean {
  return x >= 0 && x <= WORLD_W && y >= 0 && y <= WORLD_H;
}

// Grid path builders (plan coordinates: u = feet east, v = feet south).
function gridPath(step: number): string {
  let d = "";
  for (let x = 0; x <= WORLD_W + 1e-9; x += step) d += `M${x} 0V${WORLD_H}`;
  for (let y = 0; y <= WORLD_H + 1e-9; y += step) d += `M0 ${y}H${WORLD_W}`;
  return d;
}

const GRID_MINOR = gridPath(1);
const GRID_HALF = gridPath(0.5);

// ---------------------------------------------------------------------------
// Fixed garage context — never draggable, drawn from Jonathan's
// settled layout (positions along the house wall from his photos;
// sizes are photo estimates). Coordinates in feet: x = depth from
// the house wall, y = distance along the wall from the garage-door
// end. The house wall is x = 0; the back wall is y = WORLD_H.
// ---------------------------------------------------------------------------

/** House-wall fixtures in order from the garage-door end. */
const FIXTURES = {
  /** Water heater on its raised platform, at the garage-door corner. */
  platform: { x: 0, y: 0, w: 2.3, d: 2.3 },
  waterHeater: { cx: 1.15, cy: 1.15, r: 0.95 },
  /** Stainless side-by-side fridge. */
  fridge: { x: 0, y: 2.3, w: 2.5, d: 3.0 },
  /** White utility sink. */
  sink: { x: 0, y: 5.3, w: 2.0, d: 2.0 },
  /** White chest freezer, under the two gray electrical panels. */
  freezer: { x: 0, y: 7.3, w: 2.2, d: 3.2 },
  /** Shoe rack (fixed context from his photos). */
  shoeRack: { x: 0, y: 10.5, w: 1.2, d: 2.5 },
} as const;

/** Entry door: 3' leaf on the house wall at the back corner, hinged
    at the back wall, swinging into the room. */
const ENTRY_DOOR = { hingeY: WORLD_H, leaf: 3 };

/** Windows on the window wall (x = WORLD_W): the larger nearer the
    garage-door end, the smaller nearer the back wall. y ranges. */
const WINDOWS = [
  { y0: 3, y1: 8 },
  { y0: 14, y1: 17 },
] as const;

/** Garage door on the bottom wall: 16' wide, centered. */
const GARAGE_DOOR = { x0: (WORLD_W - 16) / 2, x1: (WORLD_W + 16) / 2 };

/** Outlets — exactly 5, always shown, ⚡ on the wall: back wall 2,
    window wall 1 (between the windows), house wall 2 (at the fridge
    and freezer — their plugs). None on the garage-door wall. */
const OUTLETS: Array<{ x: number; y: number }> = [
  { x: 6, y: WORLD_H },
  { x: 13.5, y: WORLD_H },
  { x: WORLD_W, y: 10.3 },
  { x: 0, y: 4.0 },
  { x: 0, y: 8.6 },
];

// ---------------------------------------------------------------------------

interface Transform {
  x: number;
  y: number;
  rot: number;
}

// ---------------------------------------------------------------------------
// Top view gesture layer — the cloned app's session machine, verbatim
// in structure (the Yard Planner's Planner.tsx carries the full
// contract comments; the law is Jonathan's and identical here):
//
//   pointers — every pointer currently down on the canvas, by id.
//   mode — "idle" / "one" (pan, focused-piece drag, or a press on an
//     unfocused piece) / "two" (pinch zoom + twist; the ONLY mode
//     whose move handler can change any rotation) / "inert" (the
//     leftover finger of a finished two-pointer gesture — dead until
//     it lifts).
//   PINCH ZOOM IS UNCONDITIONAL in every state. PAN IS ONLY EVER ONE
//   FINGER. The twist rotates the FOCUSED component in 15° snaps
//   whenever one is focused — the fingers do not need to touch the
//   piece; with nothing focused, the twist rotates the view.
//   FOCUS IS A REAL, PERSISTENT SELECTION: a tap on a piece focuses
//   it, a tap or drag on empty floor deselects (the deselect lands
//   when the gesture finishes, so the focus survives long enough
//   for a second finger to claim the twist). ONLY the focused
//   component can be moved or rotated. Placing a piece never
//   focuses it. The yard's paint / wire / bed-resize / ring-resize /
//   group-highlight gesture kinds are yard content and are not here.
// ---------------------------------------------------------------------------

interface TrackedPointer {
  x: number;
  y: number;
}

type OneGesture =
  | {
      kind: "pan";
      id: number;
      startX: number;
      startY: number;
      lastX: number;
      lastY: number;
      moved: boolean;
    }
  | {
      kind: "plant";
      id: number;
      plantId: number;
      /** The dragged piece (the garage has no groups, so exactly
          one), with its position captured at drag start. */
      members: Array<{ id: number; x: number; y: number; rot: number }>;
      grabDX: number;
      grabDY: number;
      startX: number;
      startY: number;
      moved: boolean;
      /** True when this press is the THIRD tap of a triple-tap
          sequence on the piece: the gesture is a COPY drag from
          the moment it begins — a copy of the piece spawns at
          pointerdown and the drag moves it, while the original
          stays exactly where it was. */
      copying: boolean;
      /** This press's number in the current tap sequence on the
          piece (1-based), recorded if the press completes as a
          tap. Meaningless once copying is true. */
      tapIndex: number;
      /** The copy spawned by a copy drag (placeAt's returned id),
          or null until the trigger spawns it. */
      copyId: number | null;
      /** Placement ids that existed when the copy spawned. addMutation
          swaps the copy's optimistic temp id for the server id when
          its POST lands — possibly mid-drag — so the copy's current
          row is re-resolved as the one new row not in this set. */
      knownIds: Set<number> | null;
      /** The placements state captured just BEFORE the copy
          spawned, held in the gesture: it becomes a history entry
          only if the copy's drop settles as a kept copy; a
          cancelled copy (no-drag lift, second-finger abandon)
          pushes nothing. */
      preCopySnapshot: PlacementRow[] | null;
      /** True once a press-and-hold on this piece fired the
          stack/group panel: the gesture is consumed — release
          leaves the panel open, dragging does nothing. */
      panelHeld: boolean;
    }
  | {
      kind: "press";
      id: number;
      plantId: number;
      /** A press on an UNFOCUSED component: resolves into a TAP that
          focuses it, or a PAN once the finger travels — or, if it is
          the third tap of a triple-tap sequence on the piece, a COPY
          drag of the piece from the moment it begins. */
      startX: number;
      startY: number;
      lastX: number;
      lastY: number;
      moved: boolean;
      /** True when this press is the THIRD tap of a triple-tap
          sequence on the piece: the gesture is a COPY drag — it can
          no longer resolve as a tap-to-focus or a pan; movement
          from here drags out a copy of the piece. */
      copying: boolean;
      /** This press's number in the current tap sequence on the
          piece (1-based), recorded if the press completes as a
          tap. Meaningless once copying is true. */
      tapIndex: number;
      /** The copy spawned by a copy drag (placeAt's returned id),
          or null until the trigger spawns it. */
      copyId: number | null;
      /** Placement ids that existed when the copy spawned (see the
          plant variant: the copy's row is re-resolved against this
          set when its temp id is swapped for the server id). */
      knownIds: Set<number> | null;
      /** Grab offsets for the copy drag, computed as a plant drag on
          this piece computes them (pointer world position minus the
          piece's position) at the moment the copy spawns. */
      grabDX: number;
      grabDY: number;
      /** The pre-spawn placements snapshot (see the plant variant). */
      preCopySnapshot: PlacementRow[] | null;
      /** True once a press-and-hold fired the stack/group panel
          (see the plant variant). */
      panelHeld: boolean;
    };

interface TwoGesture {
  dist: number;
  angle: number;
  cx: number;
  cy: number;
  /** The gesture's START midpoint: pinch zoom and twist anchor here
      and only here — pan is only ever one finger, so the fingers'
      later midpoint drift never translates the view. */
  startCx: number;
  startCy: number;
  /** Component-rotation session, present whenever a component is
      FOCUSED as this gesture begins — the target is the focus, not
      the fingers. Null = the twist rotates the view. */
  comp: {
    members: Array<{ id: number; x: number; y: number; rot: number }>;
    pivotX: number;
    pivotY: number;
    accumDeg: number;
  } | null;
}

interface PointerSession {
  pointers: Map<number, TrackedPointer>;
  mode: "idle" | "one" | "two" | "inert";
  one: OneGesture | null;
  two: TwoGesture | null;
  /** A click-off deselect that is only PENDING while its gesture is
      in flight (see the gesture-layer contract above). */
  deselectPending: boolean;
}

export default function Planner() {
  // Data: the REST state above. `state` mirrors the server's layout
  // plus optimistic edits; mutations patch it locally and reconcile
  // against the API in the background (the cloned app's pattern).
  const [state, setState] = useState<GarageState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const refetch = useCallback(() => {
    fetchLayout()
      .then((s) => {
        setState(s);
        setLoadFailed(false);
      })
      .catch(() => setLoadFailed(true));
  }, []);
  useEffect(() => {
    refetch();
  }, [refetch]);
  const data: GarageState = state ?? { placements: [] };
  const isPending = state === null && !loadFailed;
  const isError = loadFailed;

  const defOf = useCallback((type: string) => componentByType(type), []);

  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [viewMode, setViewMode] = useState<"top" | "3d">("top");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [live, setLive] = useState<Map<number, Transform>>(new Map());
  const [gesturing, setGesturing] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  /** Which drawer section is open — the garage has a single
      "Components" section and it starts OPEN, so the tiles are
      visible as soon as the drawer opens. */
  const [openCategory, setOpenCategory] = useState<string | null>(
    "Components",
  );
  /** Bumped by the header's Reset view button while the 3D view is
      up: Garage3D watches it and restores its camera framing. */
  const [camResetNonce, setCamResetNonce] = useState(0);
  /** Grid toggle (Jonathan's garage spec): 1' lines toggle; the
      thinner half-foot lines appear only when zoomed in. */
  const [gridOn, setGridOn] = useState(true);
  /** The drawer's live drag offset in px (the yard's thumb-follow
      drawer: null = settled). */
  const [drawerDrag, setDrawerDrag] = useState<number | null>(null);
  const drawerOpenRef = useRef(false);
  useEffect(() => {
    drawerOpenRef.current = drawerOpen;
  }, [drawerOpen]);
  const [saveError, setSaveError] = useState<string | null>(null);
  // ---- press-and-hold stack/group panel (Jonathan's order,
  // 2026-12-10) --------------------------------------------------
  // Holding a placed piece (350 ms, still) pops it, buzzes, and
  // springs a two-icon panel (Stack / Group-or-Ungroup) in above
  // it. Choosing one arms a tap mode: stack waits for a tap on a
  // base piece; group toggles membership per tap until a tap on
  // empty space finishes. The armed mode lives in a ref (gesture
  // handlers read it mid-flight) with a tick state to re-render
  // the member highlights.
  const [panel, setPanelState] = useState<{
    pieceId: number;
    x: number;
    y: number;
  } | null>(null);
  const panelRef = useRef<{ pieceId: number; x: number; y: number } | null>(
    null,
  );
  const setPanel = useCallback(
    (next: { pieceId: number; x: number; y: number } | null) => {
      panelRef.current = next;
      setPanelState(next);
    },
    [],
  );
  type ArmedMode =
    | { mode: "stack"; pieceId: number }
    | {
        mode: "group";
        anchorId: number;
        members: number[];
        initial: number[];
      };
  const armedRef = useRef<ArmedMode | null>(null);
  const [, setArmedTick] = useState(0);
  const setArmed = useCallback((next: ArmedMode | null) => {
    armedRef.current = next;
    setArmedTick((t) => t + 1);
  }, []);
  /** The piece that just popped from a hold firing (brief scale). */
  const [popId, setPopId] = useState<number | null>(null);
  const viewRef = useRef<View | null>(null);
  const sizeRef = useRef<{ w: number; h: number } | null>(null);
  const selectedRef = useRef<number | null>(null);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  useEffect(() => {
    sizeRef.current = size;
  }, [size]);
  useEffect(() => {
    selectedRef.current = selectedId;
  }, [selectedId]);
  /** Latest layout rows, readable from gesture handlers. */
  const dataRef = useRef<GarageState>(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  // ---- save-failure surface -------------------------------------
  // A failed REST mutation no longer fails silently: a small banner
  // shows until the next save succeeds (the cloned app's behavior).
  const flashSaveError = useCallback(() => {
    setSaveError("Couldn’t save — check your connection.");
  }, []);
  useEffect(() => {
    if (!saveError) return;
    const t = setTimeout(() => setSaveError(null), 6000);
    return () => clearTimeout(t);
  }, [saveError]);

  // ---- undo / redo history ---------------------------------------
  // Snapshots of the whole placements state, taken BEFORE a
  // committed change is applied (one per user-level action, pushed
  // at the mutation sites below). In-session only: nothing is
  // persisted and there is no schema or route for history. The
  // stacks live in React state so the header Undo/Redo buttons
  // enable and dim off their lengths; refs mirror them so the
  // gesture callbacks always read the current stacks.
  const [undoStack, setUndoStack] = useState<PlacementRow[][]>([]);
  const [redoStack, setRedoStack] = useState<PlacementRow[][]>([]);
  const undoStackRef = useRef<PlacementRow[][]>([]);
  const redoStackRef = useRef<PlacementRow[][]>([]);

  /** A deep copy of the placements state as it stands right now. */
  const snapshotPlacements = useCallback(
    (): PlacementRow[] => dataRef.current.placements.map((p) => ({ ...p })),
    [],
  );

  /** Push a pre-change snapshot onto the undo stack. Every push
      clears the redo stack: a new committed change forks history. */
  const pushHistory = useCallback((snap: PlacementRow[]) => {
    undoStackRef.current = [...undoStackRef.current, snap];
    redoStackRef.current = [];
    setUndoStack(undoStackRef.current);
    setRedoStack([]);
  }, []);

  // ---- mutations (the cloned app's optimistic REST pattern) -----

  const tempIdRef = useRef(-1);
  const addMutation = useCallback(
    (row: Omit<PlacementRow, "id">) => {
      const tempId = tempIdRef.current--;
      setState((s) =>
        s
          ? { ...s, placements: [...s.placements, { ...row, id: tempId }] }
          : s,
      );
      fetch("/api/placements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: row.plantType,
          x: row.x,
          y: row.y,
          z: row.z,
          rot: row.rot,
          groupId: row.groupId,
          w: row.w,
          d: row.d,
        }),
      })
        .then(async (r) => {
          if (!r.ok) throw new Error("save failed");
          const { id } = (await r.json()) as { id: number };
          setState((s) =>
            s
              ? {
                  ...s,
                  placements: s.placements.map((p) =>
                    p.id === tempId ? { ...p, id } : p,
                  ),
                }
              : s,
          );
          setSaveError(null);
        })
        .catch(() => {
          setState((s) =>
            s
              ? {
                  ...s,
                  placements: s.placements.filter((p) => p.id !== tempId),
                }
              : s,
          );
          flashSaveError();
        });
      return tempId;
    },
    [flashSaveError],
  );

  const patchPlacement = useCallback(
    (id: number, body: Record<string, unknown>) => {
      fetch(`/api/placements/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
        .then((r) => {
          if (!r.ok) throw new Error("save failed");
          setSaveError(null);
        })
        .catch(flashSaveError);
    },
    [flashSaveError],
  );

  const moveMutation = useCallback(
    (id: number, x: number, y: number, rot: number) => {
      setState((s) =>
        s
          ? {
              ...s,
              placements: s.placements.map((p) =>
                p.id === id ? { ...p, x, y, rot } : p,
              ),
            }
          : s,
      );
      patchPlacement(id, { x, y, rot });
    },
    [patchPlacement],
  );

  /** A 3D axis-move drop (Jonathan's 3D click-cycle order,
      2026-12-07): position plus elevation, rotation untouched. */
  const move3DMutation = useCallback(
    (id: number, x: number, y: number, z: number) => {
      // One history entry per committed axis-move drag, holding
      // the pre-move state (the 3D drag previews inside three.js
      // only, so the placements state is still pre-move here).
      // Garage3D calls this once per committed drag — a cancelled
      // drag never reaches it.
      pushHistory(snapshotPlacements());
      // A group member carries its whole group by the same delta,
      // preserving relative positions and elevations (the 3D drag
      // already previewed every member that way).
      const lead = dataRef.current.placements.find((p) => p.id === id);
      const members =
        lead?.groupId != null
          ? dataRef.current.placements.filter(
              (p) => p.groupId === lead.groupId,
            )
          : lead
            ? [lead]
            : [];
      const dx = lead ? x - lead.x : 0;
      const dy = lead ? y - lead.y : 0;
      const dz = lead ? z - lead.z : 0;
      setState((s) =>
        s
          ? {
              ...s,
              placements: s.placements.map((p) =>
                members.some((m) => m.id === p.id)
                  ? { ...p, x: p.x + dx, y: p.y + dy, z: p.z + dz }
                  : p,
              ),
            }
          : s,
      );
      for (const m of members)
        patchPlacement(m.id, { x: m.x + dx, y: m.y + dy, z: m.z + dz });
    },
    [patchPlacement, pushHistory, snapshotPlacements],
  );

  /** Apply a whole transform set (a drag or twist settle). */
  const transformMutation = useCallback(
    (t: Map<number, Transform>) => {
      setState((s) =>
        s
          ? {
              ...s,
              placements: s.placements.map((p) => {
                const tr = t.get(p.id);
                return tr ? { ...p, x: tr.x, y: tr.y, rot: tr.rot } : p;
              }),
            }
          : s,
      );
      for (const [id, tr] of t)
        patchPlacement(id, { x: tr.x, y: tr.y, rot: tr.rot });
    },
    [patchPlacement],
  );

  const removeMutation = useCallback(
    (id: number) => {
      setState((s) =>
        s
          ? { ...s, placements: s.placements.filter((p) => p.id !== id) }
          : s,
      );
      fetch(`/api/placements/${id}`, { method: "DELETE" })
        .then((r) => {
          if (!r.ok) throw new Error("save failed");
          setSaveError(null);
        })
        .catch(flashSaveError);
    },
    [flashSaveError],
  );

  // ---- undo / redo application -----------------------------------
  // Applying a snapshot sets the local placements to it AND syncs
  // the database through the same placement endpoints the mutations
  // use, so the saved layout matches the screen: rows the snapshot
  // has that the screen lacks are created (POST), rows the screen
  // has that the snapshot lacks are deleted (DELETE), rows whose
  // fields differ are updated (PATCH) — matched by id throughout.
  // A recreated row may come back with a new server id; the local
  // state is reconciled with the returned ids so screen and
  // database agree. Applying a snapshot never pushes history.

  /** POST one placement row (the addMutation create, minus the
      optimistic temp id): resolves with the server id. */
  const postPlacement = useCallback(
    async (row: PlacementRow): Promise<number> => {
      const r = await fetch("/api/placements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: row.plantType,
          x: row.x,
          y: row.y,
          z: row.z,
          rot: row.rot,
          groupId: row.groupId,
          w: row.w,
          d: row.d,
        }),
      });
      if (!r.ok) throw new Error("save failed");
      const { id } = (await r.json()) as { id: number };
      setSaveError(null);
      return id;
    },
    [],
  );

  /** DELETE one placement row (the removeMutation save, minus the
      local filter — applySnapshot sets the state wholesale). */
  const deletePlacement = useCallback(
    (id: number) => {
      fetch(`/api/placements/${id}`, { method: "DELETE" })
        .then((r) => {
          if (!r.ok) throw new Error("save failed");
          setSaveError(null);
        })
        .catch(flashSaveError);
    },
    [flashSaveError],
  );

  const applySnapshot = useCallback(
    (snap: PlacementRow[]) => {
      const current = dataRef.current.placements;
      const snapIds = new Set(snap.map((r) => r.id));
      for (const row of current) {
        if (row.id > 0 && !snapIds.has(row.id)) deletePlacement(row.id);
      }
      void (async () => {
        const finalRows: PlacementRow[] = [];
        for (const row of snap) {
          const cur = current.find((c) => c.id === row.id);
          if (cur) {
            if (
              cur.x !== row.x ||
              cur.y !== row.y ||
              cur.z !== row.z ||
              cur.rot !== row.rot ||
              cur.w !== row.w ||
              cur.d !== row.d ||
              cur.groupId !== row.groupId
            ) {
              patchPlacement(row.id, {
                x: row.x,
                y: row.y,
                z: row.z,
                rot: row.rot,
                w: row.w,
                d: row.d,
                groupId: row.groupId,
              });
            }
            finalRows.push({ ...row });
          } else if (row.id > 0) {
            try {
              const newId = await postPlacement(row);
              finalRows.push({ ...row, id: newId });
            } catch {
              flashSaveError();
              finalRows.push({ ...row });
            }
          } else {
            finalRows.push({ ...row });
          }
        }
        setState((s) => (s ? { ...s, placements: finalRows } : s));
        // A selection whose piece no longer exists is cleared.
        const sel = selectedRef.current;
        if (sel != null && !finalRows.some((r) => r.id === sel))
          setSelectedId(null);
      })();
    },
    [deletePlacement, patchPlacement, postPlacement, flashSaveError],
  );

  const undo = useCallback(() => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    const snap = stack[stack.length - 1]!;
    undoStackRef.current = stack.slice(0, -1);
    redoStackRef.current = [...redoStackRef.current, snapshotPlacements()];
    setUndoStack(undoStackRef.current);
    setRedoStack(redoStackRef.current);
    applySnapshot(snap);
  }, [applySnapshot, snapshotPlacements]);

  const redo = useCallback(() => {
    const stack = redoStackRef.current;
    if (stack.length === 0) return;
    const snap = stack[stack.length - 1]!;
    redoStackRef.current = stack.slice(0, -1);
    undoStackRef.current = [...undoStackRef.current, snapshotPlacements()];
    setUndoStack(undoStackRef.current);
    setRedoStack(redoStackRef.current);
    applySnapshot(snap);
  }, [applySnapshot, snapshotPlacements]);

  // Container size + fit-to-window on first layout. The view persists
  // across remounts of the canvas (the yard's behavior).
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      setSize({ w, h });
      setView((v) =>
        v === null ? fitView(w, h, 0) : clampView(v, w, h),
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode]);

  // Native non-passive touchmove barrier — iOS Safari ignores
  // preventDefault on React's passive touch handlers, so without
  // this the page scrolls/rubber-bands under a drag (the yard's fix).
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const stop = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchmove", stop, { passive: false });
    return () => el.removeEventListener("touchmove", stop);
  }, [viewMode]);

  // Live previews never outlive the server data they were previewing.
  useEffect(() => {
    setLive(new Map());
  }, [data]);

  const placements = data.placements;
  const selected = placements.find((p) => p.id === selectedId) ?? null;

  const liveOf = useCallback(
    (p: PlacementRow): Transform =>
      live.get(p.id) ?? { x: p.x, y: p.y, rot: p.rot },
    [live],
  );

  // ---- DOM-direct preview (the cloned app's per-frame path) -----
  const plantEls = useRef(new Map<number, SVGGElement>());
  /** Write a live transform straight onto a placed piece's <g>,
      bypassing React for the per-frame preview. The group renders
      as translate(x, H−y) rotate(rot), so the preview writes exactly
      that form with the live values. */
  const applyDomTransform = useCallback(
    (p: PlacementRow, t: Transform) => {
      const el = plantEls.current.get(p.id);
      if (!el) return;
      el.setAttribute(
        "transform",
        `translate(${t.x} ${WORLD_H - t.y}) rotate(${t.rot})`,
      );
    },
    [],
  );
  const clearDomTransforms = useCallback(() => {
    for (const p of dataRef.current.placements) {
      const el = plantEls.current.get(p.id);
      if (el)
        el.setAttribute(
          "transform",
          `translate(${p.x} ${WORLD_H - p.y}) rotate(${p.rot})`,
        );
    }
  }, []);

  // ---- coordinate helpers ----------------------------------------

  /** A pointer event's position in canvas (screen) coordinates. */
  const localPoint = useCallback((e: {
    clientX: number;
    clientY: number;
  }): [number, number] => {
    const rect = containerRef.current!.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }, []);

  /** Screen → world (feet), through the view transform. */
  const screenToWorld = useCallback(
    (sx: number, sy: number): [number, number] => {
      const v = viewRef.current!;
      const [u, vv] = invertView(v, sx, sy);
      return [u, WORLD_H - vv];
    },
    [],
  );

  /** World (feet) → canvas screen coordinates, screenToWorld's
      inverse: where a piece sits on screen (the hold panel
      springs in above it). */
  const worldToScreen = useCallback((wx: number, wy: number): [number, number] => {
    const v = viewRef.current!;
    const [ru, rv] = rotPt(wx, WORLD_H - wy, v.rot);
    return [v.tx + ru * v.scale, v.ty + rv * v.scale];
  }, []);

  // ---- placement --------------------------------------------------

  /** Place a piece of the given type with its center at the world
      point. Placement comes ONLY from a drag out of the drawer —
      never a plain tile tap — and it NEVER focuses the piece it
      creates (the cloned app's law). Returns the new row's id, or
      null when the point is outside the room. */
  const placeAt = useCallback(
    (
      type: string,
      wx: number,
      wy: number,
      rot: number,
      opts?: { history?: boolean },
    ): number | null => {
      if (!inRoom(wx, wy)) return null;
      const def = defOf(type);
      const [fx, fy] = flushToWalls(
        snapHalf(wx),
        snapHalf(wy),
        def.w,
        def.d,
        rot,
      );
      // A drawer drag-out placement (opts.history) is a committed
      // change: hold the pre-placement state for undo. The copy
      // spawn calls placeAt WITHOUT the flag — its history entry
      // is the pre-spawn snapshot held in the gesture, pushed only
      // when the copy's drop settles as a kept copy.
      const before = opts?.history ? snapshotPlacements() : null;
      const id = addMutation({
        plantType: type,
        x: fx,
        y: fy,
        z: 0,
        rot,
        groupId: null,
        w: null,
        d: null,
      });
      if (before) pushHistory(before);
      return id;
    },
    [addMutation, defOf, pushHistory, snapshotPlacements],
  );

  // ---- the pointer-session machine (the cloned app's) -----------

  const session = useRef<PointerSession>({
    pointers: new Map(),
    mode: "idle",
    one: null,
    two: null,
    deselectPending: false,
  });

  // ---- press-and-hold stack/group (Jonathan's order, 2026-12-10)
  // Press and hold a placed piece — still within the 6 px tap
  // threshold for 350 ms, the emoji-panel long-press timing — and
  // the piece pops, the phone buzzes, and a two-icon panel springs
  // in above it: Stack, and Group (Ungroup when already grouped).
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);
  /** A tap being tracked while a stack/group mode is armed, and a
      tap that dismissed the panel: both are consumed whole. */
  const armedTapRef = useRef<{
    pointerId: number;
    plantId: number | null;
    startX: number;
    startY: number;
    dead: boolean;
  } | null>(null);
  const dismissTapRef = useRef<number | null>(null);

  const newGroupId = useCallback(
    () =>
      `g${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`,
    [],
  );

  /** Given intended group-id writes, add cleanup for any touched
      group the writes would leave with a single member (a group of
      one is no group: its last member's id clears too). */
  const settleGroupWrites = useCallback(
    (
      writes: Map<number, string | null>,
      excludeId?: number,
    ): Map<number, string | null> => {
      const rows = dataRef.current.placements.filter(
        (r) => r.id !== excludeId,
      );
      const touched = new Set<string>();
      for (const [id, gid] of writes) {
        if (gid) touched.add(gid);
        const cur = dataRef.current.placements.find((r) => r.id === id);
        if (cur?.groupId) touched.add(cur.groupId);
      }
      if (excludeId != null) {
        const ex = dataRef.current.placements.find(
          (r) => r.id === excludeId,
        );
        if (ex?.groupId) touched.add(ex.groupId);
      }
      const finalGid = (r: PlacementRow) =>
        writes.has(r.id) ? writes.get(r.id)! : r.groupId;
      const counts = new Map<string, number>();
      for (const r of rows) {
        const gid = finalGid(r);
        if (gid) counts.set(gid, (counts.get(gid) ?? 0) + 1);
      }
      for (const r of rows) {
        const gid = finalGid(r);
        if (gid && touched.has(gid) && counts.get(gid) === 1)
          writes.set(r.id, null);
      }
      return writes;
    },
    [],
  );

  /** Write group ids locally and through the PATCH endpoint. */
  const applyGroupWrites = useCallback(
    (writes: Map<number, string | null>) => {
      if (writes.size === 0) return;
      setState((st) =>
        st
          ? {
              ...st,
              placements: st.placements.map((r) =>
                writes.has(r.id)
                  ? { ...r, groupId: writes.get(r.id)! }
                  : r,
              ),
            }
          : st,
      );
      for (const [id, gid] of writes) patchPlacement(id, { groupId: gid });
    },
    [patchPlacement],
  );

  /** Arm the 350 ms hold on a press/plant gesture. Moving past
      the tap threshold, ending, or abandoning cancels it (the
      ordinary drag/pan proceeds); firing consumes the gesture. */
  const armHold = useCallback(
    (g: Extract<OneGesture, { kind: "plant" | "press" }>) => {
      clearHoldTimer();
      holdTimerRef.current = setTimeout(() => {
        holdTimerRef.current = null;
        if (session.current.one !== g || g.moved || g.copying) return;
        const piece = dataRef.current.placements.find(
          (q) => q.id === g.plantId,
        );
        if (!piece) return;
        g.panelHeld = true;
        try {
          navigator.vibrate?.(15);
        } catch {
          // No vibration on this device — the pop still cues it.
        }
        setPopId(piece.id);
        setTimeout(
          () => setPopId((cur) => (cur === piece.id ? null : cur)),
          240,
        );
        const [sx, sy] = worldToScreen(piece.x, piece.y);
        const w = sizeRef.current?.w ?? sx * 2;
        setPanel({
          pieceId: piece.id,
          x: Math.min(Math.max(sx, 60), Math.max(60, w - 60)),
          y: Math.max(64, sy - 16),
        });
      }, 350);
    },
    [clearHoldTimer, worldToScreen, setPanel],
  );

  const armStack = useCallback(
    (pieceId: number) => {
      setPanel(null);
      setSelectedId(pieceId);
      setArmed({ mode: "stack", pieceId });
    },
    [setPanel, setArmed],
  );

  const armGroup = useCallback(
    (anchorId: number) => {
      const rows = dataRef.current.placements;
      const anchor = rows.find((r) => r.id === anchorId);
      const members = anchor?.groupId
        ? rows.filter((r) => r.groupId === anchor.groupId).map((r) => r.id)
        : [anchorId];
      setPanel(null);
      setArmed({ mode: "group", anchorId, members, initial: [...members] });
    },
    [setPanel, setArmed],
  );

  const ungroupPiece = useCallback(
    (pieceId: number) => {
      const piece = dataRef.current.placements.find(
        (r) => r.id === pieceId,
      );
      setPanel(null);
      if (!piece?.groupId) return;
      pushHistory(snapshotPlacements());
      applyGroupWrites(
        settleGroupWrites(new Map([[pieceId, null]])),
      );
    },
    [setPanel, pushHistory, snapshotPlacements, applyGroupWrites, settleGroupWrites],
  );

  /** A tap while stack/group is armed. Stack: a tap on a different
      piece makes it the base — the stacking piece moves to its
      exact x/y, sits on top of it (z = base z + base height), and
      both share a group. Group: taps toggle membership; a tap on
      empty space finishes and writes the result. */
  const handleArmedTap = useCallback(
    (plantId: number | null) => {
      const armed = armedRef.current;
      if (!armed) return;
      const rows = dataRef.current.placements;
      if (armed.mode === "stack") {
        if (plantId == null || plantId === armed.pieceId) {
          setArmed(null);
          return;
        }
        const stack = rows.find((r) => r.id === armed.pieceId);
        const base = rows.find((r) => r.id === plantId);
        setArmed(null);
        if (!stack || !base) return;
        const gid = base.groupId ?? newGroupId();
        const nz = base.z + defOf(base.plantType).h;
        pushHistory(snapshotPlacements());
        const writes = settleGroupWrites(
          new Map<number, string | null>([
            [stack.id, gid],
            [base.id, gid],
          ]),
        );
        const stackGid = writes.get(stack.id) ?? gid;
        setState((st) =>
          st
            ? {
                ...st,
                placements: st.placements.map((r) =>
                  r.id === stack.id
                    ? { ...r, x: base.x, y: base.y, z: nz, groupId: stackGid }
                    : writes.has(r.id)
                      ? { ...r, groupId: writes.get(r.id)! }
                      : r,
                ),
              }
            : st,
        );
        patchPlacement(stack.id, {
          x: base.x,
          y: base.y,
          z: nz,
          groupId: stackGid,
        });
        for (const [id, g2] of writes) {
          if (id !== stack.id) patchPlacement(id, { groupId: g2 });
        }
        return;
      }
      // Group mode.
      if (plantId != null) {
        const members = armed.members.includes(plantId)
          ? armed.members.filter((id) => id !== plantId)
          : [...armed.members, plantId];
        setArmed({ ...armed, members });
        return;
      }
      setArmed(null);
      const final = armed.members;
      const initial = armed.initial;
      const same =
        final.length === initial.length &&
        final.every((id) => initial.includes(id));
      if (same) return;
      const writes = new Map<number, string | null>();
      if (final.length < 2) {
        for (const id of new Set([...initial, ...final]))
          writes.set(id, null);
      } else {
        const anchor = rows.find((r) => r.id === armed.anchorId);
        const gid =
          (anchor && final.includes(anchor.id) ? anchor.groupId : null) ??
          final
            .map((id) => rows.find((r) => r.id === id)?.groupId)
            .find((g2) => g2 != null) ??
          newGroupId();
        for (const id of final) writes.set(id, gid);
        for (const id of initial)
          if (!final.includes(id)) writes.set(id, null);
      }
      const settled = settleGroupWrites(writes);
      // Drop writes that change nothing; if none remain, the
      // session changed nothing and earns no history entry.
      for (const [id, gid] of [...settled]) {
        const cur = rows.find((r) => r.id === id);
        if (cur && cur.groupId === gid) settled.delete(id);
      }
      if (settled.size === 0) return;
      pushHistory(snapshotPlacements());
      applyGroupWrites(settled);
    },
    [
      setArmed,
      newGroupId,
      defOf,
      pushHistory,
      snapshotPlacements,
      settleGroupWrites,
      patchPlacement,
      applyGroupWrites,
    ],
  );

  /** The copy's CURRENT row for a copy gesture: placeAt returns
      addMutation's optimistic temp id, which is swapped for the
      server id when the POST lands — possibly mid-drag. Re-resolve
      against the ids that existed when the copy spawned and adopt
      the current id, so the drag keeps driving the same piece. */
  const resolveCopyRow = useCallback(
    (
      g: Extract<OneGesture, { kind: "plant" | "press" }>,
    ): PlacementRow | null => {
      if (g.copyId == null) return null;
      const rows = dataRef.current.placements;
      let row = rows.find((q) => q.id === g.copyId) ?? null;
      if (!row && g.knownIds) {
        const known = g.knownIds;
        const src = rows.find((q) => q.id === g.plantId);
        row =
          rows.find(
            (q) =>
              !known.has(q.id) && (!src || q.plantType === src.plantType),
          ) ?? null;
        if (row) g.copyId = row.id;
      }
      return row;
    },
    [],
  );

  /** Drive a copy gesture's drag to a pointer position: if
      the copy has not spawned yet, spawn it at the source piece's
      exact position/rotation via placeAt (the triple-tap trigger
      calls this at pointerdown, so the copy appears the moment
      the third tap lands); from then on drive the COPY with the
      same per-frame path a plant drag uses (applyDomTransform +
      the live map). The original is never written. */
  const driveCopyDrag = useCallback(
    (
      g: Extract<OneGesture, { kind: "plant" | "press" }>,
      sx: number,
      sy: number,
    ) => {
      const src = dataRef.current.placements.find(
        (q) => q.id === g.plantId,
      );
      if (!src) return;
      const [wx, wy] = screenToWorld(sx, sy);
      if (g.copyId == null) {
        g.knownIds = new Set(
          dataRef.current.placements.map((q) => q.id),
        );
        // The pre-spawn state, held in the gesture: it becomes a
        // history entry only if the copy's drop settles as a kept
        // copy (finishOnePointer); a cancelled copy pushes nothing.
        const before = snapshotPlacements();
        const id = placeAt(src.plantType, src.x, src.y, src.rot);
        if (id == null) return;
        g.preCopySnapshot = before;
        g.copyId = id;
        if (g.kind === "press") {
          // Grab offsets as a plant drag on the source computes
          // them: pointer world position minus the piece's position.
          g.grabDX = wx - src.x;
          g.grabDY = wy - src.y;
        }
      }
      const copy = resolveCopyRow(g);
      if (!copy) return;
      const t: Transform = {
        x: wx - g.grabDX,
        y: wy - g.grabDY,
        rot: src.rot,
      };
      applyDomTransform(copy, t);
      setLive(new Map([[copy.id, t]]));
    },
    [screenToWorld, placeAt, resolveCopyRow, applyDomTransform, snapshotPlacements],
  );

  // ---- triple tap → copy drag -----------------------------------
  // Three quick taps on the same placed piece trigger a copy drag:
  // the first two taps resolve exactly as taps always have (a tap
  // on an unfocused piece focuses it; a tap on the focused one does
  // nothing), and the press of the THIRD tap converts to a copy
  // drag at pointerdown — the copy spawns at that moment and the
  // drag moves it, while the original stays exactly where it was.
  // A tap counts toward the sequence when a "press"/"plant" gesture
  // on the piece finishes without having moved; a press continues
  // the sequence only if it begins within TAP_WINDOW_MS of the
  // previous tap's release. A press on a different piece or on
  // empty floor, any dragged/panned gesture, and a completed
  // copy-drag all reset the sequence.
  const TAP_WINDOW_MS = 350;
  const tapSeqRef = useRef<{
    pieceId: number;
    count: number;
    lastTapUpTime: number;
  } | null>(null);

  /** The FOCUSED component as a rotation/drag source: present only
      when a component is focused. The twist target is the focus. */
  const focusedCompSource = useCallback((): {
    members: Array<{ id: number; x: number; y: number; rot: number }>;
    pivotX: number;
    pivotY: number;
  } | null => {
    const selId = selectedRef.current;
    if (selId == null) return null;
    const p = dataRef.current.placements.find((q) => q.id === selId);
    if (!p) return null;
    const t = live.get(p.id) ?? { x: p.x, y: p.y, rot: p.rot };
    return {
      members: [{ id: p.id, x: t.x, y: t.y, rot: t.rot }],
      pivotX: t.x,
      pivotY: t.y,
    };
  }, [live]);

  const beginOnePointer = useCallback(
    (pointerId: number, sx: number, sy: number, plantId: number | null) => {
      const s = session.current;
      s.mode = "one";
      s.deselectPending = false;
      const [wx, wy] = screenToWorld(sx, sy);
      if (plantId != null) {
        // This press's number in the piece's tap sequence: it
        // continues the tracked sequence only when it lands on the
        // same piece and begins within the window of the previous
        // tap's release; anything else starts a new sequence at 1
        // (and a press on a different piece discards the old one).
        const seq = tapSeqRef.current;
        const tapIndex =
          seq &&
          seq.pieceId === plantId &&
          Date.now() - seq.lastTapUpTime <= TAP_WINDOW_MS
            ? seq.count + 1
            : 1;
        if (seq && seq.pieceId !== plantId) tapSeqRef.current = null;
        // The third tap of a sequence converts the gesture to a
        // copy drag from the moment it begins.
        const copying = tapIndex >= 3;
        if (plantId === selectedRef.current) {
          const p = dataRef.current.placements.find(
            (q) => q.id === plantId,
          )!;
          const t = live.get(p.id) ?? { x: p.x, y: p.y, rot: p.rot };
          const g: OneGesture = {
            kind: "plant",
            id: pointerId,
            plantId,
            // The lead piece plus its whole group: a group drag
            // moves every member by the same delta.
            members: [
              { id: p.id, x: t.x, y: t.y, rot: t.rot },
              ...(p.groupId
                ? dataRef.current.placements
                    .filter((q) => q.groupId === p.groupId && q.id !== p.id)
                    .map((q) => ({ id: q.id, x: q.x, y: q.y, rot: q.rot }))
                : []),
            ],
            grabDX: wx - t.x,
            grabDY: wy - t.y,
            startX: sx,
            startY: sy,
            moved: false,
            copying,
            tapIndex,
            copyId: null,
            knownIds: null,
            preCopySnapshot: null,
            panelHeld: false,
          };
          s.one = g;
          if (copying) {
            tapSeqRef.current = null;
            driveCopyDrag(g, sx, sy);
          } else {
            armHold(g);
          }
        } else {
          const g: OneGesture = {
            kind: "press",
            id: pointerId,
            plantId,
            startX: sx,
            startY: sy,
            lastX: sx,
            lastY: sy,
            moved: false,
            copying,
            tapIndex,
            copyId: null,
            knownIds: null,
            grabDX: 0,
            grabDY: 0,
            preCopySnapshot: null,
            panelHeld: false,
          };
          s.one = g;
          if (copying) {
            tapSeqRef.current = null;
            driveCopyDrag(g, sx, sy);
          } else {
            armHold(g);
          }
        }
      } else {
        // A press on empty floor resets any tap sequence.
        tapSeqRef.current = null;
        s.one = {
          kind: "pan",
          id: pointerId,
          startX: sx,
          startY: sy,
          lastX: sx,
          lastY: sy,
          moved: false,
        };
        s.deselectPending = selectedRef.current != null;
      }
      setGesturing(true);
    },
    [screenToWorld, live, driveCopyDrag, armHold],
  );

  const beginTwoPointer = useCallback(() => {
    const s = session.current;
    const pts = [...s.pointers.values()];
    if (pts.length < 2) return;
    const [a, b] = pts as [TrackedPointer, TrackedPointer];
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    const comp = focusedCompSource();
    s.two = {
      dist,
      angle,
      cx,
      cy,
      startCx: cx,
      startCy: cy,
      comp: comp
        ? { ...comp, accumDeg: 0 }
        : null,
    };
    s.one = null;
    s.mode = "two";
  }, [focusedCompSource]);

  const finishTwoPointer = useCallback(() => {
    const s = session.current;
    if (s.two?.comp) {
      // Settle the twist: snap every member to 15° and save.
      const settle = new Map<number, Transform>();
      for (const m of s.two.comp.members) {
        const cur = live.get(m.id);
        if (cur) settle.set(m.id, { ...cur, rot: snap15(cur.rot) });
      }
      if (settle.size > 0) {
        setLive((prev) => {
          const next = new Map(prev);
          for (const [id, t] of settle) next.set(id, t);
          return next;
        });
        transformMutation(settle);
      }
    }
    s.two = null;
  }, [live, transformMutation]);

  const finishOnePointer = useCallback(
    (g: OneGesture) => {
      const s = session.current;
      clearHoldTimer();
      // A hold that fired the panel consumed this gesture: release
      // leaves the panel open and resolves as nothing — no focus,
      // no deselect, no tap-sequence entry.
      if ((g.kind === "plant" || g.kind === "press") && g.panelHeld) return;
      // Tap-sequence bookkeeping for the triple-tap copy trigger:
      // a gesture on a piece that finishes without having moved is
      // a completed tap and extends the piece's sequence; a
      // dragged/panned gesture or a completed copy-drag breaks it.
      if (
        (g.kind === "plant" || g.kind === "press") &&
        !g.copying &&
        !g.moved
      ) {
        tapSeqRef.current = {
          pieceId: g.plantId,
          count: g.tapIndex,
          lastTapUpTime: Date.now(),
        };
      } else if (g.moved || g.kind !== "pan") {
        tapSeqRef.current = null;
      }
      if (g.kind === "press") {
        // A tap on an unfocused piece: focus it. A travel turned it
        // into a pan (the click-off rule below applies instead). A
        // copy press NEVER resolves as a tap — not even when it is
        // released without dragging.
        if (!g.moved && !g.copying) {
          s.deselectPending = false;
          setSelectedId(g.plantId);
          return;
        }
      }
      if (g.kind === "plant" && !g.copying) {
        // Settle the drag: snap the dragged member to the half foot
        // (then flush to a wall when an edge lands near one) and save.
        const lead = g.members[0]!;
        const cur = live.get(lead.id);
        if (cur && g.moved) {
          let nx = snapHalf(cur.x);
          let ny = snapHalf(cur.y);
          const row = dataRef.current.placements.find(
            (q) => q.id === lead.id,
          );
          if (row) {
            const def = defOf(row.plantType);
            [nx, ny] = flushToWalls(
              nx,
              ny,
              row.w ?? def.w,
              row.d ?? def.d,
              cur.rot,
            );
          }
          // The live drag only wrote transforms, so the placements
          // state is still the pre-drag state: hold it for undo.
          pushHistory(snapshotPlacements());
          if (g.members.length > 1) {
            // Group settle: the lead snapped/flushed exactly as a
            // lone piece does; every member takes the same delta.
            const dx = nx - lead.x;
            const dy = ny - lead.y;
            const starts = new Map(g.members.map((m) => [m.id, m]));
            setState((st) =>
              st
                ? {
                    ...st,
                    placements: st.placements.map((r) => {
                      const m = starts.get(r.id);
                      return m
                        ? {
                            ...r,
                            x: m.x + dx,
                            y: m.y + dy,
                            rot: r.id === lead.id ? cur.rot : r.rot,
                          }
                        : r;
                    }),
                  }
                : st,
            );
            for (const m of g.members)
              patchPlacement(m.id, {
                x: m.x + dx,
                y: m.y + dy,
                rot: m.id === lead.id ? cur.rot : m.rot,
              });
          } else {
            moveMutation(lead.id, nx, ny, cur.rot);
          }
        }
      }
      if ((g.kind === "plant" || g.kind === "press") && g.copying) {
        // Settle a copy drag exactly like a plant drag — snap the
        // COPY to the half foot and save it — except the copy is
        // never focused (placeAt's contract). A copy whose final
        // position is exactly its spawn position (the third tap
        // landed but the drag never carried it away) is REMOVED again
        // through the delete path instead of settled: no invisible
        // duplicate stacked on the original.
        const copyRow = resolveCopyRow(g);
        if (copyRow) {
          const cur = live.get(copyRow.id);
          const draggedAway =
            cur != null &&
            (snapHalf(cur.x) !== copyRow.x ||
              snapHalf(cur.y) !== copyRow.y);
          if (draggedAway && cur) {
            const def = defOf(copyRow.plantType);
            const [nx, ny] = flushToWalls(
              snapHalf(cur.x),
              snapHalf(cur.y),
              copyRow.w ?? def.w,
              copyRow.d ?? def.d,
              cur.rot,
            );
            // The copy settles as a KEPT copy: the pre-spawn
            // snapshot held in the gesture becomes a history entry
            // now. (The remove branch below is a cancelled copy
            // and pushes nothing.)
            if (g.preCopySnapshot) pushHistory(g.preCopySnapshot);
            moveMutation(copyRow.id, nx, ny, cur.rot);
          } else {
            removeMutation(copyRow.id);
          }
        }
      }
      // The click-off rule: a tap or drag that began on empty floor
      // ends whatever selection was up when it began.
      if (s.deselectPending) {
        s.deselectPending = false;
        setSelectedId(null);
      }
    },
    [
      live,
      moveMutation,
      removeMutation,
      resolveCopyRow,
      defOf,
      pushHistory,
      snapshotPlacements,
      clearHoldTimer,
      patchPlacement,
    ],
  );

  /** A cancelled gesture (pointercancel, a pointer leaving mid-drag,
      the pointer set emptying unexpectedly): revert an unsettled
      drag to the server values; never save. */
  const abandonOnePointer = useCallback(() => {
    clearHoldTimer();
    const s = session.current;
    const g = s.one;
    if (
      g &&
      (g.kind === "plant" || g.kind === "press") &&
      g.copyId != null
    ) {
      // A copy drag interrupted (a second finger claimed the
      // session, a cancel): the spawned copy is removed through
      // the same delete path the Remove control uses. The original
      // was never moved, so nothing about it changes.
      const copyRow = resolveCopyRow(g);
      if (copyRow) removeMutation(copyRow.id);
      else if (g.copyId > 0) removeMutation(g.copyId);
    }
    if (g?.kind === "plant") {
      for (const m of g.members) {
        const p = dataRef.current.placements.find((q) => q.id === m.id);
        if (p) applyDomTransform(p, { x: m.x, y: m.y, rot: m.rot });
      }
    }
    s.one = null;
    s.deselectPending = false;
    setLive(new Map());
    if (s.pointers.size === 0) setGesturing(false);
  }, [applyDomTransform, resolveCopyRow, removeMutation, clearHoldTimer]);

  const teardownSession = useCallback(() => {
    clearHoldTimer();
    const s = session.current;
    s.one = null;
    s.two = null;
    s.mode = "idle";
    s.deselectPending = false;
    clearDomTransforms();
    setLive(new Map());
    setGesturing(false);
  }, [clearDomTransforms, clearHoldTimer]);

  /** Pointerdown somewhere inside the canvas. The pressed piece,
      if any, is resolved from the event itself, the yard's way —
      the closest [data-plant-id] ancestor of the target — so one
      pointerdown runs exactly one gesture. Pointer capture is taken
      on the container (the handler's currentTarget), as in the yard,
      so move/up keep flowing to the container handlers. */
  const handleCanvasDown = useCallback(
    (e: ReactPointerEvent) => {
      if (viewMode !== "top") return;
      const [sx, sy] = localPoint(e);
      const plantEl = (e.target as Element | null)?.closest?.(
        "[data-plant-id]",
      );
      const plantId = plantEl
        ? Number(plantEl.getAttribute("data-plant-id"))
        : null;
      // The hold panel is open: a tap anywhere else dismisses it
      // and is consumed whole.
      if (panelRef.current) {
        setPanel(null);
        dismissTapRef.current = e.pointerId;
        (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
        return;
      }
      if (dismissTapRef.current != null) return;
      // Stack/group armed: taps drive the armed mode, never focus
      // or pan.
      if (armedRef.current) {
        if (!armedTapRef.current) {
          armedTapRef.current = {
            pointerId: e.pointerId,
            plantId,
            startX: sx,
            startY: sy,
            dead: false,
          };
          (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
        }
        return;
      }
      const s = session.current;
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      s.pointers.set(e.pointerId, { x: sx, y: sy });
      if (s.mode === "inert") return;
      if (s.pointers.size === 2) {
        // The second finger claims the pinch/twist. An in-flight
        // one-pointer gesture is abandoned (a drag reverts, a pan
        // just ends); the pending deselect survives — the click-off
        // still lands when the whole session ends.
        abandonOnePointer();
        beginTwoPointer();
        setGesturing(true);
        return;
      }
      if (s.pointers.size > 2) return;
      beginOnePointer(e.pointerId, sx, sy, plantId);
    },
    [viewMode, localPoint, abandonOnePointer, beginTwoPointer, beginOnePointer, setPanel],
  );

  const moveTwoPointer = useCallback(
    (e: ReactPointerEvent) => {
      const s = session.current;
      const t = s.two;
      if (!t) return;
      const [sx, sy] = localPoint(e);
      const tracked = s.pointers.get(e.pointerId);
      if (tracked) {
        tracked.x = sx;
        tracked.y = sy;
      }
      const pts = [...s.pointers.values()];
      if (pts.length < 2) return;
      const [a, b] = pts as [TrackedPointer, TrackedPointer];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const dist0 = Math.max(1, t.dist);
      let dAngle = angle - t.angle;
      if (dAngle > Math.PI) dAngle -= 2 * Math.PI;
      if (dAngle < -Math.PI) dAngle += 2 * Math.PI;
      const dDeg = (dAngle * 180) / Math.PI;
      const sizeNow = sizeRef.current;
      if (!sizeNow) return;
      if (t.comp) {
        // The twist belongs to the FOCUSED component: it rotates
        // about its own center, continuously during the gesture (it
        // snaps to 15° when the gesture settles), and the pinch
        // still zooms — anchored at the gesture's START midpoint,
        // never the drifting one. Two fingers never pan.
        t.comp.accumDeg += dDeg;
        const preview = new Map<number, Transform>();
        for (const m of t.comp.members) {
          const rad = (t.comp.accumDeg * Math.PI) / 180;
          const c = Math.cos(rad);
          const sn = Math.sin(rad);
          const dx = m.x - t.comp.pivotX;
          const dy = m.y - t.comp.pivotY;
          preview.set(m.id, {
            x: t.comp.pivotX + dx * c - dy * sn,
            y: t.comp.pivotY + dx * sn + dy * c,
            rot: normRot(m.rot + t.comp.accumDeg),
          });
        }
        setLive(preview);
        const v = viewRef.current;
        if (v) {
          setView(
            clampView(
              zoomAt(v, t.startCx, t.startCy, dist / dist0),
              sizeNow.w,
              sizeNow.h,
            ),
          );
        }
      } else {
        // Nothing focused: the twist rotates the VIEW about the
        // start midpoint; the pinch zooms there too. Midpoint drift
        // is ignored — two fingers never pan.
        const v = viewRef.current;
        if (!v) return;
        let next = zoomAt(v, t.startCx, t.startCy, dist / dist0);
        if (dDeg !== 0) next = rotateAt(next, t.startCx, t.startCy, dDeg);
        setView(clampView(next, sizeNow.w, sizeNow.h));
      }
      t.dist = dist;
      t.angle = angle;
      t.cx = (a.x + b.x) / 2;
      t.cy = (a.y + b.y) / 2;
    },
    [localPoint],
  );

  const moveOnePointer = useCallback(
    (e: ReactPointerEvent) => {
      const s = session.current;
      const g = s.one;
      if (!g || g.id !== e.pointerId) return;
      const [sx, sy] = localPoint(e);
      const tracked = s.pointers.get(e.pointerId);
      if (tracked) {
        tracked.x = sx;
        tracked.y = sy;
      }
      const travel = Math.hypot(sx - g.startX, sy - g.startY);
      if (!g.moved && travel > 6) {
        g.moved = true;
        // Travel cancels a pending hold: the ordinary drag/pan
        // proceeds exactly as it always has.
        clearHoldTimer();
      }
      // A hold that fired consumed the gesture: dragging after it
      // does nothing.
      if ((g.kind === "plant" || g.kind === "press") && g.panelHeld) return;
      if (
        g.kind === "pan" ||
        (g.kind === "press" && g.moved && !g.copying)
      ) {
        const v = viewRef.current;
        const sizeNow = sizeRef.current;
        if (!v || !sizeNow) return;
        const dx = sx - g.lastX;
        const dy = sy - g.lastY;
        g.lastX = sx;
        g.lastY = sy;
        if (g.moved) {
          setView(
            clampView(
              { ...v, tx: v.tx + dx, ty: v.ty + dy },
              sizeNow.w,
              sizeNow.h,
            ),
          );
        }
        return;
      }
      if (g.kind === "press") {
        // An ordinary press below the travel threshold does nothing
        // yet (the tap call is made on release). A copy press is a
        // copy drag: movement drives the copy, never a pan.
        if (g.copying) driveCopyDrag(g, sx, sy);
        return;
      }
      if (g.kind === "plant") {
        if (g.copying) {
          // A copy drag press: the COPY follows the finger; the
          // original stays exactly where it was.
          driveCopyDrag(g, sx, sy);
          return;
        }
        const [wx, wy] = screenToWorld(sx, sy);
        const lead = g.members[0]!;
        const t: Transform = {
          x: wx - g.grabDX,
          y: wy - g.grabDY,
          rot: lead.rot,
        };
        // The whole group previews the lead's delta.
        const dx = t.x - lead.x;
        const dy = t.y - lead.y;
        const next = new Map<number, Transform>();
        for (const m of g.members) {
          const mt: Transform = {
            x: m.x + dx,
            y: m.y + dy,
            rot: m.id === lead.id ? t.rot : m.rot,
          };
          next.set(m.id, mt);
          const row = dataRef.current.placements.find((q) => q.id === m.id);
          if (row) applyDomTransform(row, mt);
        }
        setLive(next);
      }
    },
    [localPoint, screenToWorld, applyDomTransform, driveCopyDrag, clearHoldTimer],
  );

  const handleCanvasMove = useCallback(
    (e: ReactPointerEvent) => {
      if (dismissTapRef.current === e.pointerId) return;
      const at = armedTapRef.current;
      if (at && at.pointerId === e.pointerId) {
        const [sx, sy] = localPoint(e);
        if (Math.hypot(sx - at.startX, sy - at.startY) > 6) at.dead = true;
        return;
      }
      const s = session.current;
      if (s.mode === "two") moveTwoPointer(e);
      else if (s.mode === "one") moveOnePointer(e);
    },
    [moveTwoPointer, moveOnePointer, localPoint],
  );

  const handleCanvasUp = useCallback(
    (e: ReactPointerEvent, cancelled: boolean) => {
      if (dismissTapRef.current === e.pointerId) {
        dismissTapRef.current = null;
        return;
      }
      const at = armedTapRef.current;
      if (at && at.pointerId === e.pointerId) {
        armedTapRef.current = null;
        if (!cancelled && !at.dead) handleArmedTap(at.plantId);
        return;
      }
      const s = session.current;
      const wasTracked = s.pointers.delete(e.pointerId);
      if (!wasTracked && s.mode === "idle") return;
      if (s.mode === "two") {
        finishTwoPointer();
        // One finger remains: it is INERT until it lifts.
        s.mode = s.pointers.size > 0 ? "inert" : "idle";
        if (s.pointers.size === 0) {
          if (s.deselectPending) {
            s.deselectPending = false;
            setSelectedId(null);
          }
          teardownSession();
        }
        return;
      }
      if (s.mode === "inert") {
        if (s.pointers.size === 0) teardownSession();
        return;
      }
      if (s.mode === "one" && s.one && s.one.id === e.pointerId) {
        if (cancelled) abandonOnePointer();
        else finishOnePointer(s.one);
        s.one = null;
        s.mode = "idle";
        if (s.pointers.size === 0) teardownSession();
      }
    },
    [finishTwoPointer, finishOnePointer, abandonOnePointer, teardownSession, handleArmedTap],
  );

  // Mouse wheel zoom (the desktop half of "scroll up = in, down =
  // out"). Wired natively and non-passively — the cloned app's way.
  const canvasHandlers = useMemo(
    () => ({
      onPointerDown: (e: ReactPointerEvent) => handleCanvasDown(e),
      onPointerMove: handleCanvasMove,
      onPointerUp: (e: ReactPointerEvent) => handleCanvasUp(e, false),
      onPointerCancel: (e: ReactPointerEvent) => handleCanvasUp(e, true),
    }),
    [handleCanvasDown, handleCanvasMove, handleCanvasUp],
  );
  useEffect(() => {
    const el = containerRef.current;
    if (!el || viewMode !== "top") return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const v = viewRef.current;
      const sizeNow = sizeRef.current;
      if (!v || !sizeNow) return;
      const factor = Math.exp(-e.deltaY * 0.0016);
      setView(clampView(zoomAt(v, sx, sy, factor), sizeNow.w, sizeNow.h));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [viewMode]);

  const resetView = useCallback(() => {
    const sizeNow = sizeRef.current;
    if (sizeNow) setView(fitView(sizeNow.w, sizeNow.h, 0));
  }, []);

  const removeSelected = useCallback(() => {
    if (selectedId == null) return;
    // A committed change: hold the pre-remove state for undo.
    pushHistory(snapshotPlacements());
    // Removing a group member removes only it; if its group is
    // left with one member, that member's group id clears as part
    // of the same action.
    const row = dataRef.current.placements.find((r) => r.id === selectedId);
    const writes = row?.groupId
      ? settleGroupWrites(new Map(), selectedId)
      : new Map<number, string | null>();
    removeMutation(selectedId);
    if (writes.size > 0) applyGroupWrites(writes);
    setSelectedId(null);
  }, [
    selectedId,
    removeMutation,
    pushHistory,
    snapshotPlacements,
    settleGroupWrites,
    applyGroupWrites,
  ]);

  // ---- drawer tile drag-out (the yard planner's pattern) ---------
  // A tile press records ONLY the press (no capture, no
  // preventDefault), so the browser stays free to take a vertical
  // touch for scrolling the tile list (touch-action: pan-y). A
  // window watcher then decides on the first decisive movement —
  // 6 px, dominant axis: if horizontal travel wins, the touch
  // becomes a drag-out (a ghost follows the finger, the drawer
  // closes under it, and the drop places the piece); if vertical
  // travel wins, the touch is marked "scroll" and can NEVER become
  // a drag afterwards. A tile press that never becomes a drag
  // places NOTHING — there is no tap-to-place anywhere in this app.
  const tileDrag = useRef<{
    pointerId: number;
    type: string;
    startX: number;
    startY: number;
    mode: "pending" | "dragging" | "scroll";
  } | null>(null);
  const [ghost, setGhost] = useState<{
    type: string;
    x: number;
    y: number;
  } | null>(null);
  // The window watcher is registered once; it reads the latest
  // placeAt and view mode through refs so it never needs
  // re-registering.
  const placeAtRef = useRef(placeAt);
  placeAtRef.current = placeAt;
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;

  useEffect(() => {
    const onMove = (ev: PointerEvent) => {
      const td = tileDrag.current;
      if (!td || td.pointerId !== ev.pointerId) return;
      if (td.mode === "pending") {
        const dx = ev.clientX - td.startX;
        const dy = ev.clientY - td.startY;
        if (Math.abs(dx) >= 6 && Math.abs(dx) > Math.abs(dy)) {
          td.mode = "dragging";
          setDrawerOpen(false);
          setDrawerDrag(null);
          setGhost({ type: td.type, x: ev.clientX, y: ev.clientY });
        } else if (Math.abs(dy) >= 6 && Math.abs(dy) >= Math.abs(dx)) {
          // Vertical won: this touch is the browser's scroll. It
          // can never become a drag now.
          td.mode = "scroll";
        }
        return;
      }
      if (td.mode !== "dragging") return;
      setGhost({ type: td.type, x: ev.clientX, y: ev.clientY });
    };
    const onUp = (ev: PointerEvent) => {
      const td = tileDrag.current;
      if (!td || td.pointerId !== ev.pointerId) return;
      tileDrag.current = null;
      setGhost(null);
      if (td.mode !== "dragging") return; // a tap or scroll places nothing
      const el = containerRef.current;
      if (!el || viewModeRef.current !== "top") return;
      const rect = el.getBoundingClientRect();
      const sx = ev.clientX - rect.left;
      const sy = ev.clientY - rect.top;
      if (sx < 0 || sy < 0 || sx > rect.width || sy > rect.height) return;
      const [wx, wy] = screenToWorld(sx, sy);
      // A drawer drag-out drop: placeAt pushes the pre-placement
      // state onto the undo stack when the placement lands.
      placeAtRef.current(td.type, wx, wy, 0, { history: true });
    };
    const onCancel = (ev: PointerEvent) => {
      const td = tileDrag.current;
      if (!td || td.pointerId !== ev.pointerId) return;
      // The browser took the touch (native scroll) or the gesture
      // was interrupted: forget it, place nothing.
      tileDrag.current = null;
      setGhost(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, []);

  const onTilePointerDown = (e: ReactPointerEvent, type: string) => {
    if (tileDrag.current) return; // one touch tracked at a time
    // Record ONLY: no capture, no preventDefault. The browser
    // stays free to take this touch for scrolling (touch-action:
    // pan-y); the window watcher decides scroll-vs-drag on the
    // first moves.
    tileDrag.current = {
      pointerId: e.pointerId,
      type,
      startX: e.clientX,
      startY: e.clientY,
      mode: "pending",
    };
  };

  // ---- drawer open/close gestures (the cloned app's) -------------
  // The drawer follows the thumb: a rightward pull on the closed
  // handle (or anywhere on the open drawer's backdrop) drags it,
  // and releasing past ~30% of its width snaps it to that side;
  // a shorter pull rolls back.
  const drawerGesture = useRef<{
    pointerId: number;
    startX: number;
    fromOpen: boolean;
  } | null>(null);
  const suppressHandleClick = useRef(false);
  const suppressBackdropClick = useRef(false);

  const drawerWidthPx = Math.max(
    150,
    Math.round(((size?.w ?? 320) as number) * 0.25),
  );

  const onDrawerDragDown = useCallback(
    (e: ReactPointerEvent, fromOpen: boolean) => {
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      drawerGesture.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        fromOpen,
      };
      setDrawerDrag(fromOpen ? 0 : -drawerWidthPx);
    },
    [drawerWidthPx],
  );

  const onDrawerDragMove = useCallback(
    (e: ReactPointerEvent) => {
      const g = drawerGesture.current;
      if (!g || g.pointerId !== e.pointerId) return;
      const dx = e.clientX - g.startX;
      const base = g.fromOpen ? 0 : -drawerWidthPx;
      setDrawerDrag(Math.min(0, Math.max(-drawerWidthPx, base + dx)));
    },
    [drawerWidthPx],
  );

  const onDrawerDragUp = useCallback(
    (e: ReactPointerEvent) => {
      const g = drawerGesture.current;
      if (!g || g.pointerId !== e.pointerId) return;
      drawerGesture.current = null;
      const dx = e.clientX - g.startX;
      const moved = Math.abs(dx) > 4;
      if (g.fromOpen) {
        suppressBackdropClick.current = moved;
        setDrawerOpen(dx > -drawerWidthPx * 0.3);
      } else {
        suppressHandleClick.current = moved;
        setDrawerOpen(dx > drawerWidthPx * 0.3);
      }
      setDrawerDrag(null);
    },
    [drawerWidthPx],
  );

  const drawerDragHandlers = useMemo(
    () => ({
      onPointerMove: onDrawerDragMove,
      onPointerUp: onDrawerDragUp,
      onPointerCancel: onDrawerDragUp,
    }),
    [onDrawerDragMove, onDrawerDragUp],
  );

  // ---- render ------------------------------------------------------

  const halfGridVisible = view != null && view.scale >= view.fit * 1.6;

  const renderDrawerTile = (def: ComponentDef) => (
    <div key={def.type} className="w-full">
      <button
        type="button"
        aria-label={`Drag out a ${def.type} to place it`}
        onPointerDown={(e) => onTilePointerDown(e, def.type)}
        className="flex w-full flex-col items-center justify-center px-1 py-2"
        style={{
          background: "#595959",
          border: "1px solid #bfbfbf",
          borderRadius: 5,
          boxShadow: "3px 3px 0 0 #262626",
          touchAction: "pan-y",
          aspectRatio: "1 / 1",
        }}
      >
        <span
          className="flex flex-col items-center"
          style={{ pointerEvents: "none" }}
        >
          <ComponentIcon
            kind={def.kind}
            size={30}
            color="#f2ecd9"
            stackCount={def.stackCount}
          />
          <span
            style={{
              fontSize: 10,
              lineHeight: 1.2,
              color: "#f2ecd9",
              textAlign: "center",
              marginTop: 3,
            }}
          >
            {def.type}
          </span>
          <span style={{ fontSize: 9, color: "#cfc7ab" }}>{def.dims}</span>
        </span>
      </button>
    </div>
  );

  const renderSection = (
    name: string,
    defs: ComponentDef[],
    extra?: ReactNode,
  ) => (
    <div key={name} className="border-b border-white/10">
      <button
        type="button"
        aria-expanded={openCategory === name}
        onClick={() =>
          setOpenCategory(openCategory === name ? null : name)
        }
        className="flex w-full items-center justify-between px-3 py-2.5 text-left"
        style={{ color: "#f2ecd9", fontSize: 12, fontWeight: 600 }}
      >
        <span>{name}</span>
        <span aria-hidden="true">{openCategory === name ? "▾" : "▸"}</span>
      </button>
      {openCategory === name && (
        <div className="flex flex-col gap-2 px-2 pb-3">
          {defs.map(renderDrawerTile)}
          {extra}
        </div>
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-[#171208] text-neutral-100">
      {/* Header — the cloned app's shell: the view switch in the
          middle, the view controls (Undo, Redo, Reset view, Grid,
          Remove) at the right end of the same row, present in both
          views.
          No account UI (the app has no login), no Dirt/Photo (yard
          content), no full-screen button (banned), no rotate
          buttons, no zoom buttons, no outlets toggle. */}
      <header
        className="relative z-30 flex items-center gap-2 px-2"
        style={{ height: HEADER_H, background: "#000000", flex: "0 0 auto" }}
      >
        <div className="min-w-0 flex-1" />
        <div
          role="tablist"
          aria-label="View"
          className="flex items-center gap-1"
        >
          {(["top", "3d"] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={viewMode === m}
              onClick={() => setViewMode(m)}
              className="px-3 py-1 text-[12px] font-semibold"
              style={{
                color: viewMode === m ? "#ffd98a" : "#bdb49c",
                borderTop:
                  viewMode === m
                    ? "3px solid #ffd98a"
                    : "3px solid transparent",
                background: "transparent",
              }}
            >
              {m === "top" ? "Top" : "3D"}
            </button>
          ))}
        </div>
        <div className="flex flex-1 items-center justify-end gap-2">
          <button
            type="button"
            onClick={undo}
            disabled={undoStack.length === 0}
            aria-label="Undo"
            title="Undo"
            className="flex items-center justify-center"
            style={{
              width: 34,
              height: 34,
              borderRadius: 8,
              background: "rgba(20,16,8,0.72)",
              color: undoStack.length === 0 ? "#8f887a" : "#f2ecd9",
              opacity: undoStack.length === 0 ? 0.5 : 1,
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 14 4 9l5-5" />
              <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
            </svg>
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={redoStack.length === 0}
            aria-label="Redo"
            title="Redo"
            className="flex items-center justify-center"
            style={{
              width: 34,
              height: 34,
              borderRadius: 8,
              background: "rgba(20,16,8,0.72)",
              color: redoStack.length === 0 ? "#8f887a" : "#f2ecd9",
              opacity: redoStack.length === 0 ? 0.5 : 1,
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m15 14 5-5-5-5" />
              <path d="M20 9H10a6 6 0 0 0 0 12h3" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => {
              if (viewMode === "3d") setCamResetNonce((n) => n + 1);
              else resetView();
            }}
            aria-label="Reset view"
            title="Reset view"
            className="flex items-center justify-center"
            style={{
              width: 34,
              height: 34,
              borderRadius: 8,
              background: "rgba(20,16,8,0.72)",
              color: "#f2ecd9",
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => setGridOn((g) => !g)}
            aria-label="Toggle grid"
            aria-pressed={gridOn}
            title="Grid"
            className="flex items-center justify-center"
            style={{
              width: 34,
              height: 34,
              borderRadius: 8,
              background: "rgba(20,16,8,0.72)",
              color: gridOn ? "#ffd98a" : "#8f887a",
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M3 9h18M3 15h18M9 3v18M15 3v18M3 3h18v18H3z" />
            </svg>
          </button>
          {selectedId != null && (
            <button
              type="button"
              onClick={removeSelected}
              aria-label="Remove selected piece"
              title="Remove piece"
              className="flex items-center justify-center"
              style={{
                width: 34,
                height: 34,
                borderRadius: 8,
                background: "rgba(90,20,16,0.8)",
                color: "#ffd9d0",
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
              </svg>
            </button>
          )}
        </div>
      </header>

      {viewMode === "3d" ? (
        <Garage3D
          placements={placements}
          resetNonce={camResetNonce}
          onMovePiece={move3DMutation}
        />
      ) : (
        <div className="relative min-h-0 flex-1">
          <div
            ref={containerRef}
            className="absolute inset-0"
            style={{ touchAction: "none" }}
            {...canvasHandlers}
          >
            {isPending ? (
              <div className="flex h-full items-center justify-center text-sm text-neutral-400">
                Loading your garage…
              </div>
            ) : isError ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-neutral-300">
                <span>Couldn’t load your garage plan.</span>
                <button
                  type="button"
                  onClick={refetch}
                  className="rounded bg-neutral-700 px-3 py-1.5"
                >
                  Try again
                </button>
              </div>
            ) : size && view ? (
              <svg
                width={size.w}
                height={size.h}
                className="block"
                style={{ background: "#141210" }}
              >
                <defs>
                  <clipPath id="roomClip">
                    <rect x={0} y={0} width={WORLD_W} height={WORLD_H} />
                  </clipPath>
                </defs>
                <g
                  transform={`translate(${view.tx} ${view.ty}) scale(${view.scale})`}
                >
                  <g transform={`rotate(${view.rot} ${CX} ${CY})`}>
                    {/* The room: epoxy floor stretched once over the
                        whole floor, walls as the border band. */}
                    <rect
                      x={-0.45}
                      y={-0.45}
                      width={WORLD_W + 0.9}
                      height={WORLD_H + 0.9}
                      fill="#efe9dd"
                    />
                    <image
                      href={EPOXY_TEXTURE_URI}
                      x={0}
                      y={0}
                      width={WORLD_W}
                      height={WORLD_H}
                      preserveAspectRatio="none"
                    />
                    {gridOn && (
                      <g clipPath="url(#roomClip)">
                        <path
                          d={GRID_MINOR}
                          stroke="#4a4436"
                          strokeWidth={0.035}
                          opacity={0.55}
                          fill="none"
                        />
                        {halfGridVisible && (
                          <path
                            d={GRID_HALF}
                            stroke="#4a4436"
                            strokeWidth={0.018}
                            opacity={0.35}
                            fill="none"
                          />
                        )}
                      </g>
                    )}
                    <GarageFixedContext />
                    {/* Placed pieces. */}
                    {placements.map((p) => {
                      const def = defOf(p.plantType);
                      const t = liveOf(p);
                      const armedNow = armedRef.current;
                      const isSel =
                        p.id === selectedId ||
                        (armedNow?.mode === "stack" &&
                          armedNow.pieceId === p.id) ||
                        (armedNow?.mode === "group" &&
                          armedNow.members.includes(p.id));
                      const w = p.w ?? def.w;
                      const d = p.d ?? def.d;
                      const hw = w / 2;
                      const hh = d / 2;
                      return (
                        <g
                          key={p.id}
                          ref={(el) => {
                            if (el) plantEls.current.set(p.id, el);
                            else plantEls.current.delete(p.id);
                          }}
                          data-plant-id={p.id}
                          transform={`translate(${t.x} ${
                            WORLD_H - t.y
                          }) rotate(${t.rot})${
                            p.id === popId ? " scale(1.08)" : ""
                          }`}
                          style={{
                            cursor: gesturing ? "grabbing" : "grab",
                          }}
                        >
                          <rect
                            x={-hw - 0.3}
                            y={-hh - 0.3}
                            width={w + 0.6}
                            height={d + 0.6}
                            fill="transparent"
                          />
                          <rect
                            x={-hw}
                            y={-hh}
                            width={w}
                            height={d}
                            fill={def.fill}
                            stroke={isSel ? "#ffd98a" : def.ring}
                            strokeWidth={isSel ? 0.07 : 0.035}
                          />
                          {def.kind === "bench" ? (
                            /* Plan face: seat with the back strip along
                               the rear edge. */
                            <g stroke="#f4efdd" opacity={0.9}>
                              <rect
                                x={-hw}
                                y={-hh}
                                width={w}
                                height={d * 0.24}
                                fill="rgba(120,78,38,0.55)"
                                strokeWidth={0.03}
                              />
                              <path
                                d={`M${-hw} ${-hh + d * 0.24}h${w}`}
                                strokeWidth={0.035}
                              />
                            </g>
                          ) : def.kind === "drawerTable" ? null : (
                            /* The side table's plan face is its plain
                               wood top — no glyph. */
                            <g
                              transform={`translate(${-hw} ${-hh}) scale(${
                                w / 24
                              } ${d / 24})`}
                              color="#f4efdd"
                              opacity={0.9}
                            >
                              <ComponentGlyph
                                kind={def.kind}
                                strokeWidth={1.4}
                                stackCount={def.stackCount}
                              />
                            </g>
                          )}
                          {def.stackCount && (
                            <text
                              x={hw - 0.06}
                              y={hh - 0.07}
                              textAnchor="end"
                              fontSize={0.34}
                              fontWeight={700}
                              fill="#f4efdd"
                              stroke="rgba(10,10,12,0.85)"
                              strokeWidth={0.05}
                              paintOrder="stroke"
                              style={{ pointerEvents: "none" }}
                            >
                              {`×${def.stackCount}`}
                            </text>
                          )}
                          {isSel && (
                            <rect
                              x={-hw - 0.14}
                              y={-hh - 0.14}
                              width={w + 0.28}
                              height={d + 0.28}
                              fill="none"
                              stroke="#ffd98a"
                              strokeWidth={0.03}
                              strokeDasharray="0.18 0.12"
                              opacity={0.9}
                            />
                          )}
                        </g>
                      );
                    })}
                  </g>
                </g>
              </svg>
            ) : null}
          </div>
          {panel &&
            (() => {
              const piece = placements.find((q) => q.id === panel.pieceId);
              if (!piece) return null;
              const grouped = piece.groupId != null;
              const btnStyle = {
                width: 44,
                height: 44,
                borderRadius: 5,
                background: "rgba(255,255,255,0.08)",
                color: "#f2ecd9",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              } as const;
              return (
                <div
                  className="absolute z-[45] flex"
                  style={{
                    left: panel.x,
                    top: panel.y,
                    background: "rgba(0,0,0,0.85)",
                    borderRadius: 5,
                    border: "1px solid rgba(255,255,255,0.18)",
                    padding: 6,
                    gap: 6,
                    transform: "translate(-50%, -100%)",
                    animation:
                      "holdPanelIn 220ms cubic-bezier(.2,1.6,.4,1)",
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <style>
                    {`@keyframes holdPanelIn{from{transform:translate(-50%,-100%) scale(.6);opacity:0}60%{transform:translate(-50%,-100%) scale(1.08);opacity:1}to{transform:translate(-50%,-100%) scale(1);opacity:1}}`}
                  </style>
                  <button
                    type="button"
                    aria-label="Stack"
                    title="Stack"
                    onClick={() => armStack(piece.id)}
                    style={btnStyle}
                  >
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 3 21 8l-9 5-9-5 9-5Z" />
                      <path d="m3 13 9 5 9-5" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    aria-label={grouped ? "Ungroup" : "Group"}
                    title={grouped ? "Ungroup" : "Group"}
                    onClick={() =>
                      grouped ? ungroupPiece(piece.id) : armGroup(piece.id)
                    }
                    style={btnStyle}
                  >
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
                      <path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
                      {grouped && <path d="M4 4l16 16" />}
                    </svg>
                  </button>
                </div>
              );
            })()}
        </div>
      )}

      {/* Drawer backdrop + panel + pull handle (top view only, the
          cloned app's machinery). */}
      {viewMode === "top" && (
        <>
          {drawerOpen || drawerDrag != null ? (
            <div
              className="fixed inset-0 z-40"
              style={{ background: "rgba(0,0,0,0.35)" }}
              onPointerDown={(e) => onDrawerDragDown(e, true)}
              {...drawerDragHandlers}
              onClick={() => {
                if (suppressBackdropClick.current) {
                  suppressBackdropClick.current = false;
                  return;
                }
                setDrawerOpen(false);
              }}
            />
          ) : null}
          <aside
            className="fixed bottom-0 left-0 top-0 z-50 flex flex-col"
            style={{
              width: drawerWidthPx,
              background: "rgba(0,0,0,0.85)",
              transform: `translateX(${
                drawerDrag != null
                  ? drawerDrag
                  : drawerOpen
                    ? 0
                    : -drawerWidthPx
              }px)`,
              transition: drawerDrag != null ? "none" : "transform 180ms ease",
              visibility:
                drawerOpen || drawerDrag != null ? "visible" : "hidden",
            }}
            aria-hidden={!drawerOpen}
          >
            <div
              className="flex items-center justify-between px-3"
              style={{ height: HEADER_H, flex: "0 0 auto" }}
            >
              <span
                style={{ fontSize: 12, fontWeight: 700, color: "#f2ecd9" }}
              >
                Components
              </span>
              <button
                type="button"
                aria-label="Close drawer"
                onClick={() => setDrawerOpen(false)}
                style={{ color: "#f2ecd9", fontSize: 16, lineHeight: 1 }}
              >
                ×
              </button>
            </div>
            <div
              className="min-h-0 flex-1 overflow-y-auto"
              style={{ touchAction: "pan-y" }}
            >
              {renderSection("Components", COMPONENTS)}
            </div>
          </aside>
          {!drawerOpen && (
            <button
              type="button"
              aria-label="Open components drawer"
              onPointerDown={(e) => onDrawerDragDown(e, false)}
              {...drawerDragHandlers}
              onClick={() => {
                if (suppressHandleClick.current) {
                  suppressHandleClick.current = false;
                  return;
                }
                setDrawerOpen(true);
              }}
              className="fixed left-0 top-1/2 z-40 flex items-center justify-center"
              style={{
                transform: "translateY(-50%)",
                width: 22,
                height: 64,
                background: "rgba(10,10,10,0.55)",
                color: "rgba(255,255,255,0.15)",
                borderRadius: "0 8px 8px 0",
                fontSize: 15,
              }}
            >
              ›
            </button>
          )}
        </>
      )}

      {/* Drag-out ghost. */}
      {ghost && (
        <div
          className="pointer-events-none fixed z-[60] flex flex-col items-center justify-center"
          style={{
            left: ghost.x,
            top: ghost.y,
            transform: "translate(-50%, -50%)",
            width: 64,
            height: 64,
            borderRadius: 8,
            background: "rgba(20,16,8,0.85)",
            border: "1px solid #ffd98a",
          }}
        >
          <ComponentIcon
            kind={defOf(ghost.type).kind}
            size={30}
            color="#f2ecd9"
            stackCount={defOf(ghost.type).stackCount}
          />
          <span
            style={{
              fontSize: 8,
              color: "#f2ecd9",
              textAlign: "center",
              lineHeight: 1.1,
              padding: "0 2px",
            }}
          >
            {ghost.type}
          </span>
        </div>
      )}

      {/* Save-failure banner. */}
      {saveError && (
        <div
          className="fixed bottom-3 left-1/2 z-[70] -translate-x-1/2 rounded px-3 py-1.5"
          style={{
            background: "rgba(90,20,16,0.92)",
            color: "#ffd9d0",
            fontSize: 12,
          }}
          role="alert"
        >
          {saveError}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The fixed garage context, drawn in plan coordinates (u = feet east
// from the house wall, v = feet SOUTH from the back wall — the SVG
// plan frame, so a fixture at plan y becomes v = WORLD_H − y, and its
// rect's top edge is v − d). Never interactive: pointer-events none.
// ---------------------------------------------------------------------------

function GarageFixedContext() {
  const v = (y: number) => WORLD_H - y;
  const F = FIXTURES;
  const ink = "#4c4636";
  const fixtureFill = "#ddd6c4";
  return (
    <g pointerEvents="none">
      {/* Wire racks: high along the house wall, wrapping onto the
          back wall, plus the shorter lower shelf on the back wall. */}
      <g stroke="#7a7f85" strokeWidth={0.05} fill="none" opacity={0.9}>
        <path d={`M0.45 ${v(0.6)} V${v(20.4)} H9`} />
        <path d={`M0.75 ${v(0.6)} V${v(20.1)} H9`} strokeWidth={0.03} />
        <path d="M0.1 0.78 H6.4" />
        <path d="M0.1 1.08 H6.4" strokeWidth={0.03} />
      </g>

      {/* Water-heater platform + the heater itself. */}
      <rect
        x={F.platform.x}
        y={v(F.platform.y + F.platform.d)}
        width={F.platform.w}
        height={F.platform.d}
        fill="#b8b2a4"
        stroke={ink}
        strokeWidth={0.04}
      />
      <circle
        cx={F.waterHeater.cx}
        cy={v(F.waterHeater.cy)}
        r={F.waterHeater.r}
        fill="#e8e4da"
        stroke={ink}
        strokeWidth={0.04}
      />
      <text
        x={F.waterHeater.cx}
        y={v(F.waterHeater.cy)}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={0.55}
        fill={ink}
        fontWeight={700}
      >
        WH
      </text>

      {/* Fridge (stainless, side-by-side split). */}
      <rect
        x={F.fridge.x}
        y={v(F.fridge.y + F.fridge.d)}
        width={F.fridge.w}
        height={F.fridge.d}
        fill="#ccd1d6"
        stroke="#7d838a"
        strokeWidth={0.04}
      />
      <line
        x1={F.fridge.w / 2}
        y1={v(F.fridge.y + F.fridge.d)}
        x2={F.fridge.w / 2}
        y2={v(F.fridge.y)}
        stroke="#7d838a"
        strokeWidth={0.035}
      />
      <text
        x={F.fridge.w / 2}
        y={v(F.fridge.y + F.fridge.d / 2)}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={0.52}
        fill="#4c4636"
        fontWeight={700}
      >
        FRIDGE
      </text>

      {/* Utility sink. */}
      <rect
        x={F.sink.x}
        y={v(F.sink.y + F.sink.d)}
        width={F.sink.w}
        height={F.sink.d}
        fill="#e3e6e8"
        stroke={ink}
        strokeWidth={0.04}
      />
      <rect
        x={0.3}
        y={v(F.sink.y + F.sink.d) + 0.3}
        width={F.sink.w - 0.6}
        height={F.sink.d - 0.6}
        fill="none"
        stroke="#9aa2a8"
        strokeWidth={0.035}
      />
      <text
        x={F.sink.w / 2}
        y={v(F.sink.y + F.sink.d / 2)}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={0.5}
        fill={ink}
        fontWeight={700}
      >
        SINK
      </text>

      {/* Chest freezer + the two gray panels on the wall over it. */}
      <rect
        x={F.freezer.x}
        y={v(F.freezer.y + F.freezer.d)}
        width={F.freezer.w}
        height={F.freezer.d}
        fill="#eef0f2"
        stroke="#9aa0a6"
        strokeWidth={0.04}
      />
      <line
        x1={0}
        y1={v(F.freezer.y + F.freezer.d) + 0.35}
        x2={F.freezer.w}
        y2={v(F.freezer.y + F.freezer.d) + 0.35}
        stroke="#9aa0a6"
        strokeWidth={0.03}
      />
      <text
        transform={`translate(${F.freezer.w / 2} ${v(
          F.freezer.y + F.freezer.d / 2,
        )}) rotate(-90)`}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={0.52}
        fill="#4c4636"
        fontWeight={700}
      >
        FREEZER
      </text>
      {[0, 1].map((i) => (
        <g key={i}>
          <rect
            x={0.02}
            y={v(F.freezer.y + 2.6 - i * 1.35)}
            width={0.3}
            height={1.15}
            fill="#6f7276"
            stroke="#54575b"
            strokeWidth={0.02}
          />
          <text
            transform={`translate(0.17 ${v(
              F.freezer.y + 2.02 - i * 1.35,
            )}) rotate(-90)`}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={0.26}
            fill="#e8e4da"
          >
            PNL
          </text>
        </g>
      ))}

      {/* Shoe rack. */}
      <rect
        x={F.shoeRack.x}
        y={v(F.shoeRack.y + F.shoeRack.d)}
        width={F.shoeRack.w}
        height={F.shoeRack.d}
        fill={fixtureFill}
        stroke={ink}
        strokeWidth={0.035}
      />
      {[0.6, 1.25, 1.9].map((off) => (
        <line
          key={off}
          x1={0.08}
          y1={v(F.shoeRack.y + off)}
          x2={F.shoeRack.w - 0.08}
          y2={v(F.shoeRack.y + off)}
          stroke={ink}
          strokeWidth={0.025}
          opacity={0.6}
        />
      ))}

      {/* Entry door at the back corner of the house wall: leaf line
          + swing arc. */}
      <path
        d={`M0 ${v(ENTRY_DOOR.hingeY)} A${ENTRY_DOOR.leaf} ${ENTRY_DOOR.leaf} 0 0 1 ${ENTRY_DOOR.leaf} ${v(ENTRY_DOOR.hingeY - ENTRY_DOOR.leaf)}`}
        fill="none"
        stroke={ink}
        strokeWidth={0.035}
        opacity={0.75}
      />
      <line
        x1={0}
        y1={v(ENTRY_DOOR.hingeY)}
        x2={ENTRY_DOOR.leaf * 0.72}
        y2={v(ENTRY_DOOR.hingeY - ENTRY_DOOR.leaf * 0.72)}
        stroke={ink}
        strokeWidth={0.09}
      />

      {/* Windows on the window wall: bright bands in the wall line. */}
      {WINDOWS.map((w) => (
        <line
          key={w.y0}
          x1={WORLD_W}
          y1={v(w.y1)}
          x2={WORLD_W}
          y2={v(w.y0)}
          stroke="#bcd3e0"
          strokeWidth={0.3}
        />
      ))}

      {/* Garage door: white paneled band across the bottom wall. */}
      <g>
        <rect
          x={GARAGE_DOOR.x0}
          y={WORLD_H - 0.28}
          width={GARAGE_DOOR.x1 - GARAGE_DOOR.x0}
          height={0.28}
          fill="#f4f1e8"
          stroke="#8a8578"
          strokeWidth={0.03}
        />
        {[0.25, 0.5, 0.75].map((f) => (
          <line
            key={f}
            x1={GARAGE_DOOR.x0 + (GARAGE_DOOR.x1 - GARAGE_DOOR.x0) * f}
            y1={WORLD_H - 0.28}
            x2={GARAGE_DOOR.x0 + (GARAGE_DOOR.x1 - GARAGE_DOOR.x0) * f}
            y2={WORLD_H}
            stroke="#b9b3a2"
            strokeWidth={0.025}
          />
        ))}
      </g>

      {/* Outlets — exactly 5, ⚡ always shown. */}
      {OUTLETS.map((o, i) => {
        const inward =
          o.x === 0
            ? { dx: 0.55, dy: 0 }
            : o.x === WORLD_W
              ? { dx: -0.55, dy: 0 }
              : { dx: 0, dy: 0.55 };
        return (
          <text
            key={i}
            x={o.x + inward.dx}
            y={v(o.y) + inward.dy}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={0.8}
            fill="#c77400"
          >
            ⚡
          </text>
        );
      })}
    </g>
  );
}
