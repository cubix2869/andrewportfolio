"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import { useCube } from "@/stores/cubeStore";
import { enterCubeMode } from "@/components/interface/CubeHud";
import { useWorld, live } from "@/stores/worldStore";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import {
  moveFromDrag,
  invert,
  isSolved,
  type Axis,
  type Move,
  type Vec3,
} from "@/lib/cubeLogic";
import { CUBE_BODY, STICKER, mats } from "@/lib/materials";
import { playClick, hoverIn, hoverOut } from "@/lib/audio";
import CubeShadow from "./CubeShadow";
import { addRim, flatStickerGeometry, studioEnv } from "@/lib/studio";

const SPACING = 1.02;
/** The cube rests flat on a face, turned this far about the vertical so two sides show. */
const REST_YAW = -0.62;
const YAW_Q = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(0, 1, 0),
  REST_YAW,
);
/** Tumbling forward/back happens about the cube's own side axis, so it rolls face to face, never onto a corner. */
const TILT_AXIS = new THREE.Vector3(1, 0, 0).applyQuaternion(YAW_Q);
/** All 24 face-aligned orientations, each turned to the resting yaw. */
const FLAT_ORIENTS: THREE.Quaternion[] = (() => {
  const out: THREE.Quaternion[] = [];
  const dirs = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z));
  for (const a of dirs)
    for (const b of dirs) {
      if (Math.abs(a.dot(b)) > 0.5) continue;
      const c = new THREE.Vector3().crossVectors(a, b);
      const q = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(a, b, c),
      );
      out.push(YAW_Q.clone().multiply(q));
    }
  return out;
})();
function nearestFlat(q: THREE.Quaternion) {
  let best = FLAT_ORIENTS[0];
  let bd = -1;
  for (const f of FLAT_ORIENTS) {
    const d = Math.abs(f.dot(q));
    if (d > bd) {
      bd = d;
      best = f;
    }
  }
  return best;
}

const AXES = [
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(0, 0, 1),
];
const FORMATIONS = ["cube", "exploded", "sphere", "helix"] as const;
type Formation = (typeof FORMATIONS)[number];

/** Formation target for a cubie (by id) — articulated rearrangement, not a mesh crossfade. */
function formationPos(
  f: Formation,
  id: number,
  logical: THREE.Vector3,
  out: THREE.Vector3,
) {
  if (f === "cube") return out.copy(logical).multiplyScalar(SPACING);
  if (f === "exploded") return out.copy(logical).multiplyScalar(1.85);
  if (f === "sphere") {
    const n = 26;
    const k = id + 0.5;
    const phi = Math.acos(1 - (2 * k) / n);
    const theta = Math.PI * (1 + Math.sqrt(5)) * k;
    return out
      .set(
        Math.cos(theta) * Math.sin(phi),
        Math.cos(phi),
        Math.sin(theta) * Math.sin(phi),
      )
      .multiplyScalar(2.3);
  }
  // helix
  const t = id / 25;
  const a = t * Math.PI * 4;
  return out.set(Math.cos(a) * 1.7, (t - 0.5) * 4.6, Math.sin(a) * 1.7);
}

interface Props {
  /** alternative sticker set unlocked by the Easter egg */
  altSkin?: boolean;
  /** floor height (in the parent's space) to cast the soft shadow onto */
  floorY?: number;
}

/** A coil spring along +Y from y0 to y1. */
class Helix extends THREE.Curve<THREE.Vector3> {
  constructor(
    private r: number,
    private y0: number,
    private y1: number,
    private turns: number,
  ) {
    super();
  }
  getPoint(t: number, out = new THREE.Vector3()) {
    const a = t * this.turns * Math.PI * 2;
    return out.set(
      Math.cos(a) * this.r,
      this.y0 + (this.y1 - this.y0) * t,
      Math.sin(a) * this.r,
    );
  }
}

/**
 * The real mechanism of a 3x3: a six-armed core ("spider") in moulded plastic, and on every arm
 * a steel screw, a coil spring and a washer holding the centre cap on. Built once and shared.
 */
