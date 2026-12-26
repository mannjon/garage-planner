"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { componentByType, type ComponentDef } from "./components";
import { EPOXY_TEXTURE_URI } from "../lib/epoxy";

// ---------------------------------------------------------------------------
// The 3D view — the cloned Yard Planner's Yard3D machinery with the
// yard's scene (parcel, aerial, sun, plant models) replaced by the
// garage room. What carries over unchanged in kind: the perspective
// camera on a target/spherical orbit, the ground-grab one-finger
// pan (the finger drags the floor itself), the two-finger session
// (pinch zooms, twist turns the azimuth, a vertical pair-slide
// tilts), the inert leftover finger, and render-on-demand. Its
// 3D is this perspective orbit.
//
// Plan → three mapping: plan x (east) → three +X from room center;
// plan y (north) → three −Z; heights → +Y. Plan rotation is
// clockwise seen from above, three's rotation.y is the opposite
// sense, so placed pieces use rotation.y = −rot.
// ---------------------------------------------------------------------------

const WORLD_W = 244 / 12;
const WORLD_H = 247 / 12;
/** Wall height — never specified in Jonathan's documents. Ruled
    2026-12-06: "use best judgement," minimum 9', no roof modeled,
    and the high wire shelves (with buckets stored on top, per his
    photo) must clear. 10' is the best-judgement value under that
    ruling — NOT a number he specified; a standard 6'8" door is the
    scale reference. */
const WALL_H = 10;
const WALL_T = 0.4;

interface PlacedLike {
  id: number;
  plantType: string;
  x: number;
  y: number;
  /** Elevation above the floor in feet (the up/down axis). */
  z: number;
  rot: number;
  /** Shared group id (stack/group); null = ungrouped. */
  groupId: string | null;
  w: number | null;
  d: number | null;
}

const toThree = (x: number, y: number): [number, number] => [
  x - WORLD_W / 2,
  WORLD_H / 2 - y,
];

function mat(color: number, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...opts });
}

function box(
  w: number,
  h: number,
  d: number,
  material: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** One placed piece's 3D build, by kind — plain geometry in the
    piece's real footprint and height (no external models exist in
    the cloned app for these; the yard's GLB library was yard
    content and is not here). */
