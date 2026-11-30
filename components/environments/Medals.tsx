'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Edges, RoundedBox } from '@react-three/drei';
import { mats } from '@/lib/materials';
import { live } from '@/stores/worldStore';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { playMetal } from '@/lib/audio';

/** Every medal is gold; the ribbons and emblems tell them apart. */
export const MEDAL: Record<string, { metal: string; deep: string; ribbon: string; stripe: string; emblem: 'star' | 'rings' | 'knight' | 'leaf' }> = {
  // five golds: bright yellow gold, warm rose gold, dark antique gold, pale champagne gold, deep bronze gold
  gold: { metal: '#e8c25a', deep: '#7a5a1c', ribbon: '#1f3f8f', stripe: '#e8c76a', emblem: 'star' },
  silver: { metal: '#c99a4a', deep: '#4a3210', ribbon: '#0e6f68', stripe: '#36F3D6', emblem: 'rings' },
  orchid: { metal: '#d9a27a', deep: '#5e3420', ribbon: '#4b2273', stripe: '#CA7CFF', emblem: 'knight' },
  ion: { metal: '#e6d08e', deep: '#6d5a2a', ribbon: '#16504a', stripe: '#5CF2C0', emblem: 'leaf' },
  court: { metal: '#a8772c', deep: '#3a250a', ribbon: '#7a1f2b', stripe: '#f0c75e', emblem: 'star' },
};

/* ------------------------------ medal body ------------------------------ */

/** Raised rim, bevelled edge, recessed field, slight dome: revolved from a profile so it has real relief. */
function medalBody() {
  const pts = [
    [0.0, 0.03],
    [0.12, 0.027],
    [0.25, 0.019],
    [0.268, 0.02],
    [0.279, 0.034],
    [0.292, 0.043],
    [0.345, 0.044],
    [0.368, 0.038],
    [0.38, 0.024],
    [0.384, 0.0],
    [0.38, -0.024],
    [0.368, -0.036],
    [0.34, -0.04],
    [0.0, -0.034],
  ].map(([r, h]) => new THREE.Vector2(r, h));
  // revolve, then turn so the face looks down +Z
  const g = new THREE.LatheGeometry(pts.reverse(), 96);
  g.rotateX(Math.PI / 2);
  return g;
}

/** A laurel wreath of bevelled leaves around the field. */
function wreath() {
  const leaf = new THREE.Shape();
  leaf.moveTo(0, -0.028);
  leaf.quadraticCurveTo(0.016, 0, 0, 0.03);
  leaf.quadraticCurveTo(-0.016, 0, 0, -0.028);
  const one = new THREE.ExtrudeGeometry(leaf, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.004, bevelSegments: 3, curveSegments: 8 });
  const parts: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4();
  for (const side of [-1, 1])
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + side * (0.35 + i * 0.235);
      const r = 0.215;
      const tilt = side * (Math.PI / 2 + 0.45);
      m.makeTranslation(Math.cos(a) * r, Math.sin(a) * r, 0.022).multiply(new THREE.Matrix4().makeRotationZ(a + tilt));
      const leafG = one.clone().applyMatrix4(m);
      parts.push(leafG);
      // inner leaf, staggered
      m.makeTranslation(Math.cos(a + side * 0.11) * (r - 0.03), Math.sin(a + side * 0.11) * (r - 0.03), 0.021).multiply(new THREE.Matrix4().makeRotationZ(a + tilt - side * 0.6));
      parts.push(one.clone().applyMatrix4(m).scale(0.85, 0.85, 1));
    }
  return mergeAll(parts);
}