let coreParts: {
  geos: THREE.BufferGeometry[];
  /** the hub as eight curved shell pieces, and the direction each one flies off in */
  shells: { geo: THREE.BufferGeometry; dir: THREE.Vector3 }[];
  shellMat: THREE.Material;
  plastic: THREE.Material;
  steel: THREE.Material;
  spring: THREE.Material;
} | null = null;
function coreGeometry() {
  if (coreParts) return coreParts;
  const plastic = new THREE.MeshPhysicalMaterial({
    // jet-black moulded plastic, like the cubie bodies
    color: "#040405",
    roughness: 0.42,
    metalness: 0.05,
    clearcoat: 0.5,
    clearcoatRoughness: 0.35,
  });
  const steel = new THREE.MeshStandardMaterial({
    color: "#c9d1dc",
    metalness: 1,
    roughness: 0.22,
  });
  const spring = new THREE.MeshStandardMaterial({
    color: "#b8c2cf",
    metalness: 1,
    roughness: 0.3,
  });
  // one arm along +Y; rotated copies make the other five
  const hub = new THREE.SphereGeometry(0.27, 40, 24);
  const arm = new THREE.CylinderGeometry(0.1, 0.13, 0.34, 28).translate(
    0,
    0.34,
    0,
  );
  const collar = new THREE.TorusGeometry(0.115, 0.022, 12, 32)
    .rotateX(Math.PI / 2)
    .translate(0, 0.5, 0);
  const shaft = new THREE.CylinderGeometry(0.03, 0.03, 0.42, 14).translate(
    0,
    0.6,
    0,
  );
  const coil = new THREE.TubeGeometry(
    new Helix(0.075, 0.52, 0.74, 6),
    160,
    0.012,
    8,
    false,
  );
  const washer = new THREE.CylinderGeometry(0.1, 0.1, 0.014, 28).translate(
    0,
    0.755,
    0,
  );
  const head = new THREE.CylinderGeometry(0.065, 0.075, 0.035, 24).translate(
    0,
    0.78,
    0,
  );
  const slot = new THREE.BoxGeometry(0.1, 0.012, 0.016).translate(0, 0.8, 0);
  // the hub splits into eight octant shells
  const shells: { geo: THREE.BufferGeometry; dir: THREE.Vector3 }[] = [];
  for (let a = 0; a < 4; a++)
    for (let b = 0; b < 2; b++) {
      const phi0 = (a * Math.PI) / 2;
      const th0 = (b * Math.PI) / 2;
      const pc = phi0 + Math.PI / 4;
      const tc = th0 + Math.PI / 4;
      shells.push({
        geo: new THREE.SphereGeometry(0.27, 14, 10, phi0, Math.PI / 2, th0, Math.PI / 2),
        dir: new THREE.Vector3(
          -Math.cos(pc) * Math.sin(tc),
          Math.cos(tc),
          Math.sin(pc) * Math.sin(tc),
        ).normalize(),
      });
    }
  const shellMat = plastic.clone();
  shellMat.side = THREE.DoubleSide;
  return (coreParts = {
    shells,
    shellMat,
    geos: [hub, arm, collar, shaft, coil, washer, head, slot],
    plastic,
    steel,
    spring,
  });
}

const ARM_ROT: [number, number, number][] = [
  [0, 0, 0],
  [Math.PI, 0, 0],
  [0, 0, -Math.PI / 2],
  [0, 0, Math.PI / 2],
  [Math.PI / 2, 0, 0],
  [-Math.PI / 2, 0, 0],
];

/** 0 → assembled core, 1 → fully taken apart. Driven by how far you've flown into the cube. */
const coreTear = { k: 0 };
/** The visitor can grab the core and spin it; the floating pieces orbit along with it. */
const coreSpin = {
  q: new THREE.Quaternion(),
  vx: 0,
  vy: 0,
  dragging: false,
  pointerId: -1,
  lastX: 0,
  lastY: 0,
  lastT: 0,
};

const sm = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function CoreMechanism() {
  const { geos, shells, shellMat, plastic, steel, spring } = coreGeometry();
  const [, arm, collar, shaft, coil, washer, head, slot] = geos;
  const shellRefs = useRef<(THREE.Mesh | null)[]>([]);
  const screws = useRef<(THREE.Group | null)[]>([]);
  const washers = useRef<(THREE.Group | null)[]>([]);
  const coils = useRef<(THREE.Group | null)[]>([]);
  const arms = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    const k = coreTear.k;
    // 1. the screws back out, turning as they go
    const unscrew = sm(0, 0.45, k);
    // 2. then washers and springs spring free and drift off
    const loose = sm(0.35, 0.8, k);
    // 3. then the arms slide off the hub
    const apart = sm(0.55, 0.9, k);
    // 4. and the hub itself breaks open, one shell piece after another
    for (let i = 0; i < shells.length; i++) {
      const m = shellRefs.current[i];
      if (!m) continue;
      const open = sm(0.3 + i * 0.035, 0.62 + i * 0.012, k);
      m.position.copy(shells[i].dir).multiplyScalar(open * 0.42);
      m.rotation.set(open * 0.5 * shells[i].dir.z, open * 0.6 * shells[i].dir.x, open * 0.4 * shells[i].dir.y);
    }

    for (let i = 0; i < ARM_ROT.length; i++) {
      const sc = screws.current[i];
      if (sc) {
        sc.rotation.y = -unscrew * Math.PI * 8;
        sc.position.y = unscrew * 0.42 + loose * 0.9;
      }
      const w = washers.current[i];
      if (w) w.position.y = unscrew * 0.42 + loose * 0.55;
      const c = coils.current[i];
      if (c) {
        // the spring relaxes as its screw lets go, then floats away
        c.scale.y = 1 + unscrew * 0.35;
        c.position.y = loose * 0.4;
      }
      const ar = arms.current[i];
      if (ar) ar.position.y = apart * 0.6;
    }
  });
  return (
    <group>
      {shells.map((sh, i) => (
        <mesh key={i} ref={(el) => void (shellRefs.current[i] = el)} geometry={sh.geo} material={shellMat} />
      ))}

      {ARM_ROT.map((r, i) => (
        <group key={i} rotation={r}>
          <group ref={(el) => void (arms.current[i] = el)}>
            <mesh geometry={arm} material={plastic} />
            <mesh geometry={collar} material={plastic} />
          </group>
          <group ref={(el) => void (coils.current[i] = el)}>
            <mesh geometry={coil} material={spring} />
          </group>
          <group ref={(el) => void (washers.current[i] = el)}>
            <mesh geometry={washer} material={steel} />
          </group>
          <group ref={(el) => void (screws.current[i] = el)}>
            <mesh geometry={shaft} material={steel} />
            <mesh geometry={head} material={steel} />
            <mesh geometry={slot} material={plastic} />
          </group>
        </group>
      ))}
    </group>
  );
}