function buildPiece(def: ComponentDef): THREE.Group {
  const g = new THREE.Group();
  const w = def.w;
  const d = def.d;
  const h = def.h;
  switch (def.kind) {
    case "shelfPlastic":
    case "shelfMetal": {
      const metal = def.kind === "shelfMetal";
      const postM = mat(metal ? 0xb9bdc2 : 0x333338, {
        metalness: metal ? 0.7 : 0.1,
        roughness: metal ? 0.4 : 0.8,
      });
      const shelfM = mat(metal ? 0x9ea3a9 : 0x3a3a3e, {
        metalness: metal ? 0.6 : 0.1,
        roughness: metal ? 0.45 : 0.8,
      });
      const px = w / 2 - 0.07;
      const pz = d / 2 - 0.07;
      for (const sx of [-1, 1])
        for (const sz of [-1, 1])
          g.add(box(0.09, h, 0.09, postM, sx * px, h / 2, sz * pz));
      const tiers = 5;
      for (let i = 0; i < tiers; i++) {
        const y = 0.12 + (h - 0.25) * (i / (tiers - 1));
        g.add(box(w, 0.07, d, shelfM, 0, y, 0));
      }
      break;
    }
    case "bin": {
      g.add(box(w, h - 0.16, d, mat(0x17171a, { roughness: 0.6 }), 0, (h - 0.16) / 2, 0));
      g.add(box(w + 0.07, 0.17, d + 0.07, mat(0xf2b705, { roughness: 0.5 }), 0, h - 0.085, 0));
      break;
    }
    case "angledBin": {
      // Side profile: tall back, sloping mouth down to a front lip.
      // A pre-stacked piece repeats the single bin per level.
      const levels = def.stackCount ?? 1;
      const lh = h / levels;
      const shape = new THREE.Shape();
      shape.moveTo(-d / 2, 0);
      shape.lineTo(d / 2, 0);
      shape.lineTo(d / 2, lh);
      shape.lineTo(-d / 2 + 0.06, lh * 0.52);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: w,
        bevelEnabled: false,
      });
      const material = mat(0x1b1b1f, { roughness: 0.65 });
      for (let i = 0; i < levels; i++) {
        const m = new THREE.Mesh(geo, material);
        m.castShadow = true;
        m.receiveShadow = true;
        // Extrude runs +Z from the shape plane; rotate so the profile
        // lies in the depth plane and the width spans X.
        m.rotation.y = Math.PI / 2;
        m.position.x = w / 2;
        m.position.y = i * lh;
        g.add(m);
      }
      break;
    }
    case "workbench": {
      const wood = mat(0xa97c50, { roughness: 0.7 });
      const frame = mat(0x4a4a4e, { metalness: 0.4, roughness: 0.5 });
      g.add(box(w, 0.16, d, wood, 0, h - 0.08, 0));
      const px = w / 2 - 0.12;
      const pz = d / 2 - 0.12;
      for (const sx of [-1, 1])
        for (const sz of [-1, 1])
          g.add(box(0.11, h - 0.16, 0.11, frame, sx * px, (h - 0.16) / 2, sz * pz));
      g.add(box(w - 0.3, 0.08, d - 0.3, frame, 0, 0.55, 0));
      g.add(box(w * 0.42, 0.5, 0.08, frame, 0, h - 0.45, d / 2 - 0.06));
      break;
    }
    case "drawerTable": {
      // Oak 2-drawer side table: body, top slab, two drawer fronts
      // with slot handles on the front (+Z) face, plinth base.
      const oak = mat(0xa9743f, { roughness: 0.65 });
      const oakLight = mat(0xba854c, { roughness: 0.6 });
      const slot = mat(0x4a3319, { roughness: 0.8 });
      g.add(box(w - 0.08, 0.14, d - 0.08, oak, 0, 0.07, 0));
      g.add(box(w, h - 0.2, d, oak, 0, 0.14 + (h - 0.2) / 2, 0));
      g.add(box(w + 0.06, 0.09, d + 0.06, oakLight, 0, h - 0.045, 0));
      const dh = (h - 0.34) / 2;
      for (let i = 0; i < 2; i++) {
        const cy = 0.2 + dh * (i + 0.5);
        g.add(box(w - 0.16, dh - 0.07, 0.05, oakLight, 0, cy, d / 2 + 0.01));
        g.add(box(0.42, 0.06, 0.04, slot, 0, cy + dh / 2 - 0.16, d / 2 + 0.045));
      }
      break;
    }
    case "ladderMulti": {
      // Folded multi-position ladder standing: two aluminum rail
      // pairs, rungs across the front pair, red hinge caps on top.
      const alu = mat(0xc9ced4, { metalness: 0.7, roughness: 0.35 });
      const red = mat(0xc63a2e, { roughness: 0.5 });
      const px = w / 2 - 0.09;
      const pz = d / 2 - 0.09;
      for (const sx of [-1, 1])
        for (const sz of [-1, 1])
          g.add(box(0.13, h, 0.13, alu, sx * px, h / 2, sz * pz));
      const rungs = 6;
      for (let i = 0; i < rungs; i++) {
        const y = 0.55 + (h - 1.1) * (i / (rungs - 1));
        g.add(box(w - 0.18, 0.09, 0.09, alu, 0, y, pz));
        g.add(box(w - 0.18, 0.09, 0.09, alu, 0, y, -pz));
      }
      for (const sx of [-1, 1])
        g.add(box(0.17, 0.22, d - 0.05, red, sx * px, h - 0.11, 0));
      break;
    }
    case "ladderStep": {
      // Open 3-step ladder: A-frame legs, three steps, top handle.
      const frame = mat(0x8b9096, { metalness: 0.5, roughness: 0.45 });
      const stepM = mat(0xb9bdc2, { metalness: 0.4, roughness: 0.5 });
      const px = w / 2 - 0.08;
      const lean = Math.atan2(d / 2 - 0.18, h - 0.55);
      const legLen = Math.hypot(h - 0.55, d / 2 - 0.18);
      for (const sx of [-1, 1]) {
        const front = box(0.1, legLen, 0.07, frame, sx * px, (h - 0.55) / 2, (d / 2 - 0.18) / 2);
        front.rotation.x = lean;
        g.add(front);
        const back = box(0.1, legLen, 0.07, frame, sx * px, (h - 0.55) / 2, -(d / 2 - 0.18) / 2);
        back.rotation.x = -lean;
        g.add(back);
        g.add(box(0.08, 0.6, 0.07, frame, sx * px, h - 0.3, 0));
      }
      g.add(box(w - 0.1, 0.09, 0.09, frame, 0, h - 0.05, 0));
      for (let i = 0; i < 3; i++) {
        const t = (i + 1) / 3.6;
        const y = (h - 0.55) * t;
        const z = (d / 2 - 0.18) * (1 - t);
        g.add(box(w - 0.16, 0.06, 0.62, stepM, 0, y, z - 0.16));
      }
      break;
    }
    case "bench": {
      // Pine bench: seat at ~18", scalloped back panel, side legs.
      const pine = mat(0xbd8a52, { roughness: 0.7 });
      const pineDark = mat(0xa97742, { roughness: 0.75 });
      const seatY = 1.5;
      g.add(box(w, 0.13, d, pine, 0, seatY - 0.065, 0));
      for (const sx of [-1, 1])
        g.add(box(0.12, seatY - 0.13, d - 0.1, pineDark, sx * (w / 2 - 0.12), (seatY - 0.13) / 2, 0));
      g.add(box(w - 0.24, 0.35, 0.08, pineDark, 0, seatY - 0.32, d / 2 - 0.09));
      // Scalloped back: extruded profile with three arcs on top.
      const shape = new THREE.Shape();
      const hw = w / 2;
      shape.moveTo(-hw, seatY - 0.13);
      shape.lineTo(-hw, h - 0.3);
      const arcs = 3;
      const seg = w / arcs;
      for (let i = 0; i < arcs; i++) {
        const x0 = -hw + seg * i;
        shape.quadraticCurveTo(x0 + seg / 2, h + 0.18, x0 + seg, h - 0.3);
      }
      shape.lineTo(hw, seatY - 0.13);
      shape.closePath();
      const back = new THREE.Mesh(
        new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false }),
        pine,
      );
      back.castShadow = true;
      back.receiveShadow = true;
      back.position.z = -d / 2;
      g.add(back);
      break;
    }
    case "closetCubby": {
      // White built-in closet unit: side/top/back panels, hanging
      // rod in the upper section, shelves below, open front (+Z).
      const white = mat(0xf2f2f4, { roughness: 0.6 });
      const rodM = mat(0xb9bdc2, { metalness: 0.7, roughness: 0.35 });
      const t = 0.09;
      for (const sx of [-1, 1])
        g.add(box(t, h, d, white, sx * (w / 2 - t / 2), h / 2, 0));
      g.add(box(w, t, d, white, 0, h - t / 2, 0));
      g.add(box(w, h, 0.05, white, 0, h / 2, -d / 2 + 0.025));
      const midY = h * 0.52;
      g.add(box(w - t * 2, t, d - 0.06, white, 0, midY, 0));
      for (const f of [0.18, 0.35])
        g.add(box(w - t * 2, t, d - 0.06, white, 0, h * f, 0));
      g.add(box(w - t * 2, t, d - 0.06, white, 0, t / 2 + 0.02, 0));
      const rod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, w - t * 2, 12),
        rodM,
      );
      rod.rotation.z = Math.PI / 2;
      rod.position.set(0, h - 0.42, 0.05);
      rod.castShadow = true;
      g.add(rod);
      break;
    }
    case "hookRack": {
      // Wooden rail with five metal hooks, as pictured.
      const wood = mat(0xa9743f, { roughness: 0.65 });
      const hookM = mat(0xc9ced4, { metalness: 0.75, roughness: 0.3 });
      g.add(box(w, h * 0.62, d, wood, 0, h * 0.69, 0));
      for (let i = 0; i < 5; i++) {
        const x = -w / 2 + (w / 5) * (i + 0.5);
        g.add(box(0.05, h * 0.55, 0.05, hookM, x, h * 0.32, d / 2 - 0.04));
        g.add(box(0.05, 0.05, 0.22, hookM, x, h * 0.1, d / 2 + 0.06));
        g.add(box(0.05, h * 0.3, 0.05, hookM, x, h * 0.22, d / 2 + 0.16));
      }
      break;
    }
    default: {
      g.add(box(w, h, d, mat(0x6a6a70), 0, h / 2, 0));
    }
  }
  return g;
}

