'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { FOCUS } from '@/lib/cameraPaths';
import { STATION_IDS } from '@/lib/stations';
import { shuttleGeometries } from '@/lib/pieces';
import { mats } from '@/lib/materials';
import { live } from '@/stores/worldStore';
import { useRally, type Side } from '@/stores/rallyStore';
import { useDiscovery } from '@/stores/discoveryStore';
import { playChime, playClick } from '@/lib/audio';

/*
 * A rally against Andrew. The visitor moves around the near half of the court with the
 * pointer and swings automatically when the shuttle comes into reach; how the pointer is
 * moving at contact picks the shot (pushing toward the net smashes or drives, pulling back
 * clears, holding still drops). Andrew reads the shuttle's flight, runs to where he can
 * meet it and plays away from you.
 *
 * Court units: half-width W, half-length L, floor at y = 0, net along z = 0.
 * Visitor's half is +z (nearer the camera), Andrew's is -z.
 */

const W = 1.0;
const L = 2.2;
const NET_H = 0.52;
const REACH = 1.05; // highest contact point
const G = 3.4; // gravity, court units / s²
const SHUTTLE_PACE = 1.25;
const K = 0.62; // quadratic drag: terminal speed ≈ √(G/K) ≈ 2.3
const SIM = 0.85; // play slightly slower than life so rallies are readable
const ION = '#36F3D6';
const ORCHID = '#B98CFF';

type V3 = THREE.Vector3;

function step(p: V3, v: V3, dt: number) {
  const sp = v.length();
  v.y -= G * dt;
  v.addScaledVector(v, -K * sp * dt);
  p.addScaledVector(v, dt);
}

interface Flight {
  land: THREE.Vector3;
  netY: number | null;
  samples: { t: number; p: THREE.Vector3; vy: number }[];
}

/** Integrate a flight until it lands. */
function simulate(p0: V3, v0: V3, keep = false): Flight {
  const p = p0.clone();
  const v = v0.clone();
  const dt = 1 / 120;
  let netY: number | null = null;
  const samples: Flight['samples'] = [];
  for (let i = 0; i < 1200; i++) {
    const z0 = p.z;
    step(p, v, dt);
    if (netY === null && Math.sign(z0) !== Math.sign(p.z) && z0 !== 0) netY = p.y;
    if (keep && i % 2 === 0) samples.push({ t: (i + 1) * dt, p: p.clone(), vy: v.y });
    if (p.y <= 0) break;
  }
  return { land: p, netY, samples };
}

/**
 * Find a launch velocity from `from` that lands at (tx, tz), trying each elevation in turn
 * until one clears the net.
 */
function solveShot(from: V3, tx: number, tz: number, elevs: number[]): V3 {
  const dir = new THREE.Vector3(tx - from.x, 0, tz - from.z);
  const dist = dir.length();
  dir.normalize();
  let best: V3 | null = null;
  for (const a of elevs) {
    let lo = 0.4;
    let hi = 18;
    let v = new THREE.Vector3();
    for (let i = 0; i < 22; i++) {
      const s = (lo + hi) / 2;
      v = dir.clone().multiplyScalar(Math.cos(a) * s);
      v.y = Math.sin(a) * s;
      const f = simulate(from, v);
      const d = Math.hypot(f.land.x - from.x, f.land.z - from.z);
      if (d < dist) lo = s;
      else hi = s;
    }
    const f = simulate(from, v);
    best = v;
    if (f.netY === null || f.netY > NET_H + 0.06) return v;
  }
  return best ?? new THREE.Vector3(0, 3, -Math.sign(from.z) * 3);
}

const clamp = THREE.MathUtils.clamp;
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/* ------------------------------ models ------------------------------ */