export default function RubiksCube({ altSkin = false, floorY }: Props) {
  const cubies = useCube((s) => s.cubies);
  const mode = useWorld((s) => s.mode);
  const reduced = useReducedMotion();
  const { camera, gl } = useThree();

  const root = useRef<THREE.Group>(null);
  const view = useRef<THREE.Group>(null);
  const core = useRef<THREE.Group>(null);
  const cubieRefs = useRef<(THREE.Group | null)[]>([]);

  // the original flat, rounded-square stickers
  const stickerGeo = useMemo(
    () => flatStickerGeometry(0.84, 0.12),
    [],
  );
  // soft studio HDRI: large softbox reflections that follow the bevels as the cube turns
  const env = useMemo(() => studioEnv(gl), [gl]);
  const stickerMats = useMemo(() => {
    const m: Record<string, THREE.MeshPhysicalMaterial> = {};
    for (const [k, c] of Object.entries(STICKER)) {
      // richly pigmented polished polymer: dielectric, low roughness, a controlled clear coat
      // the original sticker finish: glossy coat, no studio reflections washing the colour out
      m[k] = new THREE.MeshPhysicalMaterial({
        color: c,
        roughness: 0.28,
        clearcoat: 1,
        clearcoatRoughness: 0.2,
        emissive: c,
        emissiveIntensity: 0.06,
        // a neutral studio env: the room's purple light panel was tinting the red toward pink
        envMap: env,
        envMapIntensity: 0.5,
      });
    }
    return m;
  }, [env]);
  const altMat = useMemo(() => mats().iridescent, []);
  const bodyMat = useMemo(
    () =>
      addRim(
        // polished jet-black ABS (Andrew's spec)
        new THREE.MeshPhysicalMaterial({
          color: CUBE_BODY,
          metalness: 0,
          roughness: 0.32,
          clearcoat: 0.5,
          clearcoatRoughness: 0.16,
          ior: 1.5,
          envMap: env,
          // low, so the inner faces stay jet black and only the bevels pick up highlights
          envMapIntensity: 0.1,
        }),
        // a faint neutral rim so the silhouette separates from the dark room
        "#cfe3ff",
        0.06,
        3.4,
      ),
    [env],
  );

  // animation state (refs only: no React renders per frame)
  const anim = useRef({
    angle: 0,
    move: null as Move | null,
    from: 0,
    to: 0,
    t: 0,
    duration: 0.16,
    commitOnEnd: false,
    manual: false,
    timed: false,
  });
  const drag = useRef({
    active: false,
    pointerId: -1,
    kind: "none" as "none" | "layer" | "view" | "pending",
    start: new THREE.Vector2(),
    last: new THREE.Vector2(),
    lastTime: 0,
    velocity: 0,
    cubiePos: [0, 0, 0] as Vec3,
    normal: [0, 0, 0] as Vec3,
    axisScreen: new THREE.Vector2(),
    move: null as Move | null,
    dirSign: 1,
  });
  const viewSpin = useRef({ vx: 0, vy: 0 });
  const waited = useRef(0);
  const rotLeft = useRef(Math.PI / 2);
  const formation = useRef({
    from: "cube" as Formation,
    to: "cube" as Formation,
    t: 1,
    next: 14,
    index: 0,
  });
  const idleTurn = useRef({ next: 8, pending: null as Move | null });
  const assemble = useRef(1); // load-in: starts exploded and assembles

  // reset view rotation when leaving cube mode
  useEffect(() => {
    if (mode === "explore" && view.current) viewSpin.current = { vx: 0, vy: 0 };
  }, [mode]);

  const tmp = useMemo(
    () => ({
      p: new THREE.Vector3(),
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      qa: new THREE.Quaternion(),
      m: new THREE.Matrix4(),
      e: new THREE.Euler(),
      v2: new THREE.Vector2(),
      o1: new THREE.Vector3(),
      o2: new THREE.Vector3(),
      o3: new THREE.Vector3(),
      qb: new THREE.Quaternion(),
      m1: new THREE.Matrix4(),
    }),
    [],
  );

  // map cubie id → current logical state
  const byId = useMemo(() => {
    const map = new Map<number, (typeof cubies)[number]>();
    for (const c of cubies) map.set(c.id, c);
    return map;
  }, [cubies]);

  const solvedSet = useMemo(
    () => cubies.slice().sort((a, b) => a.id - b.id),
    [cubies],
  );

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20);
    // timed solves follow the real clock even when frames drop
    const turnDt = Math.min(rawDt, 0.25);
    const store = useCube.getState();
    const a = anim.current;
    const inCube = useWorld.getState().mode === "cube";

    // 1. start the next queued move
    // a queued turn may ask for a short pause first (recognition time during a solve)
    const pending =
      !a.move && !drag.current.active ? store.queue[0] : undefined;
    let ready = !!pending;
    if (pending?.wait) {
      waited.current += turnDt;
      ready = waited.current >= pending.wait;
    }
    if (pending && ready) {
      const head = pending;
      waited.current = 0;
      a.move = head.move;
      a.from = 0;
      a.to = (Math.PI / 2) * head.move.dir;
      a.t = 0;
      a.duration =
        head.dur ?? (head.fast ? 0.085 : head.record === "none" ? 0.5 : 0.14);
      a.timed = head.dur !== undefined;
      a.commitOnEnd = true;
      a.manual = false;
    }

    // 2. advance animation
    if (a.move && !drag.current.active) {
      a.t = Math.min(1, a.t + (a.timed ? turnDt : dt) / a.duration);
      const e = 1 - Math.pow(1 - a.t, 3); // ease-out cubic
      a.angle = a.from + (a.to - a.from) * e;
      if (a.t >= 1) {
        const finished = a.move;
        const turned = Math.abs(a.to) > 0.01;
        a.move = null;
        a.angle = 0;
        if (a.commitOnEnd) {
          store.commit();
          playClick(1.2, 0.08);
        } else if (a.manual && turned) {
          // manual drag release: push it as a regular move
          const m: Move = { ...finished, dir: Math.sign(a.to) as 1 | -1 };
          useCube.setState((s) => ({
            queue: [{ move: m, record: "push" }, ...s.queue],
          }));
          useCube.getState().commit();
          playClick(1.2, 0.1);
        }
      }
    }

    // 3. idle behaviour in the arrival chamber
    // only when the visitor has left it alone for a while and isn't part-way through a solve
    const quiet = performance.now() - live.cubeHitAt > 20000;
    const userScrambled = !isSolved(store.cubies) && !idleTurn.current.pending;
    const atHome = live.station < 0.2 && !inCube && !live.dragging && quiet && !userScrambled;
    const f = formation.current;
    if (!reduced && atHome && !a.move && store.queue.length === 0) {
      f.next -= dt;
      if (f.t >= 1 && f.next <= 0) {
        f.index = (f.index + 1) % FORMATIONS.length;
        f.from = f.to;
        f.to = FORMATIONS[f.index];
        f.t = 0;
        f.next = f.to === "cube" ? 18 : 4.5;
      }
      if (f.to === "cube" && f.t >= 1) {
        const it = idleTurn.current;
        it.next -= dt;
        if (it.next <= 0) {
          if (it.pending) {
            store.enqueueSilent([invert(it.pending)]);
            it.pending = null;
            it.next = 10 + Math.random() * 5;
          } else {
            const axis = Math.floor(Math.random() * 3) as Axis;
            const layer = ([-1, 1] as const)[Math.floor(Math.random() * 2)];
            const m: Move = { axis, layer, dir: Math.random() > 0.5 ? 1 : -1 };
            store.enqueueSilent([m]);
            it.pending = m;
            it.next = 2.2;
          }
        }
      }
    } else if (f.to !== "cube" && (inCube || !atHome || reduced)) {
      // snap back toward the cube when the visitor engages or leaves
      f.from = f.to;
      f.to = "cube";
      f.t = reduced ? 1 : 0;
      f.index = 0;
      f.next = 18;
    }
    if (
      inCube &&
      idleTurn.current.pending &&
      store.queue.length === 0 &&
      !a.move
    ) {
      store.enqueueSilent([invert(idleTurn.current.pending)]);
      idleTurn.current.pending = null;
    }
    if (f.t < 1) f.t = Math.min(1, f.t + dt / 2.4);
    const fe =
      f.t < 0.5 ? 4 * f.t * f.t * f.t : 1 - Math.pow(-2 * f.t + 2, 3) / 2;

    // load-in assembly
    if (useWorld.getState().ready.frame)
      assemble.current = Math.max(
        0,
        assemble.current - dt / (reduced ? 0.2 : 1.4),
      );
    const asm = assemble.current * assemble.current;

    // scroll: the cube opens as the camera flies through it
    const s = live.station;
    const open = THREE.MathUtils.smoothstep(s, 0.03, 0.2);

    // core spin: momentum after a flick, and it eases home as the cube closes again
    const cs0 = coreSpin;
    if (!cs0.dragging) {
      const decay = Math.exp(-dt * 1.6);
      cs0.vx *= decay;
      cs0.vy *= decay;
      if (cs0.vx || cs0.vy) {
        tmp.qb.setFromAxisAngle(AXES[1], cs0.vx * dt);
        cs0.q.premultiply(tmp.qb);
        tmp.qb.setFromAxisAngle(AXES[0], cs0.vy * dt);
        cs0.q.premultiply(tmp.qb);
        cs0.q.normalize();
      }
      if (open < 0.6) {
        cs0.q.slerp(tmp.qb.identity(), 1 - Math.exp(-dt * (open < 0.1 ? 10 : 3)));
        cs0.vx *= 0.9;
        cs0.vy *= 0.9;
      }
    }
    // the orbit only applies while the cube is open
    const orbit = tmp.qb.identity().slerp(cs0.q, open);

    // 4. pose cubies, from the store as it is right now: a turn that was just committed this
    // frame must not be drawn from the previous render's state (that flashed old colours)
    const live27 = useCube.getState().cubies;
    const now27 = new Map<number, (typeof live27)[number]>();
    for (const q of live27) now27.set(q.id, q);
    for (const c of solvedSet) {
      const g = cubieRefs.current[c.id];
      if (!g) continue;
      const cur = now27.get(c.id) ?? byId.get(c.id)!;
      tmp.a.set(cur.pos[0], cur.pos[1], cur.pos[2]);
      tmp.m.set(
        cur.rot[0],
        cur.rot[1],
        cur.rot[2],
        0,
        cur.rot[3],
        cur.rot[4],
        cur.rot[5],
        0,
        cur.rot[6],
        cur.rot[7],
        cur.rot[8],
        0,
        0,
        0,
        0,
        1,
      );
      tmp.q.setFromRotationMatrix(tmp.m);
      const moving = a.move && cur.pos[a.move.axis] === a.move.layer;
      if (moving && a.move) {
        tmp.qa.setFromAxisAngle(AXES[a.move.axis], a.angle);
        tmp.a.applyQuaternion(tmp.qa);
        tmp.q.premultiply(tmp.qa);
      }
      // formation blend
      formationPos(f.from, c.id, tmp.a, tmp.b);
      formationPos(f.to, c.id, tmp.a, tmp.p);
      tmp.p.lerp(tmp.b, 1 - fe);
      // load-in assembly and scroll opening
      if (asm > 0) tmp.p.addScaledVector(tmp.a, asm * 2.2);
      if (open > 0) {
        tmp.b.set(cur.pos[0], cur.pos[1], 0);
        // pieces on the axis (the front and back centres) stay level with their row and only drift
        // along z, instead of shooting up out of line with the rest
        if (tmp.b.lengthSq() > 0) tmp.p.addScaledVector(tmp.b.normalize(), open * 3.2);
        tmp.p.z += cur.pos[2] * open * 1.2;
        // spinning the core carries the floating pieces round with it
        tmp.p.applyQuaternion(orbit);
      }
      g.position.copy(tmp.p);
      const w = Math.min(
        1,
        (f.from !== "cube" ? 1 - fe : 0) + (f.to !== "cube" ? fe : 0),
      );
      if (w > 0) {
        tmp.e.set(w * c.id * 0.3, w * c.id * 0.17, 0);
        tmp.qa.setFromEuler(tmp.e);
        tmp.q.premultiply(tmp.qa);
      }
      if (open > 0) tmp.q.premultiply(orbit);
      g.quaternion.copy(tmp.q);
      const sc = 1 - open * 0.35;
      g.scale.setScalar(sc);
    }
    if (core.current) {
      const vis = Math.max(
        open,
        f.to === "exploded" ? fe : f.from === "exploded" ? 1 - fe : 0,
        asm,
      );
      core.current.visible = vis > 0.02;
      // flying in toward the core takes it apart: screws out, springs free, arms off
      coreTear.k = sm(0.1, 0.32, s);
      core.current.scale.setScalar(0.5 + vis * 0.5);
      core.current.quaternion.copy(cs0.q);
    }

    // 5. whole-cube orientation: pointer tilt (explore) or user view rotation (cube mode)
    if (view.current && root.current) {
      const vs = viewSpin.current;
      // arrow keys: animated quarter rotations of the whole cube about the screen axes
      const rq = live.cubeRotations[0];
      if (rq && inCube) {
        const step = Math.min(rotLeft.current, dt * 9);
        view.current.rotateOnWorldAxis(
          rq.axis === "x" ? TILT_AXIS : AXES[1],
          step * rq.dir,
        );
        rotLeft.current -= step;
        if (rotLeft.current <= 1e-4) {
          live.cubeRotations.shift();
          rotLeft.current = Math.PI / 2;
        }
      } else if (!inCube) live.cubeRotations.length = 0;
      // Andrew's solve: first turn the whole cube so the white cross is on the bottom and green
      // faces you (with a slight tilt so the top and right faces show), like inspection
      if (live.cubeOrient && performance.now() - live.cubeOrient < 1400) {
        const cs = useCube.getState().cubies;
        const centre = (c: string) =>
          cs.find((q) => q.stickers.length === 1 && q.stickers[0].color === c)
            ?.pos;
        const w = centre("U"); // white
        const g = centre("F"); // green
        if (w && g) {
          const a = tmp.o1.set(g[0], g[1], g[2]).normalize();
          const b = tmp.o2.set(-w[0], -w[1], -w[2]).normalize();
          const cx = tmp.o3.crossVectors(b, a);
          const model = tmp.m1.makeBasis(cx, b, a);
          const goal = tmp.qb.setFromRotationMatrix(model.transpose());
          goal.premultiply(tmp.qa.copy(YAW_Q));
          view.current.quaternion.slerp(goal, 1 - Math.exp(-dt * 7));
          viewSpin.current.vx = viewSpin.current.vy = 0;
        }
      } else if (live.cubeOrient) live.cubeOrient = 0;
      const vq = view.current.quaternion;
      live.cubeView = [vq.x, vq.y, vq.z, vq.w];
      if (!drag.current.active || drag.current.kind !== "view") {
        const decay = Math.exp(-dt * 4);
        vs.vx *= decay;
        vs.vy *= decay;
        view.current.rotateOnWorldAxis(AXES[1], vs.vx * dt);
        view.current.rotateOnWorldAxis(TILT_AXIS, vs.vy * dt);
        // once the spin dies down, settle onto the nearest face so it always rests flat
        if (inCube && !rq && Math.abs(vs.vx) + Math.abs(vs.vy) < 1.2) {
          const goal = nearestFlat(view.current.quaternion);
          if (goal.dot(view.current.quaternion) < 0)
            view.current.quaternion.set(
              -view.current.quaternion.x,
              -view.current.quaternion.y,
              -view.current.quaternion.z,
              -view.current.quaternion.w,
            );
          view.current.quaternion.slerp(goal, 1 - Math.exp(-dt * 8));
        }
      }
      if (!inCube && !drag.current.active) {
        // drift back to the composed resting orientation
        const rest = tmp.qa.copy(YAW_Q);
        view.current.quaternion.slerp(rest, 1 - Math.exp(-dt * 1.2));
      }
      const tx = inCube ? 0 : live.pointer.y * 0.12;
      const ty = inCube ? 0 : live.pointer.x * 0.18;
      root.current.rotation.x +=
        (tx - root.current.rotation.x) * (1 - Math.exp(-dt * 3));
      root.current.rotation.y +=
        (ty - root.current.rotation.y) * (1 - Math.exp(-dt * 3));
      if (!reduced)
        root.current.position.y =
          Math.sin(state.clock.elapsedTime * 0.6) * 0.04 * (inCube ? 0 : 1);
    }
  });

  // ------------ input ------------

  const canvas = gl.domElement;

  const toScreen = (worldDir: THREE.Vector3, origin: THREE.Vector3) => {
    const p0 = origin.clone().project(camera);
    const p1 = origin.clone().add(worldDir).project(camera);
    return new THREE.Vector2(
      (p1.x - p0.x) * canvas.clientWidth,
      -(p1.y - p0.y) * canvas.clientHeight,
    );
  };

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    if (drag.current.active) return; // ignore extra touch points
    live.cubeHitAt = performance.now();
    if (useWorld.getState().mode !== "cube") {
      // on the first screen, grabbing the cube starts playing straight away and opens the full-screen view
      if (live.station > 0.3) return;
      // once it has opened up, grabbing any piece spins the core and the pieces with it
      if (live.station > 0.06) {
        onCoreDown(e);
        return;
      }
      enterCubeMode();
    }
    e.stopPropagation();
    const d = drag.current;
    d.active = true;
    d.pointerId = e.pointerId;
    d.start.set(e.clientX, e.clientY);
    d.last.copy(d.start);
    d.lastTime = performance.now();
    d.velocity = 0;
    live.dragging = true;
    (e.target as Element | null)?.setPointerCapture?.(e.pointerId);
    canvas.setPointerCapture?.(e.pointerId);
    const id = e.object.userData.cubie as number | undefined;
    const busy = anim.current.move || useCube.getState().queue.length > 0;
    if (id === undefined || !e.face || busy) {
      d.kind = "view";
      return;
    }
    const cur = useCube.getState().cubies.find((c) => c.id === id)!;
    // face normal in cube-local (view group) space
    const n = e.face.normal.clone().transformDirection(e.object.matrixWorld);
    const inv = view
      .current!.getWorldQuaternion(new THREE.Quaternion())
      .invert();
    n.applyQuaternion(inv);
    const ax = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
    const k = ax.indexOf(Math.max(...ax));
    const normal: Vec3 = [0, 0, 0];
    normal[k] = Math.sign([n.x, n.y, n.z][k]);
    // only outer stickers start layer turns
    if (cur.pos[k] !== normal[k]) {
      d.kind = "view";
      return;
    }
    d.kind = "pending";
    d.cubiePos = [...cur.pos] as Vec3;
    d.normal = normal;
  };

  // grabbing the core spins it (it doesn't open the full-screen cube)
  const onCoreDown = (e: ThreeEvent<PointerEvent>) => {
    if (drag.current.active || coreSpin.dragging) return;
    if (live.station < 0.06 || live.station > 0.42) return;
    e.stopPropagation();
    const c = coreSpin;
    c.dragging = true;
    c.pointerId = e.pointerId;
    c.lastX = e.clientX;
    c.lastY = e.clientY;
    c.lastT = performance.now();
    c.vx = c.vy = 0;
    live.dragging = true;
    canvas.setPointerCapture?.(e.pointerId);
    canvas.style.cursor = "grabbing";
    playClick(0.7, 0.05);
  };

  useEffect(() => {
    const onCoreMove = (ev: PointerEvent) => {
      const c = coreSpin;
      if (!c.dragging || ev.pointerId !== c.pointerId) return;
      const now = performance.now();
      const dx = ev.clientX - c.lastX;
      const dy = ev.clientY - c.lastY;
      const dtm = Math.max(1, now - c.lastT);
      c.lastX = ev.clientX;
      c.lastY = ev.clientY;
      c.lastT = now;
      // rotate about the screen axes, expressed in the cube's own (view group) space
      const vq = view.current
        ? view.current.getWorldQuaternion(new THREE.Quaternion()).invert()
        : new THREE.Quaternion();
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(vq);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(vq);
      c.q.premultiply(new THREE.Quaternion().setFromAxisAngle(up, dx * 0.009));
      c.q.premultiply(new THREE.Quaternion().setFromAxisAngle(right, dy * 0.009));
      c.q.normalize();
      // momentum is kept about the cube's Y / X axes (close enough for a flick)
      c.vx = c.vx * 0.5 + ((dx * 0.009 * 1000) / dtm) * 0.5;
      c.vy = c.vy * 0.5 + ((dy * 0.009 * 1000) / dtm) * 0.5;
    };
    const onCoreUp = (ev: PointerEvent) => {
      const c = coreSpin;
      if (!c.dragging || ev.pointerId !== c.pointerId) return;
      c.dragging = false;
      live.dragging = false;
      canvas.style.cursor = "";
      if (performance.now() - c.lastT > 80) c.vx = c.vy = 0;
    };
    window.addEventListener("pointermove", onCoreMove);
    window.addEventListener("pointerup", onCoreUp);
    window.addEventListener("pointercancel", onCoreUp);
    return () => {
      window.removeEventListener("pointermove", onCoreMove);
      window.removeEventListener("pointerup", onCoreUp);
      window.removeEventListener("pointercancel", onCoreUp);
    };
  }, [canvas]);

  useEffect(() => {
    const onMove = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d.active || ev.pointerId !== d.pointerId) return;
      const now = performance.now();
      const dx = ev.clientX - d.last.x;
      const dy = ev.clientY - d.last.y;
      d.last.set(ev.clientX, ev.clientY);
      const dtm = Math.max(1, now - d.lastTime);
      d.lastTime = now;

      if (d.kind === "view") {
        // track 1:1 while the pointer is down
        view.current?.rotateOnWorldAxis(AXES[1], dx * 0.008);
        view.current?.rotateOnWorldAxis(TILT_AXIS, dy * 0.008);
        // release momentum, capped so a quick flick or a jittery click can't send it spinning away
        const cap = 5;
        viewSpin.current.vx = THREE.MathUtils.clamp((dx * 0.008 * 1000) / Math.max(dtm, 12), -cap, cap);
        viewSpin.current.vy = THREE.MathUtils.clamp((dy * 0.008 * 1000) / Math.max(dtm, 12), -cap, cap);
        return;
      }
      const total = tmp.v2.set(ev.clientX - d.start.x, ev.clientY - d.start.y);
      if (d.kind === "pending") {
        if (total.length() < 8) return;
        // pick the face tangent axis whose screen projection best matches the drag
        const vq = view.current!.getWorldQuaternion(new THREE.Quaternion());
        const origin = new THREE.Vector3(...d.cubiePos)
          .multiplyScalar(SPACING)
          .applyQuaternion(vq);
        root.current!.localToWorld(origin);
        let best = -1;
        let bestDot = 0;
        let bestScreen = new THREE.Vector2();
        for (let i = 0; i < 3; i++) {
          if (d.normal[i] !== 0) continue;
          const wdir = AXES[i].clone().applyQuaternion(vq);
          const sdir = toScreen(wdir, origin);
          const len = sdir.length();
          if (len < 1e-3) continue;
          const dot = total.dot(sdir) / len;
          if (Math.abs(dot) > Math.abs(bestDot)) {
            bestDot = dot;
            best = i;
            bestScreen = sdir.divideScalar(len);
          }
        }
        if (best < 0) return;
        const dirLocal: Vec3 = [0, 0, 0];
        dirLocal[best] = 1;
        const m = moveFromDrag(d.cubiePos, d.normal, dirLocal);
        if (!m) return;
        d.move = m;
        d.dirSign = m.dir;
        d.axisScreen.copy(bestScreen);
        d.kind = "layer";
        const a = anim.current;
        a.move = { ...m, dir: 1 };
        a.angle = 0;
        a.manual = true;
        a.commitOnEnd = false;
      }
      if (d.kind === "layer" && d.move) {
        const along = total.dot(d.axisScreen);
        // the layer follows the pointer (≈ 1 radian per 110px)
        const angle = THREE.MathUtils.clamp(
          (along / 110) * d.dirSign,
          -Math.PI / 2 - 0.25,
          Math.PI / 2 + 0.25,
        );
        anim.current.angle = angle;
        const inst = (dx * d.axisScreen.x + dy * d.axisScreen.y) / dtm;
        d.velocity = d.velocity * 0.6 + inst * d.dirSign * 0.4;
      }
    };
    const onUp = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d.active || ev.pointerId !== d.pointerId) return;
      d.active = false;
      live.dragging = false;
      if (d.kind === "layer") {
        const a = anim.current;
        // release: commit on distance OR flick velocity, otherwise snap back fast
        const quarter = Math.PI / 2;
        let target = 0;
        if (Math.abs(a.angle) > quarter * 0.35)
          target = Math.sign(a.angle) * quarter;
        else if (Math.abs(d.velocity) > 0.35)
          target = Math.sign(d.velocity) * quarter;
        a.from = a.angle;
        a.to = target;
        a.t = 0;
        a.duration = target === 0 ? 0.12 : 0.16;
        a.manual = true;
        a.commitOnEnd = false;
      }
      d.kind = "none";
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- toScreen only reads camera/canvas, already listed
  }, [camera, canvas, tmp]);

  const setCursor = (c: string) => () => {
    if (useWorld.getState().mode === "cube" || live.station < 0.3) {
      canvas.style.cursor = c;
      if (c) hoverIn("cube");
    }
    if (!c) hoverOut("cube");
  };

  const altOn = altSkin;

  return (
    <>
    {floorY !== undefined && <CubeShadow cubies={cubieRefs} floorY={floorY} />}
    <group ref={root}>
      <group ref={view} rotation={[0, REST_YAW, 0]}>
        {/* internal mechanism, revealed when the cube opens */}
        <group ref={core} visible={false}>
          <CoreMechanism />
          {/* an invisible grab handle around the core */}
          <mesh
            onPointerDown={onCoreDown}
            onPointerOver={() => {
              if (live.station > 0.06 && live.station < 0.42)
                canvas.style.cursor = "grab";
            }}
            onPointerOut={() => {
              if (!coreSpin.dragging) canvas.style.cursor = "";
            }}
          >
            <sphereGeometry args={[1.25, 16, 12]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
          </mesh>
        </group>
        {solvedSet.map((c) => (
          <group key={c.id} ref={(el) => void (cubieRefs.current[c.id] = el)}>
            <RoundedBox
              args={[0.98, 0.98, 0.98]}
              radius={0.11}
              smoothness={4}
              material={bodyMat}
              userData={{ cubie: c.id }}
              onPointerDown={onDown}
              onPointerOver={setCursor("grab")}
              onPointerOut={setCursor("")}
            />
            {c.stickers.map((s, i) => {
              const n = new THREE.Vector3(...s.normal);
              const pos = n.clone().multiplyScalar(0.495);
              const q = new THREE.Quaternion().setFromUnitVectors(
                new THREE.Vector3(0, 0, 1),
                n,
              );
              return (
                <mesh
                  key={i}
                  geometry={stickerGeo}
                  material={altOn ? altMat : stickerMats[s.color]}
                  position={pos}
                  quaternion={q}
                  userData={{ cubie: c.id }}
                  onPointerDown={onDown}
                  onPointerOver={setCursor("grab")}
                  onPointerOut={setCursor("")}
                />
              );
            })}
          </group>
        ))}
      </group>
    </group>
    </>
  );
}