function mergeAll(list: THREE.BufferGeometry[]) {
  const nonIdx = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of nonIdx) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of nonIdx) {
    g.computeVertexNormals();
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

function emblemGeometry(kind: 'star' | 'rings' | 'knight' | 'leaf') {
  const bevel = { depth: 0.01, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.006, bevelSegments: 3, curveSegments: 16 };
  const sh = new THREE.Shape();
  if (kind === 'star') {
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 0.055 : 0.13;
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      if (i) sh.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      else sh.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
  } else if (kind === 'knight') {
    // a chess knight in profile
    const p = [
      [-0.07, -0.12], [0.08, -0.12], [0.08, -0.095], [0.05, -0.08], [0.06, -0.01], [0.075, 0.06], [0.05, 0.11],
      [0.0, 0.135], [-0.02, 0.15], [-0.035, 0.12], [-0.08, 0.08], [-0.095, 0.045], [-0.08, 0.025], [-0.035, 0.04],
      [-0.02, 0.015], [-0.06, -0.04], [-0.05, -0.08], [-0.075, -0.095],
    ];
    sh.moveTo(p[0][0], p[0][1]);
    for (const [x, y] of p.slice(1)) sh.lineTo(x, y);
  } else if (kind === 'leaf') {
    // a maple-like leaf, simplified
    const p: [number, number][] = [];
    for (let i = 0; i <= 22; i++) {
      const a = (i / 22) * Math.PI * 2 + Math.PI / 2;
      const lobes = 0.08 + 0.05 * Math.pow(Math.abs(Math.cos(a * 2.5)), 3);
      p.push([Math.cos(a) * lobes, Math.sin(a) * lobes * 1.1]);
    }
    sh.moveTo(p[0][0], p[0][1]);
    for (const [x, y] of p.slice(1)) sh.lineTo(x, y);
  } else {
    sh.absarc(0, 0, 0.12, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, 0.085, 0, Math.PI * 2, true);
    sh.holes.push(hole);
    const g1 = new THREE.ExtrudeGeometry(sh, bevel);
    const dot = new THREE.Shape();
    dot.absarc(0, 0, 0.05, 0, Math.PI * 2, false);
    return mergeAll([g1, new THREE.ExtrudeGeometry(dot, bevel)]).translate(0, 0, 0.02);
  }
  return new THREE.ExtrudeGeometry(sh, bevel).translate(0, 0, 0.02);
}

/** Fine concentric turning marks and a darker patina toward the recesses, so the metal isn't one flat colour. */
function metalMaps(base: string, deep: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  grd.addColorStop(0, base);
  grd.addColorStop(0.62, base);
  grd.addColorStop(0.7, deep);
  grd.addColorStop(0.76, base);
  grd.addColorStop(1, base);
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  g.globalAlpha = 0.08;
  for (let r = 4; r < 128; r += 2) {
    g.strokeStyle = r % 4 ? '#000' : '#fff';
    g.beginPath();
    g.arc(128, 128, r, 0, Math.PI * 2);
    g.stroke();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  // roughness: brushed rings
  const r = document.createElement('canvas');
  r.width = r.height = 256;
  const rg = r.getContext('2d')!;
  rg.fillStyle = '#5a5a5a';
  rg.fillRect(0, 0, 256, 256);
  for (let k = 2; k < 128; k += 1.5) {
    rg.strokeStyle = `rgba(${Math.random() > 0.5 ? 255 : 0},${Math.random() > 0.5 ? 255 : 0},${Math.random() > 0.5 ? 255 : 0},0.12)`;
    rg.beginPath();
    rg.arc(128, 128, k, 0, Math.PI * 2);
    rg.stroke();
  }
  const rough = new THREE.CanvasTexture(r);
  return { map, rough };
}

/** Grosgrain ribbon: a woven rib across the width, two stripes along the edges. */
function ribbonTexture(base: string, stripe: string) {
  const W = 128;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  // satin body with a soft sheen falling off toward the edges
  const body = g.createLinearGradient(0, 0, W, 0);
  const col = new THREE.Color(base);
  const dark = '#' + col.clone().multiplyScalar(0.55).getHexString();
  body.addColorStop(0, dark);
  body.addColorStop(0.5, base);
  body.addColorStop(1, dark);
  g.fillStyle = body;
  g.fillRect(0, 0, W, H);
  // bound edges, a pair of accent stripes and a bright centre line
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.fillRect(0, 0, 5, H);
  g.fillRect(W - 5, 0, 5, H);
  g.fillStyle = stripe;
  g.fillRect(12, 0, 10, H);
  g.fillRect(W - 22, 0, 10, H);
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.fillRect(26, 0, 3, H);
  g.fillRect(W - 29, 0, 3, H);
  g.fillStyle = stripe;
  g.fillRect(W / 2 - 9, 0, 18, H);
  g.fillStyle = 'rgba(255,255,255,0.75)';
  g.fillRect(W / 2 - 2, 0, 4, H);
  // fine twill weave
  for (let y = 0; y < H; y += 3) {
    g.fillStyle = y % 6 ? 'rgba(0,0,0,0.13)' : 'rgba(255,255,255,0.07)';
    g.fillRect(0, y, W, 1);
  }
  for (let k = -H; k < W; k += 6) {
    g.strokeStyle = 'rgba(255,255,255,0.035)';
    g.beginPath();
    g.moveTo(k, 0);
    g.lineTo(k + H, H);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 2);
  t.anisotropy = 8;
  return t;
}

/** Push a ribbon layer along its normal, so two layers give the strap real thickness. */
function thickLayer(m: THREE.MeshPhysicalMaterial, offset: number) {
  const out = m.clone();
  out.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed += objectNormal * ${offset.toFixed(4)};`);
  };
  out.customProgramCacheKey = () => 'ribbon' + offset;
  return out;
}

/* ------------------------------ cloth + rigid medal ------------------------------ */

const COLS = 4;
const ROWS = 18;
const STRAND_W = 0.21;
const STRAND_L = 1.22;
const HOOK_Y = 1.72;
const FLOOR_Y = -0.58;
const G = 9.8;
const RING_UP = 0.43; // ring above the medal centre

interface Sim {
  p: Float32Array; // positions
  q: Float32Array; // previous positions
  w: Float32Array; // inverse mass
  cons: { a: number; b: number; d: number; k: number }[];
  n: number;
  medal: number; // first medal particle: centre, ring, left, right, front
  grab: number;
  grabTo: THREE.Vector3;
  floor: number;
}

const idx = (strand: number, r: number, c: number) => strand * ROWS * COLS + r * COLS + c;

function buildSim(): Sim {
  const nCloth = 2 * ROWS * COLS;
  const n = nCloth + 5;
  const p = new Float32Array(n * 3);
  const w = new Float32Array(n);
  const set = (i: number, x: number, y: number, z: number) => {
    p[i * 3] = x;
    p[i * 3 + 1] = y;
    p[i * 3 + 2] = z;
  };
  const medalY = HOOK_Y - STRAND_L - RING_UP;
  const ringY = medalY + RING_UP;
  for (let s = 0; s < 2; s++) {
    const side = s ? 1 : -1;
    for (let r = 0; r < ROWS; r++) {
      const v = r / (ROWS - 1);
      for (let c = 0; c < COLS; c++) {
        const u = c / (COLS - 1) - 0.5;
        // the two strands leave the hook side by side and gather into the ring
        const topX = side * (STRAND_W / 2 + 0.012) + u * STRAND_W;
        const botX = side * 0.026 + u * 0.05;
        set(idx(s, r, c), topX + (botX - topX) * v, HOOK_Y + (ringY - HOOK_Y) * v, side * 0.012 * (1 - v));
        w[idx(s, r, c)] = r === 0 ? 0 : 1;
      }
    }
  }
  const m = nCloth;
  set(m, 0, medalY, 0);
  set(m + 1, 0, ringY, 0);
  set(m + 2, -0.3, medalY, 0);
  set(m + 3, 0.3, medalY, 0);
  set(m + 4, 0, medalY, 0.16);
  for (let i = 0; i < 5; i++) w[m + i] = 0.012; // very heavy: the metal drags the ribbon taut
  const cons: Sim['cons'] = [];
  const dist = (a: number, b: number) => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
  const link = (a: number, b: number, k = 1) => cons.push({ a, b, d: dist(a, b), k });
  for (let s = 0; s < 2; s++)
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        const i = idx(s, r, c);
        if (c + 1 < COLS) link(i, idx(s, r, c + 1));
        if (r + 1 < ROWS) link(i, idx(s, r + 1, c));
        if (r + 1 < ROWS && c + 1 < COLS) {
          link(i, idx(s, r + 1, c + 1), Math.min(1, RIGID * 0.6));
          link(idx(s, r, c + 1), idx(s, r + 1, c), Math.min(1, RIGID * 0.6));
        }
        // bending springs: the ribbon bends and twists, but holds its shape
        if (r + 2 < ROWS) link(i, idx(s, r + 2, c), Math.min(1, RIGID * 0.45));
        if (c + 2 < COLS) link(i, idx(s, r, c + 2), 1);
        if (r + 3 < ROWS) link(i, idx(s, r + 3, c), (RIGID - 1) * 0.4);
      }
  // rigid medal: every pair
  for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) link(m + a, m + b, 1);
  // ribbon ends gathered through the ring
  for (let s = 0; s < 2; s++) for (let c = 0; c < COLS; c++) link(idx(s, ROWS - 1, c), m + 1, 1);
  return { p, q: p.slice(), w, cons, n, medal: m, grab: -1, grabTo: new THREE.Vector3(), floor: FLOOR_Y };
}

/** How much stiffer the ribbon is than a loose cloth strap (1.8 = 80% more rigid). */
const RIGID = 1.8;

function step(sim: Sim, dt: number, iterations: number) {
  const { p, q, w, n } = sim;
  const damp = Math.exp(-dt * 2.4); // heavy and well damped: it settles instead of bouncing
  for (let i = 0; i < n; i++) {
    if (w[i] === 0) continue;
    const k = i * 3;
    for (let a = 0; a < 3; a++) {
      const v = (p[k + a] - q[k + a]) * damp;
      q[k + a] = p[k + a];
      p[k + a] += v + (a === 1 ? -G * dt * dt : 0);
    }
  }
  if (sim.grab >= 0) {
    const k = sim.grab * 3;
    // heavy: the held point follows your hand with a lag instead of snapping to it
    p[k] += (sim.grabTo.x - p[k]) * 0.035;
    p[k + 1] += (sim.grabTo.y - p[k + 1]) * 0.035;
    p[k + 2] += (sim.grabTo.z - p[k + 2]) * 0.035;
  }
  for (let it = 0; it < iterations; it++) {
    for (const c of sim.cons) {
      const wa = sim.grab === c.a ? 0 : w[c.a];
      const wb = sim.grab === c.b ? 0 : w[c.b];
      const ws = wa + wb;
      if (ws === 0) continue;
      const a = c.a * 3;
      const b = c.b * 3;
      const dx = p[b] - p[a];
      const dy = p[b + 1] - p[a + 1];
      const dz = p[b + 2] - p[a + 2];
      const len = Math.hypot(dx, dy, dz) || 1e-6;
      const s = ((len - c.d) / len / ws) * c.k;
      p[a] += dx * s * wa;
      p[a + 1] += dy * s * wa;
      p[a + 2] += dz * s * wa;
      p[b] -= dx * s * wb;
      p[b + 1] -= dy * s * wb;
      p[b + 2] -= dz * s * wb;
    }
    // the step top
    for (let i = 0; i < n; i++) if (p[i * 3 + 1] < sim.floor) p[i * 3 + 1] = sim.floor;
  }
}

/* --------------------------- medal-to-medal contact --------------------------- */

/** Every hanging medal on the podium, with its x offset, so neighbours can knock into each other. */
const rack: { sim: Sim; x: number; index: number; lastHit: number }[] = [];
const MEDAL_R = 0.39;

/** Push overlapping medals apart (they hang in about the same plane, so their discs collide like circles). */
function collide(me: (typeof rack)[number], now: number) {
  const a = me.sim;
  const ma = a.medal * 3;
  for (const other of rack) {
    if (other === me) continue;
    const b = other.sim;
    const mb = b.medal * 3;
    const dx = b.p[mb] + other.x - (a.p[ma] + me.x);
    const dy = b.p[mb + 1] - a.p[ma + 1];
    const dz = b.p[mb + 2] - a.p[ma + 2];
    const dist = Math.hypot(dx, dy, dz);
    const min = MEDAL_R * 2;
    if (dist >= min || dist < 1e-5) continue;
    const nx = dx / dist;
    const ny = dy / dist;
    const nz = dz / dist;
    // closing speed along the contact normal, for the sound
    const va = [a.p[ma] - a.q[ma], a.p[ma + 1] - a.q[ma + 1], a.p[ma + 2] - a.q[ma + 2]];
    const vb = [b.p[mb] - b.q[mb], b.p[mb + 1] - b.q[mb + 1], b.p[mb + 2] - b.q[mb + 2]];
    const closing = ((va[0] - vb[0]) * nx + (va[1] - vb[1]) * ny + (va[2] - vb[2]) * nz) * 120;
    // a held medal doesn't give way; otherwise they share the push
    const ka = a.grab >= 0 ? 0 : b.grab >= 0 ? 1 : 0.5;
    const kb = 1 - ka;
    // resolve gently each substep, so a chain of medals can't fling the last one away
    const push = Math.min(min - dist, 0.012);
    // a dead, inelastic contact: the approach speed along the normal is absorbed (no rebound),
    // and metal-on-metal friction drags on the sliding part
    const rel = [va[0] - vb[0], va[1] - vb[1], va[2] - vb[2]];
    const vn = Math.max(0, rel[0] * nx + rel[1] * ny + rel[2] * nz);
    const FRICTION = 0.35;
    const tx = (rel[0] - nx * vn) * FRICTION;
    const ty = (rel[1] - ny * vn) * FRICTION;
    const tz = (rel[2] - nz * vn) * FRICTION;
    for (let i = 0; i < 5; i++) {
      const pa = (a.medal + i) * 3;
      const pb = (b.medal + i) * 3;
      // separating them must not add speed: move the previous position by the same amount
      a.p[pa] -= nx * push * ka;
      a.p[pa + 1] -= ny * push * ka;
      a.p[pa + 2] -= nz * push * ka;
      a.q[pa] -= nx * push * ka;
      a.q[pa + 1] -= ny * push * ka;
      a.q[pa + 2] -= nz * push * ka;
      b.p[pb] += nx * push * kb;
      b.p[pb + 1] += ny * push * kb;
      b.p[pb + 2] += nz * push * kb;
      b.q[pb] += nx * push * kb;
      b.q[pb + 1] += ny * push * kb;
      b.q[pb + 2] += nz * push * kb;
      // then take away the closing speed (v = p - q, so raising q lowers v)
      a.q[pa] += (nx * vn + tx) * ka;
      a.q[pa + 1] += (ny * vn + ty) * ka;
      a.q[pa + 2] += (nz * vn + tz) * ka;
      b.q[pb] -= (nx * vn + tx) * kb;
      b.q[pb + 1] -= (ny * vn + ty) * kb;
      b.q[pb + 2] -= (nz * vn + tz) * kb;
    }
    if (closing > 0.6 && me.index < other.index && now - me.lastHit > 90 && now - other.lastHit > 90) {
      me.lastHit = now;
      other.lastHit = now;
      playMetal(Math.min(0.08, 0.02 + closing * 0.025), 1 + (me.index + other.index) * 0.03);
    }
  }
}

const basis = new THREE.Matrix4();
const vA = new THREE.Vector3();
const vB = new THREE.Vector3();
const vC = new THREE.Vector3();

/** A soft radial shadow, for contact shading without a shadow map. */
let shadowMat: THREE.MeshBasicMaterial | null = null;
function softShadow() {
  if (shadowMat) return shadowMat;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(0,0,0,0.7)');
  r.addColorStop(0.55, 'rgba(0,0,0,0.35)');
  r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  shadowMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  return shadowMat;
}

let outlineMat: THREE.MeshBasicMaterial | null = null;
function outline() {
  return (outlineMat ??= new THREE.MeshBasicMaterial({ color: '#050608', side: THREE.BackSide }));
}

/** One stepped podium for all the medals: tallest in the middle, matte stone, gold-edged steps, soft contact shading. */
export function MedalPodium({ count, spacing, tops }: { count: number; spacing: number; tops: number[] }) {
  // each step its own stone: slate, blue-grey, graphite, warm grey, deep teal-grey
  const TINTS = ['#3d4450', '#383f52', '#45464c', '#4a4440', '#33454a'];
  const stones = useMemo(() => TINTS.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.92, metalness: 0.05 })), []);
  const caps = useMemo(() => TINTS.map((c) => new THREE.MeshStandardMaterial({ color: new THREE.Color(c).offsetHSL(0, 0, 0.05), roughness: 0.75, metalness: 0.05 })), []);
  const trim = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#e3bd5c', metalness: 1, roughness: 0.25, clearcoat: 0.5, emissive: '#7a5a1c', emissiveIntensity: 0.15 }), []);
  const floor = -1.3;
  const depth = 0.95;
  return (
    <group>
      {tops.map((top, i) => {
        const x = (i - (count - 1) / 2) * spacing;
        const h = top - floor;
        return (
          <group key={i} position={[x, 0, 0]}>
            <RoundedBox args={[spacing + 0.002, h - 0.04, depth]} radius={0.02} smoothness={3} position={[0, floor + (h - 0.04) / 2, 0]} material={stones[i % stones.length]} />
            {/* crisp edges on every step */}
            <mesh position={[0, floor + (h - 0.04) / 2, 0]}>
              <boxGeometry args={[spacing + 0.004, h - 0.04, depth + 0.002]} />
              <meshBasicMaterial visible={false} />
              <Edges threshold={20} color="#8a93a3" />
            </mesh>
            <RoundedBox args={[spacing + 0.002, 0.04, depth + 0.03]} radius={0.012} smoothness={3} position={[0, top - 0.02, 0.0]} material={caps[i % caps.length]} />
            <mesh position={[0, top - 0.045, depth / 2 + 0.017]} rotation={[0, 0, Math.PI / 2]} material={trim}>
              <cylinderGeometry args={[0.006, 0.006, spacing - 0.02, 8]} />
            </mesh>
            {/* contact shading where the stand meets the step */}
            <mesh position={[0, top + 0.002, -0.27]} rotation={[-Math.PI / 2, 0, 0]} material={softShadow()}>
              <planeGeometry args={[0.32, 0.32]} />
            </mesh>
          </group>
        );
      })}
      {/* darker shading pooled around the base */}
      <mesh position={[0, floor + 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]} material={softShadow()}>
        <planeGeometry args={[count * spacing + 1.6, depth + 1.4]} />
      </mesh>
    </group>
  );
}

export function HangingMedal({ index, count, kind, baseY = -0.56, spacing = 1.15 }: { index: number; count: number; kind: keyof typeof MEDAL; baseY?: number; spacing?: number }) {
  const look = MEDAL[kind];
  const reduced = useReducedMotion();
  const { camera, gl } = useThree();
  const root = useRef<THREE.Group>(null);
  const medal = useRef<THREE.Group>(null);
  const sim = useMemo(() => {
    const s = buildSim();
    // settle into a natural hang before the first frame
    s.floor = baseY;
    for (let i = 0; i < 240; i++) step(s, 1 / 120, 6);
    return s;
  }, [baseY]);
  const x = (index - (count - 1) / 2) * spacing;
  useEffect(() => {
    const entry = { sim, x, index, lastHit: 0 };
    rack.push(entry);
    return () => {
      rack.splice(rack.indexOf(entry), 1);
    };
  }, [sim, x, index]);
  const parts = useMemo(() => {
    const { map, rough } = metalMaps(look.metal, look.deep);
    const metal = new THREE.MeshPhysicalMaterial({ color: '#ffffff', map, roughnessMap: rough, metalness: 0.92, roughness: 0.22 + (index % 3) * 0.08, clearcoat: 0.35, clearcoatRoughness: 0.25, envMapIntensity: 1.8, emissive: look.deep, emissiveIntensity: 0.12 });
    const relief = new THREE.MeshPhysicalMaterial({ color: look.metal, metalness: 0.95, roughness: 0.16, clearcoat: 0.6, envMapIntensity: 2.2, emissive: look.deep, emissiveIntensity: 0.18 });
    // planar UVs for the lathe so the patina rings sit on the face
    const body = medalBody();
    const pos = body.attributes.position;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = pos.getX(i) / 0.77 + 0.5;
      uv[i * 2 + 1] = pos.getY(i) / 0.77 + 0.5;
    }
    body.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const ribbonTex = ribbonTexture(look.ribbon, look.stripe);
    const ribbonBase = new THREE.MeshPhysicalMaterial({ map: ribbonTex, roughness: 0.5, sheen: 1, sheenColor: new THREE.Color(look.stripe), sheenRoughness: 0.35, clearcoat: 0.25, clearcoatRoughness: 0.5, side: THREE.DoubleSide });
    const ribbonMat = thickLayer(ribbonBase, 0.006);
    const ribbonBack = thickLayer(ribbonBase, -0.006);
    const chrome = new THREE.MeshPhysicalMaterial({ color: '#e4e9ef', metalness: 1, roughness: 0.2, clearcoat: 0.5, envMapIntensity: 2 });
    const strands = [0, 1].map(() => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ROWS * COLS * 3), 3));
      const uvs = new Float32Array(ROWS * COLS * 2);
      const ind: number[] = [];
      for (let r = 0; r < ROWS; r++)
        for (let c = 0; c < COLS; c++) {
          uvs[(r * COLS + c) * 2] = c / (COLS - 1);
          uvs[(r * COLS + c) * 2 + 1] = 1 - r / (ROWS - 1);
          if (r + 1 < ROWS && c + 1 < COLS) {
            const i = r * COLS + c;
            ind.push(i, i + COLS, i + 1, i + 1, i + COLS, i + COLS + 1);
          }
        }
      g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      g.setIndex(ind);
      return g;
    });
    return {
      metal, relief, body, wreath: wreath(), emblem: emblemGeometry(look.emblem), ribbonMat, ribbonBack, chrome, strands };
  }, [look]);
  useEffect(
    () => () => {
      parts.metal.map?.dispose();
      parts.metal.roughnessMap?.dispose();
      parts.ribbonMat.map?.dispose();
    },
    [parts],
  );

  // dragging: grab the nearest particle and pull it along a plane facing the camera
  const plane = useMemo(() => new THREE.Plane(), []);
  const ray = useMemo(() => new THREE.Raycaster(), []);
  const ndc = useMemo(() => new THREE.Vector2(), []);
  const hit = useMemo(() => new THREE.Vector3(), []);
  const moved = useRef(false);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (sim.grab < 0 || !root.current) return;
      const r = gl.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      if (ray.ray.intersectPlane(plane, hit)) {
        sim.grabTo.copy(root.current.worldToLocal(hit));
        // a ribbon doesn't stretch: keep the held point within its reach of the peg
        const reach = sim.grab >= sim.medal ? STRAND_L + RING_UP + 0.02 : (Math.floor((sim.grab % (ROWS * COLS)) / COLS) / (ROWS - 1)) * STRAND_L + 0.02;
        const dx = sim.grabTo.x;
        const dy = sim.grabTo.y - HOOK_Y;
        const dz = sim.grabTo.z;
        const d = Math.hypot(dx, dy, dz);
        if (d > reach) sim.grabTo.set((dx / d) * reach, HOOK_Y + (dy / d) * reach, (dz / d) * reach);
        moved.current = true;
      }
    };
    const up = () => {
      if (sim.grab < 0) return;
      sim.grab = -1;
      live.dragging = false;
      document.body.style.cursor = '';
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [sim, gl, camera, plane, ray, ndc, hit]);

  const grab = (e: ThreeEvent<PointerEvent>) => {
    if (!root.current) return;
    e.stopPropagation();
    const local = root.current.worldToLocal(e.point.clone());
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < sim.n; i++) {
      if (sim.w[i] === 0) continue;
      const d = (sim.p[i * 3] - local.x) ** 2 + (sim.p[i * 3 + 1] - local.y) ** 2 + (sim.p[i * 3 + 2] - local.z) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    // a hold on the medal's face takes it by the centre
    if (best >= sim.medal) best = sim.medal;
    sim.grab = best;
    sim.grabTo.set(sim.p[best * 3], sim.p[best * 3 + 1], sim.p[best * 3 + 2]);
    camera.getWorldDirection(vA);
    plane.setFromNormalAndCoplanarPoint(vA.negate(), e.point);
    moved.current = false;
    live.dragging = true;
    document.body.style.cursor = 'grabbing';
    playMetal(0.05, 1 + index * 0.03);
  };

  const acc = useRef(0);
  useFrame((state, dt) => {
    dt = Math.min(dt, 1 / 30);
    // only simulate when the hall is in view
    if (Math.abs(state.camera.position.z - (root.current?.getWorldPosition(vC).z ?? 0)) > 18) return;
    acc.current += dt;
    const h = 1 / 120;
    let steps = 0;
    while (acc.current >= h && steps < 6) {
      // a faint draft keeps things alive
      if (!reduced && sim.grab < 0) {
        const t = state.clock.elapsedTime;
        const m = sim.medal * 3;
        sim.p[m] += Math.sin(t * 0.7 + index) * 0.000012;
        sim.p[m + 2] += Math.cos(t * 0.5 + index * 2) * 0.00001;
      }
      step(sim, h, 8);
      const me = rack.find((r) => r.sim === sim);
      if (me) collide(me, performance.now());
      acc.current -= h;
      steps++;
    }
    if (acc.current > h) acc.current = 0;
    // write the cloth
    parts.strands.forEach((g, s) => {
      const arr = g.attributes.position.array as Float32Array;
      arr.set(sim.p.subarray(s * ROWS * COLS * 3, (s + 1) * ROWS * COLS * 3));
      g.attributes.position.needsUpdate = true;
      g.computeVertexNormals();
      g.computeBoundingSphere();
    });
    // pose the medal from its particles
    const m = sim.medal * 3;
    const P = sim.p;
    vA.set(P[m + 3] - P[m], P[m + 4] - P[m + 1], P[m + 5] - P[m + 2]).normalize(); // up
    vB.set(P[m + 9] - P[m + 6], P[m + 10] - P[m + 7], P[m + 11] - P[m + 8]); // right
    vB.addScaledVector(vA, -vB.dot(vA)).normalize();
    vC.crossVectors(vB, vA);
    // keep the face on the side of the front particle
    const fx = P[m + 12] - P[m];
    const fy = P[m + 13] - P[m + 1];
    const fz = P[m + 14] - P[m + 2];
    if (vC.x * fx + vC.y * fy + vC.z * fz < 0) {
      vB.negate();
      vC.negate();
    }
    basis.makeBasis(vB, vA, vC);
    if (medal.current) {
      medal.current.position.set(P[m], P[m + 1], P[m + 2]);
      medal.current.quaternion.setFromRotationMatrix(basis);
    }
  });

  return (
    <group ref={root} position={[x, 0, 0]}>
      {/* its own polished stand: foot on the plinth, a post, a swept elbow and the arm the ribbon hangs from */}
      <group position={[0, 0, -0.27]}>
        <mesh position={[0, baseY + 0.009, 0]} material={parts.chrome}>
          <cylinderGeometry args={[0.075, 0.09, 0.018, 32]} />
        </mesh>
        <mesh position={[0, baseY + 0.026, 0]} material={parts.chrome}>
          <cylinderGeometry args={[0.035, 0.05, 0.02, 24]} />
        </mesh>
        <mesh position={[0, (baseY + 0.03 + HOOK_Y + 0.02 - 0.07) / 2, 0]} material={parts.chrome}>
          <cylinderGeometry args={[0.024, 0.028, HOOK_Y + 0.02 - 0.07 - baseY - 0.03, 20]} />
        </mesh>
        <mesh position={[0, HOOK_Y + 0.02 - 0.07, 0.07]} rotation={[0, Math.PI / 2, 0]} material={parts.chrome}>
          <torusGeometry args={[0.07, 0.024, 14, 24, Math.PI / 2]} />
        </mesh>
        <mesh position={[0, HOOK_Y + 0.02, 0.07 + 0.13]} rotation={[Math.PI / 2, 0, 0]} material={parts.chrome}>
          <cylinderGeometry args={[0.024, 0.024, 0.26, 20]} />
        </mesh>
        <mesh position={[0, HOOK_Y + 0.02, 0.07 + 0.26]} material={parts.chrome}>
          <sphereGeometry args={[0.028, 20, 14]} />
        </mesh>
      </group>
      {parts.strands.map((g, i) => (
        <mesh key={'b' + i} geometry={g} material={parts.ribbonBack} />
      ))}
      {parts.strands.map((g, i) => (
        <mesh key={i} geometry={g} material={parts.ribbonMat} onPointerDown={grab} onPointerOver={() => (document.body.style.cursor = 'grab')} onPointerOut={() => sim.grab < 0 && (document.body.style.cursor = '')} />
      ))}
      <group
        ref={medal}
        onPointerDown={grab}
        onPointerOver={() => (document.body.style.cursor = 'grab')}
        onPointerOut={() => sim.grab < 0 && (document.body.style.cursor = '')}
      >
        {/* a dark outline just outside the disc, so its edge reads crisply against the room */}
        <mesh geometry={parts.body} material={outline()} scale={1.035} />
        <mesh geometry={parts.body} material={parts.metal} />
        <mesh geometry={parts.wreath} material={parts.relief} />
        <mesh geometry={parts.emblem} material={parts.relief} />
        {/* the ring the ribbon threads through */}
        <mesh position={[0, RING_UP - 0.02, 0]} rotation={[0, Math.PI / 2, 0]} material={parts.relief}>
          <torusGeometry args={[0.045, 0.012, 10, 28]} />
        </mesh>
        <mesh position={[0, 0.39, 0]} material={parts.relief}>
          <cylinderGeometry args={[0.03, 0.04, 0.04, 16]} />
        </mesh>
      </group>
    </group>
  );
}