function Racket({ color, innerRef }: { color: string; innerRef: React.Ref<THREE.Group> }) {
  const head = useMemo(() => {
    const t = new THREE.TorusGeometry(0.1, 0.008, 6, 40);
    t.scale(0.78, 1, 1);
    return t;
  }, []);
  const strings = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.strokeStyle = 'rgba(232,237,245,0.85)';
    g.lineWidth = 1;
    for (let i = 4; i < 64; i += 6) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, 64);
      g.moveTo(0, i);
      g.lineTo(64, i);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, []);
  return (
    <group ref={innerRef}>
      {/* the racket is modelled pointing up from the grip at the origin */}
      <mesh position={[0, 0.07, 0]} material={mats().graphite}>
        <cylinderGeometry args={[0.014, 0.012, 0.14, 10]} />
      </mesh>
      <mesh position={[0, 0.25, 0]} material={mats().titanium}>
        <cylinderGeometry args={[0.005, 0.006, 0.22, 6]} />
      </mesh>
      <mesh position={[0, 0.45, 0]} geometry={head}>
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.5} metalness={0.4} roughness={0.35} />
      </mesh>
      <mesh position={[0, 0.45, 0]} scale={[0.78, 1, 1]}>
        <circleGeometry args={[0.096, 28]} />
        <meshBasicMaterial map={strings} transparent opacity={0.7} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
    </group>
  );
}

function netTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const g = c.getContext('2d')!;
  g.strokeStyle = 'rgba(220,226,236,0.55)';
  g.lineWidth = 1;
  for (let x = 0; x <= 256; x += 6) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, 32);
    g.stroke();
  }
  for (let y = 0; y <= 32; y += 6) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(256, y);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(2, 1);
  return t;
}