/** The fixed room: walls, garage door, windows, entry door, the
    house-wall fixtures, panels, wire racks and outlet plates —
    the same settled layout the Top view draws. */
function buildRoom(scene: THREE.Scene) {
  const wallM = mat(0xefe9dd, { roughness: 0.95 });
  const W = WORLD_W;
  const H = WORLD_H;
  // Walls (boxes centered on the room edges).
  scene.add(box(W + WALL_T * 2, WALL_H, WALL_T, wallM, 0, WALL_H / 2, -H / 2 - WALL_T / 2)); // back
  scene.add(box(W + WALL_T * 2, WALL_H, WALL_T, wallM, 0, WALL_H / 2, H / 2 + WALL_T / 2)); // garage-door side
  scene.add(box(WALL_T, WALL_H, H, wallM, -W / 2 - WALL_T / 2, WALL_H / 2, 0)); // house
  scene.add(box(WALL_T, WALL_H, H, wallM, W / 2 + WALL_T / 2, WALL_H / 2, 0)); // window

  // Garage door: white paneled slab on the inside face, 16' wide.
  const doorM = mat(0xf4f1e8, { roughness: 0.8 });
  const gd = box(16, 7, 0.18, doorM, 0, 3.5, H / 2 - 0.1);
  scene.add(gd);
  for (let i = 1; i < 4; i++)
    scene.add(box(16, 0.05, 0.02, mat(0xb9b3a2), 0, (7 / 4) * i, H / 2 - 0.2));
  for (let i = 1; i < 4; i++)
    scene.add(box(0.05, 7, 0.02, mat(0xb9b3a2), -8 + 4 * i, 3.5, H / 2 - 0.2));

  // Windows on the window wall (larger near the garage-door end).
  const winM = mat(0xbcd3e0, { roughness: 0.25, metalness: 0.1 });
  for (const [y0, y1] of [
    [3, 8],
    [14, 17],
  ] as const) {
    const [, cz] = toThree(W, (y0 + y1) / 2);
    const win = box(0.1, 3.2, y1 - y0, winM, W / 2 + 0.02, 4.6, cz);
    win.castShadow = false;
    scene.add(win);
  }

  // Entry door on the house wall at the back corner.
  const [, entryZ] = toThree(0, WORLD_H - 1.5);
  scene.add(box(0.12, 6.8, 3, mat(0xefe9dd), -W / 2 + 0.04, 3.4, entryZ));

  // House-wall fixtures, garage-door end → back: platform + water
  // heater, fridge, sink, freezer (+ panels), shoe rack.
  const fx = (planX: number, planY: number) => toThree(planX, planY);
  {
    const [px, pz] = fx(1.15, 1.15);
    scene.add(box(2.3, 0.75, 2.3, mat(0xb8b2a4), px, 0.375, pz));
    const wh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 0.95, 4.2, 24),
      mat(0xe8e4da, { roughness: 0.5, metalness: 0.25 }),
    );
    wh.position.set(px, 0.75 + 2.1, pz);
    wh.castShadow = true;
    wh.receiveShadow = true;
    scene.add(wh);
  }
  {
    const [px, pz] = fx(1.25, 3.8);
    const fridge = box(2.5, 5.6, 3.0, mat(0xc9ced4, { metalness: 0.65, roughness: 0.35 }), px, 2.8, pz);
    scene.add(fridge);
    scene.add(box(0.03, 5.2, 0.04, mat(0x7d838a), px + 1.26, 2.8, pz));
  }
  {
    const [px, pz] = fx(1.0, 6.3);
    scene.add(box(2.0, 2.9, 2.0, mat(0xe3e6e8, { roughness: 0.5 }), px, 1.45, pz));
    scene.add(box(1.4, 0.1, 1.4, mat(0x9aa2a8), px, 2.93, pz));
  }
  {
    const [px, pz] = fx(1.1, 8.9);
    scene.add(box(2.2, 2.0, 3.2, mat(0xeef0f2, { roughness: 0.55 }), px, 1.0, pz));
    scene.add(box(2.24, 0.08, 3.24, mat(0x9aa0a6), px, 1.86, pz));
    // Two gray electrical panels on the wall above the freezer.
    for (const off of [0, 1]) {
      const [, panelZ] = fx(0, 8.9 + (off === 0 ? 0.85 : -0.85));
      scene.add(box(0.14, 1.9, 1.15, mat(0x6f7276, { metalness: 0.4, roughness: 0.5 }), -W / 2 + 0.08, 6.4, panelZ));
    }
  }
  {
    const [px, pz] = fx(0.6, 11.75);
    const rackM = mat(0xddd6c4);
    for (let i = 0; i < 3; i++)
      scene.add(box(1.2, 0.07, 2.5, rackM, px, 0.35 + i * 0.62, pz));
    scene.add(box(1.2, 1.7, 0.07, rackM, px, 0.85, pz - 1.22));
    scene.add(box(1.2, 1.7, 0.07, rackM, px, 0.85, pz + 1.22));
  }

  // Wire racks: high run along the house wall wrapping onto the
  // back wall, plus the shorter lower shelf on the back wall.
  const rackM = mat(0x8b9096, { metalness: 0.6, roughness: 0.45 });
  {
    const [, z0] = fx(0, 0.6);
    const [, z1] = fx(0, 20.4);
    const len = Math.abs(z0 - z1);
    scene.add(box(0.6, 0.07, len, rackM, -W / 2 + 0.45, 7.6, (z0 + z1) / 2));
    scene.add(box(9, 0.07, 0.6, rackM, -W / 2 + 4.5, 7.6, -H / 2 + 0.45));
    scene.add(box(6.4, 0.07, 0.6, rackM, -W / 2 + 3.2, 5.6, -H / 2 + 0.45));
  }

  // Outlet plates at the same five spots the Top view marks ⚡.
  const plateM = mat(0xf7f4ec, { roughness: 0.5 });
  const outlets: Array<[number, number, "back" | "win" | "house"]> = [
    [6, WORLD_H, "back"],
    [13.5, WORLD_H, "back"],
    [WORLD_W, 10.3, "win"],
    [0, 4.0, "house"],
    [0, 8.6, "house"],
  ];
  for (const [ox, oy, wall] of outlets) {
    const [cx, cz] = toThree(ox, oy);
    if (wall === "back") scene.add(box(0.55, 0.85, 0.06, plateM, cx, 1.3, -H / 2 + 0.05));
    else if (wall === "win") scene.add(box(0.06, 0.85, 0.55, plateM, W / 2 - 0.05, 1.3, cz));
    else scene.add(box(0.06, 0.85, 0.55, plateM, -W / 2 + 0.05, 1.3, cz));
  }
}

