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
  rot: number;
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
      const shape = new THREE.Shape();
      shape.moveTo(-d / 2, 0);
      shape.lineTo(d / 2, 0);
      shape.lineTo(d / 2, h);
      shape.lineTo(-d / 2 + 0.06, h * 0.52);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: w,
        bevelEnabled: false,
      });
      const m = new THREE.Mesh(geo, mat(0x1b1b1f, { roughness: 0.65 }));
      m.castShadow = true;
      m.receiveShadow = true;
      // Extrude runs +Z from the shape plane; rotate so the profile
      // lies in the depth plane and the width spans X.
      m.rotation.y = Math.PI / 2;
      m.position.x = w / 2;
      g.add(m);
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
  resetNonce,
}: {
  placements: PlacedLike[];
  /** Bumped by the header's Reset view button while the 3D view is
      up: restores the orbit to its initial framing. */
  resetNonce?: number;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef({ placements });
  propsRef.current = { placements };
  const stateRef = useRef<{
    rebuild: (p: PlacedLike[]) => void;
    resetCamera?: () => void;
  } | null>(null);

  useEffect(() => {
    stateRef.current?.rebuild(placements);
  }, [placements]);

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
    const rebuild = (ps: PlacedLike[]) => {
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
      for (const p of ps) {
        const def = componentByType(p.plantType);
        const g = buildPiece(def);
        const [cx, cz] = toThree(p.x, p.y);
        g.position.set(cx, 0, cz);
        g.rotation.y = -THREE.MathUtils.degToRad(p.rot);
        piecesGroup.add(g);
      }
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
    rebuild(propsRef.current.placements);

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

    const onDown = (e: PointerEvent) => {
      el.setPointerCapture?.(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (mode === "inert") return;
      if (pointers.size === 2) {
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
        grab = rayToFloor(e.clientX, e.clientY);
      }
    };

    const onMove = (e: PointerEvent) => {
      const tracked = pointers.get(e.pointerId);
      if (!tracked) return;
      tracked.x = e.clientX;
      tracked.y = e.clientY;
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
      pointers.delete(e.pointerId);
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