function courtLines() {
  const pts: number[] = [];
  const seg = (x1: number, z1: number, x2: number, z2: number) => pts.push(x1, 0.004, z1, x2, 0.004, z2);
  const sw = W - 0.08; // singles sideline
  seg(-W, -L, W, -L);
  seg(-W, L, W, L);
  seg(-W, -L, -W, L);
  seg(W, -L, W, L);
  seg(-sw, -L, -sw, L);
  seg(sw, -L, sw, L);
  for (const s of [-1, 1]) {
    seg(-W, s * 0.65, W, s * 0.65); // short service line
    seg(-W, s * (L - 0.25), W, s * (L - 0.25)); // doubles long service line
    seg(0, s * 0.65, 0, s * L); // centre line
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return g;
}

/* ------------------------------ game ------------------------------ */

export default function Badminton() {
  const [fx, fy, fz] = FOCUS.badminton;
  const stationIdx = STATION_IDS.indexOf('badminton');
  const { camera } = useThree();
  const geo = useMemo(() => shuttleGeometries(), []);
  const lines = useMemo(() => courtLines(), []);
  const net = useMemo(() => netTexture(), []);

  const root = useRef<THREE.Group>(null);
  const shuttle = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const youRacket = useRef<THREE.Group>(null);
  const andrewRacket = useRef<THREE.Group>(null);
  const youRing = useRef<THREE.Mesh>(null);
  const andrewRing = useRef<THREE.Mesh>(null);
  const trail = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24 * 3), 3));
    return new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#e8edf5', transparent: true, opacity: 0.35 }));
  }, []);

  const g = useRef({
    phase: 'serve' as 'serve' | 'rally' | 'dead',
    timer: 1.2,
    last: 'andrew' as Side,
    pos: new THREE.Vector3(0, 0.8, -1),
    vel: new THREE.Vector3(),
    q: new THREE.Quaternion(),
    you: new THREE.Vector3(0.3, 0, 1.4),
    youGoal: new THREE.Vector3(0.3, 0, 1.4),
    pv: new THREE.Vector2(), // pointer velocity on the floor (smoothed)
    prevPointer: new THREE.Vector3(0.3, 0, 1.4),
    andrew: new THREE.Vector3(0, 0, -1.3),
    andrewGoal: new THREE.Vector3(0, 0, -1.3),
    react: 0,
    youSwing: 0,
    andrewSwing: 0,
    serveClick: false,
    trail: [] as THREE.Vector3[],
  });

  const ray = useMemo(() => new THREE.Raycaster(), []);
  const floor = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), []);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const inv = useMemo(() => new THREE.Matrix4(), []);
  const upV = useMemo(() => new THREE.Vector3(0, 1, 0), []);

  // click to serve when it's your serve
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (Math.abs(live.station - stationIdx) > 0.5) return;
      if ((e.target as HTMLElement)?.tagName !== 'CANVAS') return;
      g.current.serveClick = true;
      live.playedAt.badminton = performance.now();
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [stationIdx]);

  /** Where Andrew should go to meet a shuttle in flight. */
  const planAndrew = () => {
    const s = g.current;
    const f = simulate(s.pos, s.vel, true);
    const hit = f.samples.find((p) => p.p.z < -0.2 && p.p.y <= REACH && (p.vy < 0 || p.p.y < 0.7));
    const at = hit ? hit.p : f.land;
    s.andrewGoal.set(clamp(at.x - 0.1, -W - 0.2, W + 0.2), 0, clamp(at.z, -L - 0.3, -0.3));
    s.react = 0.12;
  };

  const youHead = (out: V3) => out.set(g.current.you.x + 0.12, 0, g.current.you.z);
  const andrewHead = (out: V3) => out.set(g.current.andrew.x + 0.1, 0, g.current.andrew.z);

  /** Andrew's shot: play away from the visitor, punish anything high near the net. */
  const andrewShot = () => {
    const s = g.current;
    const h = s.pos.y;
    const awayX = (s.you.x > 0 ? -1 : 1) * rand(0.55, 0.85);
    let v: V3;
    let hard = false;
    if (h > 0.7 && s.pos.z > -1.5 && Math.random() < 0.7) {
      v = solveShot(s.pos, awayX, rand(0.9, 1.7), [-0.35, -0.22, -0.1, 0]);
      hard = true;
    } else {
      const r = Math.random();
      if (r < 0.42) v = solveShot(s.pos, awayX, rand(1.85, 2.1), [0.85, 0.72, 0.6]);
      else if (r < 0.75) v = solveShot(s.pos, awayX * 0.8, rand(0.3, 0.6), [0.3, 0.45, 0.6, 0.8]);
      else v = solveShot(s.pos, awayX, rand(1.3, 1.7), [0.12, 0.2, 0.3, 0.45]);
    }
    s.vel.copy(v);
    s.last = 'andrew';
    s.andrewSwing = 1;
    s.andrewGoal.set(0, 0, -1.25);
    playClick(hard ? 0.42 : 0.58, hard ? 0.4 : 0.26);
  };

  /** The visitor's shot, chosen by how the pointer is moving at contact. */
  const youShot = () => {
    const s = g.current;
    const h = s.pos.y;
    const { x: vx, y: vz } = s.pv; // vz < 0 means moving toward the net
    const aimX = Math.abs(vx) > 0.8 ? clamp(vx * 0.4, -0.85, 0.85) : (s.andrew.x > 0 ? -1 : 1) * 0.6;
    let v: V3;
    let hard = false;
    if (vz < -1.4) {
      if (h > 0.55) {
        v = solveShot(s.pos, aimX, rand(-1.7, -1.1), [-0.35, -0.22, -0.1, 0]);
        hard = true;
      } else v = solveShot(s.pos, aimX, -1.6, [0.15, 0.25, 0.35, 0.5]);
    } else if (vz > 1.1) v = solveShot(s.pos, aimX, rand(-2.1, -1.85), [0.85, 0.72, 0.6]);
    else if (s.pos.z < 1.1) v = solveShot(s.pos, aimX * 0.8, rand(-0.6, -0.35), [0.3, 0.45, 0.6, 0.8]);
    else v = solveShot(s.pos, aimX, rand(-1.9, -1.5), [0.7, 0.55, 0.85]);
    s.vel.copy(v);
    s.last = 'you';
    s.youSwing = 1;
    live.playedAt.badminton = performance.now();
    playClick(hard ? 0.42 : 0.6, hard ? 0.4 : 0.26);
    planAndrew();
  };

  const startServe = () => {
    const s = g.current;
    const r = useRally.getState();
    s.phase = 'serve';
    s.timer = r.server === 'andrew' ? 1.1 : 4;
    s.serveClick = false;
    s.vel.set(0, 0, 0);
    s.trail = [];
    // rally scoring: serve from the right court on an even score, left on odd
    const score = r.server === 'andrew' ? r.andrew : r.you;
    const side = score % 2 === 0 ? 1 : -1;
    if (r.server === 'andrew') s.andrewGoal.set(-side * 0.45, 0, -0.95);
    else s.youGoal.set(side * 0.45, 0, 0.95);
  };

  useFrame((state, rawDt) => {
    const s = g.current;
    const grp = root.current;
    if (!grp) return;
    const active = Math.abs(live.station - stationIdx) < 0.6;
    if (!active) return;
    const dt = Math.min(rawDt, 1 / 30) * SIM;

    // pointer → a point on the floor of the near half
    ray.setFromCamera(new THREE.Vector2(live.pointer.x, live.pointer.y), camera);
    grp.updateWorldMatrix(true, false);
    inv.copy(grp.matrixWorld).invert();
    const r = ray.ray.clone().applyMatrix4(inv);
    if (r.intersectPlane(floor, tmp)) {
      const px = clamp(tmp.x, -W - 0.3, W + 0.3);
      const pz = clamp(tmp.z, 0.25, L + 0.4);
      const ivd = 1 / Math.max(rawDt, 1 / 240);
      s.pv.x += ((px - s.prevPointer.x) * ivd - s.pv.x) * 0.3;
      s.pv.y += ((pz - s.prevPointer.z) * ivd - s.pv.y) * 0.3;
      s.prevPointer.set(px, 0, pz);
      if (s.phase !== 'serve' || useRally.getState().server === 'andrew') s.youGoal.set(px, 0, pz);
    }

    // players move with a top speed; the visitor is quick, Andrew is quicker to read the play
    const move = (p: V3, goal: V3, max: number) => {
      tmp.copy(goal).sub(p);
      const d = tmp.length();
      if (d > 1e-4) p.addScaledVector(tmp, Math.min(1, (max * dt) / d));
    };
    move(s.you, s.youGoal, 4.6 * SHUTTLE_PACE);
    if (s.react > 0) s.react -= dt;
    else move(s.andrew, s.andrewGoal, 3.0 * SHUTTLE_PACE);

    const head = new THREE.Vector3();
    const rally = useRally.getState();

    if (s.phase === 'serve') {
      // shuttle waits by the server's racket
      if (rally.server === 'andrew') andrewHead(head);
      else youHead(head);
      s.pos.set(head.x, 0.55 + Math.sin(state.clock.elapsedTime * 3) * 0.02, head.z);
      s.timer -= dt;
      if (rally.server === 'you' && s.serveClick) s.timer = 0;
      if (s.timer <= 0 && !rally.winner) {
        s.phase = 'rally';
        if (rally.server === 'andrew') {
          const tx = -Math.sign(s.andrew.x || 1) * rand(0.35, 0.8);
          const deep = Math.random() < 0.6;
          s.vel.copy(deep ? solveShot(s.pos, tx, rand(1.85, 2.05), [0.85, 0.72]) : solveShot(s.pos, tx, rand(0.72, 0.9), [0.35, 0.5, 0.65]));
          s.last = 'andrew';
          s.andrewSwing = 1;
          playClick(0.58, 0.24);
        } else {
          const tx = -Math.sign(s.you.x || 1) * rand(0.35, 0.8);
          s.vel.copy(solveShot(s.pos, tx, rand(-2.05, -1.8), [0.85, 0.72]));
          s.last = 'you';
          s.youSwing = 1;
          playClick(0.6, 0.24);
          planAndrew();
        }
      }
    } else if (s.phase === 'rally') {
      const n = 4;
      // the shuttle flies at 1.25× real time (same arcs, just quicker)
      for (let i = 0; i < n; i++) step(s.pos, s.vel, (dt * SHUTTLE_PACE) / n);
      // contact checks
      if (s.last !== 'you' && s.vel.z > 0 && s.pos.z > 0.15 && s.pos.y > 0.05 && s.pos.y < REACH + 0.15) {
        youHead(head);
        if (Math.hypot(head.x - s.pos.x, head.z - s.pos.z) < 0.4) youShot();
      } else if (s.last !== 'andrew' && s.vel.z < 0 && s.pos.z < -0.15 && s.pos.y > 0.05 && s.pos.y < REACH + 0.2) {
        andrewHead(head);
        if (Math.hypot(head.x - s.pos.x, head.z - s.pos.z) < 0.38) andrewShot();
      }
      if (s.pos.y <= 0.02) {
        s.pos.y = 0.02;
        const inside = Math.abs(s.pos.x) <= W + 0.03 && Math.abs(s.pos.z) <= L + 0.03;
        const landedOn: Side = s.pos.z > 0 ? 'you' : 'andrew';
        const winner: Side = inside ? (landedOn === 'you' ? 'andrew' : 'you') : s.last === 'you' ? 'andrew' : 'you';
        playClick(0.25, 0.1);
        if (winner === 'you') {
          useDiscovery.getState().discover('shuttle');
          playChime(76);
        }
        useRally.getState().point(winner);
        s.phase = 'dead';
        s.timer = useRally.getState().winner ? 3 : 1.3;
        s.andrewGoal.set(0, 0, -1.25);
      }
    } else if (s.phase === 'dead') {
      s.timer -= dt;
      if (s.timer <= 0) {
        if (useRally.getState().winner) useRally.getState().reset();
        startServe();
      }
    }

    // shuttle orientation: cork leads along the flight; tips over once it lands
    const goal = new THREE.Quaternion();
    if (s.phase === 'rally' && s.vel.lengthSq() > 0.01) goal.setFromUnitVectors(upV, tmp.copy(s.vel).normalize().negate());
    else if (s.phase === 'dead') goal.setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1.25);
    s.q.slerp(goal, 1 - Math.exp(-rawDt * (s.phase === 'rally' ? 12 : 5)));
    if (shuttle.current) {
      shuttle.current.position.copy(s.pos);
      shuttle.current.quaternion.copy(s.q);
    }
    if (shadow.current) {
      shadow.current.position.set(s.pos.x, 0.006, s.pos.z);
      const k = clamp(1 - s.pos.y / 2.5, 0.2, 1);
      shadow.current.scale.setScalar(0.6 + (1 - k) * 0.8);
      (shadow.current.material as THREE.MeshBasicMaterial).opacity = 0.45 * k;
    }
    // trail
    if (s.phase === 'rally') s.trail.push(s.pos.clone());
    if (s.trail.length > 24 || (s.phase !== 'rally' && s.trail.length)) s.trail.shift();
    const arr = trail.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < 24; i++) {
      const p = s.trail[Math.min(i, s.trail.length - 1)] ?? s.pos;
      arr.setXYZ(i, p.x, p.y, p.z);
    }
    arr.needsUpdate = true;
    trail.geometry.setDrawRange(0, Math.max(0, s.trail.length));

    // rackets: held at the shuttle's height when it's coming to you, swing on contact
    const pose = (grpR: THREE.Group | null, p: V3, mine: boolean, swing: number, facing: 1 | -1) => {
      if (!grpR) return;
      const incoming = s.phase === 'rally' && (mine ? s.vel.z > 0 && s.pos.z > 0 : s.vel.z < 0 && s.pos.z < 0);
      const hY = incoming ? clamp(s.pos.y - 0.45, 0.15, REACH - 0.45) : 0.35;
      grpR.position.x = p.x + 0.12 * (mine ? 1 : 0.85);
      grpR.position.z = p.z;
      grpR.position.y += (hY - grpR.position.y) * (1 - Math.exp(-rawDt * 10));
      grpR.rotation.set(-facing * (0.25 + swing * 1.4), 0, -0.25 + swing * 0.6);
    };
    s.youSwing = Math.max(0, s.youSwing - rawDt * 4);
    s.andrewSwing = Math.max(0, s.andrewSwing - rawDt * 4);
    pose(youRacket.current, s.you, true, s.youSwing, 1);
    pose(andrewRacket.current, s.andrew, false, s.andrewSwing, -1);
    youRing.current?.position.set(s.you.x, 0.008, s.you.z);
    andrewRing.current?.position.set(s.andrew.x, 0.008, s.andrew.z);
  });

  return (
    <group ref={root} position={[fx + 0.5, fy - 0.85, fz - 0.3]} rotation={[0.24, -0.5, 0.06]} scale={0.95}>
      {/* court */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[W * 2 + 0.6, L * 2 + 0.8]} />
        <meshStandardMaterial color="#141022" roughness={0.75} metalness={0.1} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
        <planeGeometry args={[W * 2, L * 2]} />
        <meshStandardMaterial color="#1d1534" roughness={0.6} metalness={0.15} />
      </mesh>
      <lineSegments geometry={lines}>
        <lineBasicMaterial color="#e8edf5" transparent opacity={0.8} />
      </lineSegments>
      {/* net, tape and posts */}
      <mesh position={[0, NET_H / 2 + 0.07, 0]}>
        <planeGeometry args={[W * 2 + 0.1, NET_H - 0.14]} />
        <meshBasicMaterial map={net} transparent side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh position={[0, NET_H, 0]}>
        <boxGeometry args={[W * 2 + 0.1, 0.03, 0.006]} />
        <meshStandardMaterial color="#f2f5fa" emissive="#f2f5fa" emissiveIntensity={0.2} />
      </mesh>
      {[-1, 1].map((sx) => (
        <mesh key={sx} position={[sx * (W + 0.08), NET_H / 2 + 0.01, 0]} material={mats().titanium}>
          <cylinderGeometry args={[0.018, 0.022, NET_H + 0.02, 10]} />
        </mesh>
      ))}
      {/* players: a ring on the floor and a racket each */}
      <mesh ref={youRing} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.14, 0.17, 40]} />
        <meshBasicMaterial color={ION} transparent opacity={0.7} toneMapped={false} />
      </mesh>
      <mesh ref={andrewRing} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.14, 0.17, 40]} />
        <meshBasicMaterial color={ORCHID} transparent opacity={0.7} toneMapped={false} />
      </mesh>
      <Racket color={ION} innerRef={youRacket} />
      <Racket color={ORCHID} innerRef={andrewRacket} />
      {/* shuttle */}
      <group ref={shuttle} scale={0.3}>
        <mesh geometry={geo.cork}>
          <meshPhysicalMaterial color="#f3efe6" roughness={0.5} sheen={0.4} sheenColor="#ffffff" />
        </mesh>
        <mesh geometry={geo.tape}>
          <meshStandardMaterial color="#2a5bd7" roughness={0.45} side={THREE.DoubleSide} />
        </mesh>
        <mesh geometry={geo.skirt}>
          <meshStandardMaterial color="#fbfcff" roughness={0.6} side={THREE.DoubleSide} transparent opacity={0.92} emissive="#ffffff" emissiveIntensity={0.08} />
        </mesh>
        <mesh geometry={geo.rim}>
          <meshStandardMaterial color="#d8dce4" roughness={0.5} />
        </mesh>
      </group>
      <mesh ref={shadow} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.06, 20]} />
        <meshBasicMaterial color="#000" transparent opacity={0.4} depthWrite={false} />
      </mesh>
      <primitive object={trail} />
      <pointLight position={[0, 2.2, 0.6]} intensity={14} distance={7} color="#e8edf5" />
    </group>
  );
}