export function Garage3D({
  placements,
  matTiles,
  resetNonce,
  onMovePiece,
}: {
  placements: PlacedLike[];
  /** Painted Rubber Mat floor tiles (1' tile coordinates): each
      renders as a raised slab on the epoxy floor. Pieces standing
      on a mat do not change elevation — only the ground tile is
      raised. */
  matTiles?: Array<{ x: number; y: number }>;
  /** Bumped by the header's Reset view button while the 3D view is
      up: restores the orbit to its initial framing. */
  resetNonce?: number;
  /** A 3D axis-move drop: new plan position + elevation for one
      placement (the click-cycle move, Jonathan's order 2026-12-07). */
  onMovePiece?: (id: number, x: number, y: number, z: number) => void;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef({ placements, matTiles, onMovePiece });
  propsRef.current = { placements, matTiles, onMovePiece };
  const stateRef = useRef<{
    rebuild: (p: PlacedLike[], mats: Array<{ x: number; y: number }>) => void;
    resetCamera?: () => void;
  } | null>(null);

  useEffect(() => {
    stateRef.current?.rebuild(placements, matTiles ?? []);
  }, [placements, matTiles]);

  useEffect(() => {
    if (resetNonce) stateRef.current?.resetCamera?.();
  }, [resetNonce]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let disposed = false;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    mount.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.style.display = "block";

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x2e2e2e);

    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 300);
    // Orbit state (the cloned app's): a target plus spherical
    // azimuth / polar / distance.
    const orbit = {
      tx: 0,
      ty: 0,
      tz: 0,
      azim: 0,
      polar: 0.95,
      dist: 27,
    };
    const placeCamera = () => {
      const sp = Math.sin(orbit.polar);
      camera.position.set(
        orbit.tx + orbit.dist * sp * Math.sin(orbit.azim),
        orbit.ty + orbit.dist * Math.cos(orbit.polar),
        orbit.tz + orbit.dist * sp * Math.cos(orbit.azim),
      );
      camera.lookAt(orbit.tx, orbit.ty, orbit.tz);
    };

    // Lighting: a fixed indoor rig (the yard's sun is yard content).
    // Neutral white hemisphere at a bright indoor level — no blue
    // or brown tint casts — so the #EFE9DD walls read as the warm
    // off-white they are; the key light stays warm-neutral.
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8f8f8f, 1.4));
    const key = new THREE.DirectionalLight(0xfff2d8, 1.6);
    key.position.set(14, 20, 10);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -22;
    key.shadow.camera.right = 22;
    key.shadow.camera.top = 22;
    key.shadow.camera.bottom = -22;
    scene.add(key);

    // Floor: the epoxy texture stretched once over the whole room.
    const floorTex = new THREE.TextureLoader().load(EPOXY_TEXTURE_URI);
    floorTex.colorSpace = THREE.SRGBColorSpace;
    floorTex.anisotropy = 8;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_W, WORLD_H),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    buildRoom(scene);

    const piecesGroup = new THREE.Group();
    scene.add(piecesGroup);
    // Rubber Mat floor tiles: raised slabs sitting on the floor.
    const matsGroup = new THREE.Group();
    scene.add(matsGroup);
    const pieceGroups = new Map<number, THREE.Group>();

    // ---- click-cycle selection (Jonathan's order, 2026-12-07,
    // gate plan v3) ------------------------------------------------
    // A no-drag press on a piece cycles its move mode by one:
    // default → up/down → left/right → towards/away → default.
    // Dragging at all does NOT advance the mode; a drag moves the
    // piece only along the active mode's axis, half-foot snap on
    // every axis, stopped by the floor, the walls and the ceiling.
    // Clicking off a piece resets the count to default and clears
    // the selection; switching pieces starts the count over at
    // default. A drag with no active mode does nothing to any
    // piece — the view's gestures run exactly as they always have.
    type AxisMode = 0 | 1 | 2 | 3; // 0 default · 1 up/down · 2 left/right · 3 towards/away
    const MODE_COLORS = [0xffffff, 0xff3b30, 0x2f7bff, 0x2ecc71];
    const sel: { id: number | null; mode: AxisMode } = { id: null, mode: 0 };
    const selGroup = new THREE.Group();
    scene.add(selGroup);
    let selParts: {
      outline: THREE.LineSegments;
      sprite: THREE.Sprite | null;
      h: number;
    } | null = null;

    const makeIconTexture = (mode: AxisMode): THREE.Texture => {
      const c = document.createElement("canvas");
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext("2d")!;
      ctx.beginPath();
      ctx.arc(64, 64, 56, 0, Math.PI * 2);
      ctx.fillStyle = `#${MODE_COLORS[mode].toString(16).padStart(6, "0")}`;
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 9;
      ctx.lineCap = "round";
      const head = (x: number, y: number, ang: number) => {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(
          x - 20 * Math.cos(ang - 0.42),
          y - 20 * Math.sin(ang - 0.42),
        );
        ctx.moveTo(x, y);
        ctx.lineTo(
          x - 20 * Math.cos(ang + 0.42),
          y - 20 * Math.sin(ang + 0.42),
        );
        ctx.stroke();
      };
      ctx.beginPath();
      if (mode === 1) {
        ctx.moveTo(64, 28);
        ctx.lineTo(64, 100);
        ctx.stroke();
        head(64, 24, -Math.PI / 2);
        head(64, 104, Math.PI / 2);
      } else if (mode === 2) {
        ctx.moveTo(28, 64);
        ctx.lineTo(100, 64);
        ctx.stroke();
        head(24, 64, Math.PI);
        head(104, 64, 0);
      } else {
        ctx.moveTo(38, 90);
        ctx.lineTo(90, 38);
        ctx.stroke();
        head(34, 94, Math.PI * 0.75);
        head(94, 34, -Math.PI * 0.25);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    const positionSelVisual = (x: number, y: number, z: number) => {
      if (!selParts) return;
      const [cx, cz] = toThree(x, y);
      selParts.outline.position.set(cx, z + selParts.h / 2, cz);
      if (selParts.sprite)
        selParts.sprite.position.set(cx, z + selParts.h + 0.62, cz);
    };

    const updateSelVisual = () => {
      while (selGroup.children.length > 0) {
        const child = selGroup.children.pop()!;
        selGroup.remove(child);
        child.traverse((o) => {
          if (o instanceof THREE.LineSegments) {
            o.geometry.dispose();
            (o.material as THREE.Material).dispose();
          }
          if (o instanceof THREE.Sprite) {
            const m = o.material as THREE.SpriteMaterial;
            m.map?.dispose();
            m.dispose();
          }
        });
      }
      selParts = null;
      if (sel.id != null) {
        const p = propsRef.current.placements.find((q) => q.id === sel.id);
        if (p) {
          const def = componentByType(p.plantType);
          const outline = new THREE.LineSegments(
            new THREE.EdgesGeometry(
              new THREE.BoxGeometry(def.w + 0.08, def.h + 0.08, def.d + 0.08),
            ),
            new THREE.LineBasicMaterial({ color: MODE_COLORS[sel.mode] }),
          );
          outline.rotation.y = -THREE.MathUtils.degToRad(p.rot);
          selGroup.add(outline);
          let sprite: THREE.Sprite | null = null;
          if (sel.mode !== 0) {
            sprite = new THREE.Sprite(
              new THREE.SpriteMaterial({
                map: makeIconTexture(sel.mode),
                depthTest: false,
                transparent: true,
              }),
            );
            sprite.scale.set(0.95, 0.95, 1);
            sprite.renderOrder = 999;
            selGroup.add(sprite);
          }
          selParts = { outline, sprite, h: def.h };
          positionSelVisual(p.x, p.y, p.z);
        }
      }
      dirty = true;
    };

    const rebuild = (
      ps: PlacedLike[],
      mats: Array<{ x: number; y: number }>,
    ) => {
      // Mat tiles first: a dark slab about 1/2" thick per painted
      // 1' tile, full tile width so adjacent tiles read as one mat
      // area; edge tiles clamp to the room so nothing pokes through
      // a wall.
      while (matsGroup.children.length > 0) {
        const child = matsGroup.children.pop()!;
        matsGroup.remove(child);
        child.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.geometry.dispose();
            (o.material as THREE.Material).dispose();
          }
        });
      }
      const MAT_T = 0.5 / 12;
      for (const t of mats) {
        const w = Math.min(1, WORLD_W - t.x);
        const d = Math.min(1, WORLD_H - t.y);
        if (w <= 0 || d <= 0) continue;
        const [cx, cz] = toThree(t.x + w / 2, t.y + d / 2);
        const slab = box(
          w,
          MAT_T,
          d,
          mat(0x232326, { roughness: 0.95 }),
          cx,
          MAT_T / 2,
          cz,
        );
        slab.castShadow = false;
        matsGroup.add(slab);
      }
      while (piecesGroup.children.length > 0) {
        const child = piecesGroup.children.pop()!;
        piecesGroup.remove(child);
        child.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.geometry.dispose();
            (o.material as THREE.Material).dispose();
          }
        });
      }
      pieceGroups.clear();
      for (const p of ps) {
        const def = componentByType(p.plantType);
        const g = buildPiece(def);
        const [cx, cz] = toThree(p.x, p.y);
        g.position.set(cx, p.z, cz);
        g.rotation.y = -THREE.MathUtils.degToRad(p.rot);
        g.userData.placementId = p.id;
        piecesGroup.add(g);
        pieceGroups.set(p.id, g);
      }
      updateSelVisual();
      dirty = true;
    };
    stateRef.current = { rebuild };

    // ---- render on demand ---------------------------------------
    let dirty = true;
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (!dirty || disposed) return;
      dirty = false;
      placeCamera();
      renderer.render(scene, camera);
    };

    const resize = () => {
      const w = Math.max(1, mount.clientWidth);
      const h = Math.max(1, mount.clientHeight);
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      dirty = true;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(mount);
    loop();
    // Build the pieces that were already loaded when this view
    // mounted (later changes arrive through the effect above).
    rebuild(propsRef.current.placements, propsRef.current.matTiles ?? []);

    // ---- input: the cloned app's orbit gestures ------------------
    // One finger drags the FLOOR itself (ground-grab): the world
    // point under the finger stays under the finger. Two fingers:
    // pinch zooms, twist turns the azimuth, a vertical pair-slide
    // tilts the polar angle. When a two-finger gesture ends, the
    // leftover finger is inert until it lifts.
    const el = renderer.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    let mode: "idle" | "one" | "two" | "inert" = "idle";
    let grab: { x: number; z: number } | null = null;
    let two: {
      dist: number;
      angle: number;
      midY: number;
    } | null = null;

    const rayToFloor = (px: number, py: number): { x: number; z: number } | null => {
      const rect = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((px - rect.left) / rect.width) * 2 - 1,
        -(((py - rect.top) / rect.height) * 2 - 1),
      );
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      const t = -ray.ray.origin.y / ray.ray.direction.y;
      if (!Number.isFinite(t) || t < 0) return null;
      const p = ray.ray.origin.clone().add(ray.ray.direction.clone().multiplyScalar(t));
      return { x: p.x, z: p.z };
    };

    const clampOrbit = () => {
      orbit.dist = Math.min(48, Math.max(4, orbit.dist));
      orbit.polar = Math.min(1.45, Math.max(0.12, orbit.polar));
      orbit.tx = Math.min(WORLD_W / 2 + 4, Math.max(-WORLD_W / 2 - 4, orbit.tx));
      orbit.tz = Math.min(WORLD_H / 2 + 4, Math.max(-WORLD_H / 2 - 4, orbit.tz));
      orbit.ty = 0;
    };

    // Header Reset view in 3D: restore the orbit's initial framing
    // (the same values the orbit starts with on mount).
    const resetCamera = () => {
      orbit.tx = 0;
      orbit.ty = 0;
      orbit.tz = 0;
      orbit.azim = 0;
      orbit.polar = 0.95;
      orbit.dist = 27;
      clampOrbit();
      dirty = true;
    };
    if (stateRef.current) stateRef.current.resetCamera = resetCamera;

    // ---- click-cycle press tracking ------------------------------
    // A press still within TAP_SLOP px when it lifts is a click;
    // past it, it is a drag. Only a press on the SELECTED piece
    // while a mode is active can become an axis drag — every other
    // press keeps the view's existing gestures (the ground-grab
    // pan below), exactly as it always has been.
    const TAP_SLOP = 10;
    let pressCand: {
      pointerId: number;
      hitId: number | null;
      startX: number;
      startY: number;
    } | null = null;
    let axisDrag: {
      pointerId: number;
      id: number;
      mode: AxisMode;
      startX: number;
      startY: number;
      startZ: number;
      startClientX: number;
      startClientY: number;
      floorStart: { x: number; z: number } | null;
      /** Every group member's start position (just the piece itself
          when ungrouped): the drag previews the same delta on all. */
      members: Array<{ id: number; startX: number; startY: number; startZ: number }>;
      liveX: number;
      liveY: number;
      liveZ: number;
    } | null = null;

    const pickPiece = (px: number, py: number): number | null => {
      const rect = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((px - rect.left) / rect.width) * 2 - 1,
        -(((py - rect.top) / rect.height) * 2 - 1),
      );
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      const hits = ray.intersectObjects(piecesGroup.children, true);
      for (const hit of hits) {
        let o: THREE.Object3D | null = hit.object;
        while (o) {
          if (typeof o.userData.placementId === "number")
            return o.userData.placementId;
          o = o.parent;
        }
      }
      return null;
    };

    const snapHalfF = (v: number) => Math.round(v * 2) / 2;

    /** Keep a piece's rotated footprint inside the room (the wall
        limit): its plan position clamps so no part of it crosses a
        wall. */
    const clampToRoom = (
      p: PlacedLike,
      nx: number,
      ny: number,
    ): [number, number] => {
      const def = componentByType(p.plantType);
      const th = THREE.MathUtils.degToRad(p.rot);
      const hw =
        (Math.abs(Math.cos(th)) * def.w + Math.abs(Math.sin(th)) * def.d) / 2;
      const hd =
        (Math.abs(Math.sin(th)) * def.w + Math.abs(Math.cos(th)) * def.d) / 2;
      return [
        Math.min(WORLD_W - hw, Math.max(hw, nx)),
        Math.min(WORLD_H - hd, Math.max(hd, ny)),
      ];
    };

    const restoreAxisDrag = () => {
      if (!axisDrag) return;
      for (const m of axisDrag.members) {
        const g = pieceGroups.get(m.id);
        if (g) {
          const [tx, tz] = toThree(m.startX, m.startY);
          g.position.set(tx, m.startZ, tz);
        }
      }
      positionSelVisual(axisDrag.startX, axisDrag.startY, axisDrag.startZ);
      dirty = true;
    };

    const beginAxisDrag = (e: PointerEvent) => {
      if (!pressCand || pressCand.hitId == null) return;
      const p = propsRef.current.placements.find(
        (q) => q.id === pressCand!.hitId,
      );
      if (!p) return;
      axisDrag = {
        pointerId: e.pointerId,
        id: p.id,
        mode: sel.mode,
        startX: p.x,
        startY: p.y,
        startZ: p.z,
        startClientX: pressCand.startX,
        startClientY: pressCand.startY,
        floorStart: rayToFloor(pressCand.startX, pressCand.startY),
        members: (p.groupId
          ? propsRef.current.placements.filter((q) => q.groupId === p.groupId)
          : [p]
        ).map((q) => ({ id: q.id, startX: q.x, startY: q.y, startZ: q.z })),
        liveX: p.x,
        liveY: p.y,
        liveZ: p.z,
      };
    };

    const moveAxisDrag = (e: PointerEvent) => {
      if (!axisDrag) return;
      const ad = axisDrag;
      const p = propsRef.current.placements.find((q) => q.id === ad.id);
      if (!p) return;
      const def = componentByType(p.plantType);
      let nx = ad.startX;
      let ny = ad.startY;
      let nz = ad.startZ;
      if (ad.mode === 1) {
        // Up/down: screen travel → feet at the piece's own depth.
        const g = pieceGroups.get(ad.id);
        const dist = g ? camera.position.distanceTo(g.position) : orbit.dist;
        const visH =
          2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        const fpp = visH / Math.max(1, el.clientHeight);
        nz = snapHalfF(ad.startZ + (ad.startClientY - e.clientY) * fpp);
        // Floor and ceiling limits.
        nz = Math.min(WALL_H - def.h, Math.max(0, nz));
      } else {
        const now = rayToFloor(e.clientX, e.clientY);
        if (now && ad.floorStart) {
          const dtx = now.x - ad.floorStart.x;
          const dtz = now.z - ad.floorStart.z;
          // The active axis in three space, from the camera: its
          // right vector (left/right mode) or its forward vector
          // projected on the floor (towards/away mode).
          const me = camera.matrixWorld.elements;
          let ax = 0;
          let az = 0;
          if (ad.mode === 2) {
            ax = me[0];
            az = me[2];
          } else {
            ax = -me[8];
            az = -me[10];
          }
          const len = Math.hypot(ax, az) || 1;
          ax /= len;
          az /= len;
          const delta = dtx * ax + dtz * az;
          // three → plan: dx follows three X, dy opposes three Z.
          nx = snapHalfF(ad.startX + delta * ax);
          ny = snapHalfF(ad.startY - delta * az);
          [nx, ny] = clampToRoom(p, nx, ny);
        }
      }
      ad.liveX = nx;
      ad.liveY = ny;
      ad.liveZ = nz;
      // The whole group previews the same delta as the lead piece.
      const dx = nx - ad.startX;
      const dy = ny - ad.startY;
      const dz = nz - ad.startZ;
      for (const m of ad.members) {
        const g = pieceGroups.get(m.id);
        if (g) {
          const [tx, tz] = toThree(m.startX + dx, m.startY + dy);
          g.position.set(tx, m.startZ + dz, tz);
        }
      }
      positionSelVisual(nx, ny, nz);
      dirty = true;
    };

    const onDown = (e: PointerEvent) => {
      el.setPointerCapture?.(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (mode === "inert") return;
      if (pointers.size === 2) {
        // A second finger ends any press/axis drag where it stands:
        // an in-progress axis drag is cancelled back to its start.
        if (axisDrag) {
          restoreAxisDrag();
          axisDrag = null;
        }
        pressCand = null;
        const [a, b] = [...pointers.values()] as [
          { x: number; y: number },
          { x: number; y: number },
        ];
        two = {
          dist: Math.hypot(b.x - a.x, b.y - a.y),
          angle: Math.atan2(b.y - a.y, b.x - a.x),
          midY: (a.y + b.y) / 2,
        };
        grab = null;
        mode = "two";
        return;
      }
      if (pointers.size === 1) {
        mode = "one";
        const hitId = pickPiece(e.clientX, e.clientY);
        pressCand = {
          pointerId: e.pointerId,
          hitId,
          startX: e.clientX,
          startY: e.clientY,
        };
        if (hitId != null && hitId === sel.id && sel.mode !== 0) {
          // A press on the active piece: a click will cycle the
          // mode, a drag will move it along the active axis — the
          // ground-grab pan must not also run for this press.
          grab = null;
        } else {
          grab = rayToFloor(e.clientX, e.clientY);
        }
      }
    };

    const onMove = (e: PointerEvent) => {
      const tracked = pointers.get(e.pointerId);
      if (!tracked) return;
      tracked.x = e.clientX;
      tracked.y = e.clientY;
      if (axisDrag && e.pointerId === axisDrag.pointerId) {
        moveAxisDrag(e);
        return;
      }
      if (
        mode === "one" &&
        pressCand &&
        pressCand.pointerId === e.pointerId &&
        pressCand.hitId != null &&
        pressCand.hitId === sel.id &&
        sel.mode !== 0
      ) {
        // A press on the active piece: past the slop it becomes an
        // axis drag; within it, it is still a would-be click, so
        // nothing moves yet (and the pan never grabbed this press).
        const moved = Math.hypot(
          e.clientX - pressCand.startX,
          e.clientY - pressCand.startY,
        );
        if (moved > TAP_SLOP) {
          beginAxisDrag(e);
          if (axisDrag) moveAxisDrag(e);
        }
        return;
      }
      if (mode === "one" && grab) {
        const now = rayToFloor(e.clientX, e.clientY);
        if (now) {
          orbit.tx += grab.x - now.x;
          orbit.tz += grab.z - now.z;
          clampOrbit();
          placeCamera();
          grab = rayToFloor(e.clientX, e.clientY);
          dirty = true;
        }
        return;
      }
      if (mode === "two" && two) {
        const [a, b] = [...pointers.values()] as [
          { x: number; y: number },
          { x: number; y: number },
        ];
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        const midY = (a.y + b.y) / 2;
        let dAngle = angle - two.angle;
        if (dAngle > Math.PI) dAngle -= 2 * Math.PI;
        if (dAngle < -Math.PI) dAngle += 2 * Math.PI;
        // Pinch zooms.
        if (two.dist > 0 && dist > 0) {
          // Zoom gain (the yard's): ratio squared, same as the
          // Top view — 1:1 pinch travel was far too slow.
          orbit.dist *= Math.pow(two.dist / dist, 2);
        }
        // Twist spins the azimuth — the ONLY azimuth write in the
        // 3D view. CONVENTION (same grab-the-world law as the Top
        // view's twist and the ground-grab pan, DO NOT FLIP): the
        // world follows the fingers. A clockwise finger twist
        // (dAngle > 0 in screen atan2, y-down) must turn the ground
        // clockwise on screen — a landmark above the screen center
        // moves rightward. Projecting a ground landmark through
        // placeCamera: its screen offset from the target is
        // proportional to (sin azim, sin polar · cos azim), so
        // INCREASING azim moves an above-center landmark rightward
        // — clockwise. Hence azim += dAngle. (The previous build
        // had azim -= dAngle, which turned the world against the
        // fingers.)
        orbit.azim += dAngle;
        orbit.polar -= (midY - two.midY) * 0.005;
        two = { dist, angle, midY };
        clampOrbit();
        dirty = true;
      }
    };

    const onUp = (e: PointerEvent) => {
      const wasAxisDrag =
        axisDrag && axisDrag.pointerId === e.pointerId ? axisDrag : null;
      const cand =
        pressCand && pressCand.pointerId === e.pointerId ? pressCand : null;
      if (axisDrag && axisDrag.pointerId === e.pointerId) axisDrag = null;
      if (pressCand && pressCand.pointerId === e.pointerId) pressCand = null;
      pointers.delete(e.pointerId);
      if (wasAxisDrag) {
        if (e.type === "pointercancel") {
          // A cancelled drag never happened: the piece (and its
          // whole group) goes back.
          for (const m of wasAxisDrag.members) {
            const g = pieceGroups.get(m.id);
            if (g) {
              const [tx, tz] = toThree(m.startX, m.startY);
              g.position.set(tx, m.startZ, tz);
            }
          }
          positionSelVisual(
            wasAxisDrag.startX,
            wasAxisDrag.startY,
            wasAxisDrag.startZ,
          );
          dirty = true;
        } else {
          // The drop: the axis move commits through the save path.
          // A drag never advances the mode.
          propsRef.current.onMovePiece?.(
            wasAxisDrag.id,
            wasAxisDrag.liveX,
            wasAxisDrag.liveY,
            wasAxisDrag.liveZ,
          );
        }
        if (pointers.size === 0) {
          mode = "idle";
          grab = null;
        }
        return;
      }
      if (cand && pointers.size === 0 && mode === "one") {
        const moved = Math.hypot(
          e.clientX - cand.startX,
          e.clientY - cand.startY,
        );
        if (moved <= TAP_SLOP) {
          // A click. On the selected piece it cycles the mode by
          // one; on a different piece it selects that piece with
          // the count started over at default; off any piece it
          // resets the count to default and clears the selection.
          if (cand.hitId == null) {
            sel.id = null;
            sel.mode = 0;
          } else if (cand.hitId === sel.id) {
            sel.mode = ((sel.mode + 1) % 4) as AxisMode;
          } else {
            sel.id = cand.hitId;
            sel.mode = 0;
          }
          updateSelVisual();
        }
      }
      if (mode === "two") {
        two = null;
        mode = pointers.size > 0 ? "inert" : "idle";
        return;
      }
      if (mode === "inert") {
        if (pointers.size === 0) mode = "idle";
        return;
      }
      if (pointers.size === 0) {
        mode = "idle";
        grab = null;
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      orbit.dist *= Math.exp(e.deltaY * 0.0016);
      clampOrbit();
      dirty = true;
    };

    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("wheel", onWheel);
      stateRef.current = null;
      renderer.dispose();
      floorTex.dispose();
      if (el.parentElement === mount) mount.removeChild(el);
    };
  }, []);

  return <div ref={mountRef} className="relative min-h-0 flex-1" />;
}
