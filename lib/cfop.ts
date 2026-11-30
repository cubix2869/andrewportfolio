/**
 * CFOP solver for the hero cube: cross, F2L pair by pair, OLL, PLL.
 *
 * - Cross and F2L are searched (iterative deepening with pruning tables), so each
 *   F2L pair is inserted in the fewest moves, the way an advanced solver plans.
 * - OLL and PLL use the full 57 + 21 algorithm sets with pre/post AUF.
 *
 * The solver works in its own frame: yellow on top, white cross on the bottom,
 * green in front. Results are translated back to physical layer moves.
 * Self-contained (type-only imports) so it runs in node tests too.
 */
import type { Cubie, Move } from './cubeLogic';

type V = [number, number, number];
const FACES = ['U', 'R', 'F', 'D', 'L', 'B'] as const;
const U = 0, R = 1, F = 2, D = 3, L = 4, B = 5;
const NORMAL: V[] = [
  [0, 1, 0],
  [1, 0, 0],
  [0, 0, 1],
  [0, -1, 0],
  [-1, 0, 0],
  [0, 0, -1],
];

/* ------------------------------ facelet model ------------------------------ */

interface Facelet {
  p: V;
  n: V;
}
const FL: Facelet[] = [];
const keyOf = (p: V, n: V) => `${p.join(',')}|${n.join(',')}`;
const INDEX = new Map<string, number>();
for (let x = -1; x <= 1; x++)
  for (let y = -1; y <= 1; y++)
    for (let z = -1; z <= 1; z++) {
      const p: V = [x, y, z];
      if (!x && !y && !z) continue;
      for (let a = 0; a < 3; a++) {
        if (!p[a]) continue;
        const n: V = [0, 0, 0];
        n[a] = p[a];
        INDEX.set(keyOf(p, n), FL.length);
        FL.push({ p, n });
      }
    }
const N = FL.length; // 54

const faceOfNormal = (n: V) => NORMAL.findIndex((m) => m[0] === n[0] && m[1] === n[1] && m[2] === n[2]);
const axisOf = (n: V) => (n[0] ? 0 : n[1] ? 1 : 2);
const signOf = (n: V) => n[0] + n[1] + n[2];

/** Same convention as cubeLogic.quarterTurn: rotation by dir·90° about +axis. */
function turn(axis: number, dir: number, v: V): V {
  const s = dir;
  if (axis === 0) return [v[0], -s * v[2], s * v[1]];
  if (axis === 1) return [s * v[2], v[1], -s * v[0]];
  return [-s * v[1], s * v[0], v[2]];
}

/** PERM[m][i] = where facelet i goes. m = face*3 + k, k: 0 = clockwise, 1 = half, 2 = anticlockwise. */
const PERM: Int16Array[] = [];
for (let f = 0; f < 6; f++) {
  const n = NORMAL[f];
  const a = axisOf(n);
  const s = signOf(n);
  const q = new Int16Array(N);
  for (let i = 0; i < N; i++) {
    const { p, n: fn } = FL[i];
    q[i] = p[a] === s ? INDEX.get(keyOf(turn(a, -s, p), turn(a, -s, fn)))! : i;
  }
  const q2 = new Int16Array(N);
  const q3 = new Int16Array(N);
  for (let i = 0; i < N; i++) q2[i] = q[q[i]];
  for (let i = 0; i < N; i++) q3[i] = q[q2[i]];
  PERM.push(q, q2, q3);
}

type Colors = Uint8Array;
function apply(c: Colors, m: number): Colors {
  const out = new Uint8Array(N);
  const p = PERM[m];
  for (let i = 0; i < N; i++) out[p[i]] = c[i];
  return out;
}
const applyAll = (c: Colors, ms: number[]) => ms.reduce(apply, c);

function solvedColors(): Colors {
  const c = new Uint8Array(N);
  for (let i = 0; i < N; i++) c[i] = faceOfNormal(FL[i].n);
  return c;
}
const isSolvedColors = (c: Colors) => c.every((v, i) => v === faceOfNormal(FL[i].n));

/* ------------------------------ notation ------------------------------ */

const LETTER: Record<string, number> = { U, R, F, D, L, B };
const SUFFIX = ['', '2', "'"];
export const moveName = (m: number) => FACES[Math.floor(m / 3)] + SUFFIX[m % 3];

/**
 * Parses an algorithm (with wide moves, slices and rotations) into outer-face moves
 * of the solver frame. Rotations are absorbed by relabelling later moves, and wide
 * and slice moves are rewritten as outer turns plus a rotation, so centres never move.
 */
export function parseCfopAlg(alg: string): number[] {
  // map[letter] = actual face index currently named by that letter
  let map = [U, R, F, D, L, B];
  const out: number[] = [];
  const rotate = (axis: 'x' | 'y' | 'z', times: number) => {
    for (let t = 0; t < ((times % 4) + 4) % 4; t++) {
      const m = [...map];
      if (axis === 'y') {
        m[F] = map[R]; m[L] = map[F]; m[B] = map[L]; m[R] = map[B];
      } else if (axis === 'x') {
        m[U] = map[F]; m[B] = map[U]; m[D] = map[B]; m[F] = map[D];
      } else {
        m[R] = map[U]; m[D] = map[R]; m[L] = map[D]; m[U] = map[L];
      }
      map = m;
    }
  };
  const face = (letter: number, q: number) => out.push(map[letter] * 3 + (((q % 4) + 4) % 4) - 1);
  for (const tok of alg.trim().split(/\s+/).filter(Boolean)) {
    const base = tok[0];
    const suf = tok.slice(1);
    const q = suf === "'" ? 3 : suf === '2' || suf === "2'" ? 2 : 1;
    const inv = 4 - q; // the opposite quarter-turn count
    switch (base) {
      case 'x': case 'y': case 'z': rotate(base, q); break;
      case 'r': face(L, q); rotate('x', q); break;
      case 'l': face(R, q); rotate('x', inv); break;
      case 'u': face(D, q); rotate('y', q); break;
      case 'd': face(U, q); rotate('y', inv); break;
      case 'f': face(B, q); rotate('z', q); break;
      case 'b': face(F, q); rotate('z', inv); break;
      case 'M': face(R, q); face(L, inv); rotate('x', inv); break;
      case 'E': face(U, q); face(D, inv); rotate('y', inv); break;
      case 'S': face(F, inv); face(B, q); rotate('z', q); break;
      default: face(LETTER[base], q);
    }
  }
  return simplify(out);
}

/** Merges consecutive turns of the same face (R R → R2, R R' → nothing). */
export function simplify(ms: number[]): number[] {
  const out: number[] = [];
  for (const m of ms) {
    const last = out[out.length - 1];
    if (last !== undefined && Math.floor(last / 3) === Math.floor(m / 3)) {
      out.pop();
      const q = ((last % 3) + 1 + (m % 3) + 1) % 4;
      if (q) out.push(Math.floor(m / 3) * 3 + q - 1);
    } else out.push(m);
  }
  return out;
}

/* ------------------------------ algorithm sets ------------------------------ */

export const OLL = [
  "R U2 R2 F R F' U2 R' F R F'",
  "F R U R' U' F' f R U R' U' f'",
  "f R U R' U' f' U' F R U R' U' F'",
  "f R U R' U' f' U F R U R' U' F'",
  "l' U2 L U L' U l",
  "r U2 R' U' R U' r'",
  "r U R' U R U2 r'",
  "l' U' L U' L' U2 l",
  "R U R' U' R' F R2 U R' U' F'",
  "R U R' U R' F R F' R U2 R'",
  "r U R' U R' F R F' R U2 r'",
  "M' R' U' R U' R' U2 R U' R r'",
  "F U R U' R2 F' R U R U' R'",
  "R' F R U R' F' R F U' F'",
  "l' U' l L' U' L U l' U l",
  "r U r' R U R' U' r U' r'",
  "F R' F' R2 r' U R U' R' U' M'",
  "r U R' U R U2 r2 U' R U' R' U2 r",
  "r' R U R U R' U' M' R' F R F'",
  "r U R' U' M2 U R U' R' U' M'",
  "R U2 R' U' R U R' U' R U' R'",
  "R U2 R2 U' R2 U' R2 U2 R",
  "R2 D' R U2 R' D R U2 R",
  "r U R' U' r' F R F'",
  "F' r U R' U' r' F R",
  "R U2 R' U' R U' R'",
  "R U R' U R U2 R'",
  "r U R' U' r' R U R U' R'",
  "R U R' U' R U' R' F' U' F R U R'",
  "F R' F R2 U' R' U' R U R' F2",
  "R' U' F U R U' R' F' R",
  "L U F' U' L' U L F L'",
  "R U R' U' R' F R F'",
  "R U R2 U' R' F R U R U' F'",
  "R U2 R2 F R F' R U2 R'",
  "L' U' L U' L' U L U L F' L' F",
  "F R' F' R U R U' R'",
  "R U R' U R U' R' U' R' F R F'",
  "L F' L' U' L U F U' L'",
  "R' F R U R' U' F' U R",
  "R U R' U R U2 R' F R U R' U' F'",
  "R' U' R U' R' U2 R F R U R' U' F'",
  "F' U' L' U L F",
  "F U R U' R' F'",
  "F R U R' U' F'",
  "R' U' R' F R F' U R",
  "R' U' R' F R F' R' F R F' U R",
  "F R U R' U' R U R' U' F'",
  "r U' r2 U r2 U r2 U' r",
  "r' U r2 U' r2 U' r2 U r'",
  "F U R U' R' U R U' R' F'",
  "R U R' U R U' B U' B' R'",
  "l' U2 L U L' U' L U L' U l",
  "r U2 R' U' R U R' U' R U' r'",
  "R' F R U R U' R2 F' R2 U' R' U R U R'",
  "r' U' r U' R' U R U' R' U R r' U r",
  "R U R' U' M' U R U' r'",
].map(parseCfopAlg);

export const PLL = [
  "x R' U R' D2 R U' R' D2 R2 x'",
  "x R2 D2 R U R' D2 R U' R x'",
  "x' R U' R' D R U R' D' R U R' D R U' R' D' x",
  "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R",
  "R2 U R' U R' U' R U' R2 U' D R' U R D'",
  "R' U' R U D' R2 U R' U R U' R U' R2 D",
  "R2 U' R U' R U R' U R2 U D' R U' R' D",
  "R U R' U' D R2 U' R U' R' U R' U R2 D'",
  "M2 U M2 U2 M2 U M2",
  "x R2 F R F' R U2 r' U r U2 x'",
  "R U R' F' R U R' U' R' F R2 U' R'",
  "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'",
  "R' U R U' R' F' U' F R U R' F R' F' R U' R",
  "R U' R' U' R U R D R' U' R D' R' U2 R'",
  "R2 F R U R U' R' F' R U2 R' U2 R",
  "R U R' U' R' F R2 U' R' U' R U R' F'",
  "M2 U M U2 M' U M2",
  "M2 U' M U2 M' U' M2",
  "R' U R' U' y R' F' R2 U' R' U R' F R F",
  "F R U' R' U' R U R' F' R U R' U' R' F R F'",
  "M' U M2 U M2 U M' U2 M2",
].map(parseCfopAlg);

/* ------------------------------ pieces ------------------------------ */

const isEdge = (i: number) => FL[i].p.filter((v) => v !== 0).length === 2;
const isCorner = (i: number) => FL[i].p.filter((v) => v !== 0).length === 3;
const EDGE_F: number[] = [];
const CORNER_F: number[] = [];
for (let i = 0; i < N; i++) {
  if (isEdge(i)) EDGE_F.push(i);
  else if (isCorner(i)) CORNER_F.push(i);
}
const EDGE_POS = new Int16Array(N).fill(-1);
EDGE_F.forEach((f, k) => (EDGE_POS[f] = k));
const CORNER_POS = new Int16Array(N).fill(-1);
CORNER_F.forEach((f, k) => (CORNER_POS[f] = k));

const add = (...vs: V[]) => vs.reduce((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]] as V, [0, 0, 0] as V);
const home = (p: V, n: V) => INDEX.get(keyOf(p, n))!;

/** Where the sticker of colour `ref` on the piece with colour set `set` currently is. */
function locate(c: Colors, set: number[], ref: number): number {
  for (let i = 0; i < N; i++) {
    if (c[i] !== ref) continue;
    const size = FL[i].p.filter((v) => v !== 0).length;
    if (size !== set.length) continue;
    const mates: number[] = [];
    for (let j = 0; j < N; j++) if (j !== i && FL[j].p.every((v, k) => v === FL[i].p[k])) mates.push(c[j]);
    if (set.every((s) => s === ref || mates.includes(s))) return i;
  }
  throw new Error('piece not found');
}

const CROSS = [F, R, B, L].map((x) => ({ set: [D, x], ref: D, goal: home(add(NORMAL[D], NORMAL[x]), NORMAL[D]) }));
const SLOTS = [
  [F, R],
  [F, L],
  [B, L],
  [B, R],
].map(([a, b]) => ({
  corner: { set: [D, a, b], ref: D, goal: home(add(NORMAL[D], NORMAL[a], NORMAL[b]), NORMAL[D]) },
  edge: { set: [a, b], ref: a, goal: home(add(NORMAL[a], NORMAL[b]), NORMAL[a]) },
}));

/* ------------------------------ pruning tables ------------------------------ */

const ALL_MOVES = Array.from({ length: 18 }, (_, i) => i);
const F2L_MOVES = ALL_MOVES.filter((m) => Math.floor(m / 3) !== D);

let crossTable: Uint8Array | null = null;
function getCrossTable() {
  if (crossTable) return crossTable;
  const size = 24 ** 4;
  const t = new Uint8Array(size).fill(255);
  const enc = (a: number, b: number, c: number, d: number) => ((a * 24 + b) * 24 + c) * 24 + d;
  const start = CROSS.map((x) => EDGE_POS[x.goal]);
  let frontier = [enc(start[0], start[1], start[2], start[3])];
  t[frontier[0]] = 0;
  for (let depth = 0; frontier.length; depth++) {
    const next: number[] = [];
    for (const code of frontier) {
      const e = [Math.floor(code / 13824), Math.floor(code / 576) % 24, Math.floor(code / 24) % 24, code % 24];
      for (const m of ALL_MOVES) {
        const p = PERM[m];
        const n = enc(EDGE_POS[p[EDGE_F[e[0]]]], EDGE_POS[p[EDGE_F[e[1]]]], EDGE_POS[p[EDGE_F[e[2]]]], EDGE_POS[p[EDGE_F[e[3]]]]);
        if (t[n] === 255) {
          t[n] = depth + 1;
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  crossTable = t;
  return t;
}

const pairTables: Uint8Array[] = [];
function getPairTable(slot: number) {
  if (pairTables[slot]) return pairTables[slot];
  const t = new Uint8Array(576).fill(255);
  const s = SLOTS[slot];
  const start = CORNER_POS[s.corner.goal] * 24 + EDGE_POS[s.edge.goal];
  let frontier = [start];
  t[start] = 0;
  for (let depth = 0; frontier.length; depth++) {
    const next: number[] = [];
    for (const code of frontier) {
      const cf = CORNER_F[Math.floor(code / 24)];
      const ef = EDGE_F[code % 24];
      for (const m of F2L_MOVES) {
        const n = CORNER_POS[PERM[m][cf]] * 24 + EDGE_POS[PERM[m][ef]];
        if (t[n] === 255) {
          t[n] = depth + 1;
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  pairTables[slot] = t;
  return t;
}

/* ------------------------------ search ------------------------------ */

const sameAxisOrder = (prev: number, m: number) => {
  const a = Math.floor(prev / 3);
  const b = Math.floor(m / 3);
  if (a === b) return false;
  // opposite faces commute: only allow one order (U before D, R before L, F before B)
  if ((a + 3) % 6 === b && a > b) return false;
  return true;
};

function solveCross(c: Colors): number[] {
  const t = getCrossTable();
  const pos = CROSS.map((x) => locate(c, x.set, x.ref));
  const h = (p: number[]) => t[((EDGE_POS[p[0]] * 24 + EDGE_POS[p[1]]) * 24 + EDGE_POS[p[2]]) * 24 + EDGE_POS[p[3]]];
  const path: number[] = [];
  const dfs = (p: number[], depth: number, prev: number): boolean => {
    const d = h(p);
    if (d === 0) return true;
    if (d > depth) return false;
    for (const m of ALL_MOVES) {
      if (prev >= 0 && !sameAxisOrder(prev, m)) continue;
      path.push(m);
      if (dfs(p.map((f) => PERM[m][f]), depth - 1, m)) return true;
      path.pop();
    }
    return false;
  };
  for (let depth = 0; depth <= 10; depth++) if (dfs(pos, depth, -1)) return path;
  throw new Error('cross not found');
}

/** Finds the F2L pair that can be inserted in the fewest moves, keeping the cross and finished pairs. */
function solveNextPair(c: Colors, done: number[]): { slot: number; moves: number[] } {
  const ct = getCrossTable();
  const crossPos = CROSS.map((x) => locate(c, x.set, x.ref));
  const todo = [0, 1, 2, 3].filter((s) => !done.includes(s));
  const slotPos = (s: number) => [locate(c, SLOTS[s].corner.set, SLOTS[s].corner.ref), locate(c, SLOTS[s].edge.set, SLOTS[s].edge.ref)];
  const keep = done.map((s) => ({ t: getPairTable(s), p: slotPos(s) }));

  for (let depth = 0; depth <= 14; depth++) {
    for (const target of todo) {
      const tt = getPairTable(target);
      const path: number[] = [];
      const dfs = (cp: number[], kp: number[][], tp: number[], left: number, prev: number): boolean => {
        const hc = ct[((EDGE_POS[cp[0]] * 24 + EDGE_POS[cp[1]]) * 24 + EDGE_POS[cp[2]]) * 24 + EDGE_POS[cp[3]]];
        const ht = tt[CORNER_POS[tp[0]] * 24 + EDGE_POS[tp[1]]];
        let hk = 0;
        for (let i = 0; i < kp.length; i++) hk = Math.max(hk, keep[i].t[CORNER_POS[kp[i][0]] * 24 + EDGE_POS[kp[i][1]]]);
        const hmax = Math.max(hc, ht, hk);
        if (hmax === 0) return true;
        if (hmax > left) return false;
        for (const m of F2L_MOVES) {
          if (prev >= 0 && !sameAxisOrder(prev, m)) continue;
          const P = PERM[m];
          path.push(m);
          if (
            dfs(
              cp.map((f) => P[f]),
              kp.map((k) => [P[k[0]], P[k[1]]]),
              [P[tp[0]], P[tp[1]]],
              left - 1,
              m,
            )
          )
            return true;
          path.pop();
        }
        return false;
      };
      if (dfs(crossPos, keep.map((k) => k.p), slotPos(target), depth, -1)) return { slot: target, moves: path };
    }
  }
  throw new Error('F2L pair not found');
}

const AUF = [[], [0], [1], [2]];
const ollDone = (c: Colors) => {
  for (let i = 0; i < N; i++) if (FL[i].p[1] === 1 && FL[i].n[1] === 1 && c[i] !== U) return false;
  return true;
};

function solveOLL(c: Colors): number[] {
  if (ollDone(c)) return [];
  let best: number[] | null = null;
  for (const a of AUF)
    for (const alg of OLL) {
      const seq = simplify([...a, ...alg]);
      if ((!best || seq.length < best.length) && ollDone(applyAll(c, seq))) best = seq;
    }
  if (best) return best;
  // two-look fallback (only if an algorithm above were mistyped)
  for (const a of AUF)
    for (const alg of OLL) {
      const mid = applyAll(c, [...a, ...alg]);
      for (const a2 of AUF)
        for (const alg2 of OLL) {
          const seq = simplify([...a, ...alg, ...a2, ...alg2]);
          if ((!best || seq.length < best.length) && ollDone(applyAll(mid, [...a2, ...alg2]))) best = seq;
        }
    }
  if (!best) throw new Error('OLL not found');
  return best;
}

function solvePLL(c: Colors): number[] {
  for (const a of AUF) if (isSolvedColors(applyAll(c, a))) return a;
  let best: number[] | null = null;
  for (const a of AUF)
    for (const alg of PLL)
      for (const a2 of AUF) {
        const seq = simplify([...a, ...alg, ...a2]);
        if ((!best || seq.length < best.length) && isSolvedColors(applyAll(c, seq))) best = seq;
      }
  if (best) return best;
  for (const a of AUF)
    for (const alg of PLL) {
      const mid = applyAll(c, [...a, ...alg]);
      for (const a2 of AUF)
        for (const alg2 of PLL)
          for (const a3 of AUF) {
            const tail = [...a2, ...alg2, ...a3];
            if (isSolvedColors(applyAll(mid, tail))) {
              const seq = simplify([...a, ...alg, ...tail]);
              if (!best || seq.length < best.length) best = seq;
            }
          }
    }
  if (!best) throw new Error('PLL not found');
  return best;
}

export interface Stage {
  name: string;
  moves: number[];
}

/** Full CFOP solve of a solver-frame colour state. */
export function solveColors(start: Colors): Stage[] {
  const stages: Stage[] = [];
  let c = start;
  const push = (name: string, moves: number[]) => {
    stages.push({ name, moves });
    c = applyAll(c, moves);
  };
  push('Cross', solveCross(c));
  const done: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { slot, moves } = solveNextPair(c, done);
    done.push(slot);
    push(`F2L ${i + 1}`, moves);
  }
  push('OLL', solveOLL(c));
  push('PLL', solvePLL(c));
  if (!isSolvedColors(c)) throw new Error('CFOP failed');
  return stages;
}

/* ------------------------------ physical cube bridge ------------------------------ */

const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mulVec = (m: number[], v: V): V => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const cross3 = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Sticker colour letters on the physical cube (U = white, D = yellow, F = green). */
export interface PhysicalStage {
  name: string;
  moves: Move[];
  /** timing weight per entry in `moves`: each quarter of a half turn is quicker than a single turn */
  weights: number[];
  notation: string;
}

export function solveCubies(cubies: Cubie[], opts: { shortest?: number } = {}): PhysicalStage[] {
  // centre directions by colour
  const centre: Record<string, V> = {};
  for (const c of cubies) if (c.stickers.length === 1) centre[c.stickers[0].color] = mulVec(c.rot, c.stickers[0].normal);
  // solver frame: yellow (D colour) on top, white cross on the bottom, green in front
  const Uv = centre['D'];
  const Fv = centre['F'];
  const Rv = cross3(Uv, Fv);
  const toSolver = (v: V): V => [dot(v, Rv), dot(v, Uv), dot(v, Fv)];
  const colourFace: Record<string, number> = {};
  for (const k of Object.keys(centre)) colourFace[k] = faceOfNormal(toSolver(centre[k]));

  const colors = new Uint8Array(N);
  for (let i = 0; i < N; i++) colors[i] = faceOfNormal(FL[i].n); // centres
  for (const c of cubies) {
    if (c.stickers.length === 1) continue;
    for (const s of c.stickers) {
      const idx = INDEX.get(keyOf(toSolver(c.pos), toSolver(mulVec(c.rot, s.normal))));
      if (idx === undefined) throw new Error('bad cube state');
      colors[idx] = colourFace[s.color];
    }
  }

  const physical = (m: number): Move[] => {
    const n = NORMAL[Math.floor(m / 3)];
    const v: V = [n[0] * Rv[0] + n[1] * Uv[0] + n[2] * Fv[0], n[0] * Rv[1] + n[1] * Uv[1] + n[2] * Fv[1], n[0] * Rv[2] + n[1] * Uv[2] + n[2] * Fv[2]];
    const axis = axisOf(v) as 0 | 1 | 2;
    const layer = signOf(v) as 1 | -1;
    const cw: Move = { axis, layer, dir: (-layer) as 1 | -1 };
    const k = m % 3;
    if (k === 0) return [cw];
    if (k === 1) return [cw, cw];
    return [{ ...cw, dir: layer as 1 | -1 }];
  };

  let stages: Stage[] | null = null;
  if (opts.shortest) {
    const best = solveOptimalColors(colors, opts.shortest);
    if (best) stages = [{ name: 'Shortest', moves: best }];
  }
  return (stages ?? solveColors(colors)).map((s) => ({
    name: s.name,
    moves: s.moves.flatMap(physical),
    weights: s.moves.flatMap((m) => (m % 3 === 1 ? [0.6, 0.6] : [1])),
    notation: s.moves.map(moveName).join(' '),
  }));
}

/* exported for tests */
export const _internal = { solvedColors, apply, applyAll, isSolvedColors, ollDone, N };

/* ------------------------------ shortest solutions ------------------------------ */

/**
 * Optimal search for cubes close to solved (IDA* with five 4-piece pruning tables).
 * Returns null if nothing within maxDepth is found inside the node budget.
 */
interface Group {
  goals: number[];
  posMap: Int16Array;
  facelets: number[];
  table: Uint8Array;
}
let groups: Group[] | null = null;

function buildGroup(goals: number[], posMap: Int16Array, facelets: number[]): Group {
  const t = new Uint8Array(24 ** 4).fill(255);
  const enc = (p: number[]) => ((posMap[p[0]] * 24 + posMap[p[1]]) * 24 + posMap[p[2]]) * 24 + posMap[p[3]];
  t[enc(goals)] = 0;
  let frontier: number[][] = [goals];
  for (let depth = 0; frontier.length; depth++) {
    const next: number[][] = [];
    for (const p of frontier)
      for (let m = 0; m < 18; m++) {
        const P = PERM[m];
        const q = [P[p[0]], P[p[1]], P[p[2]], P[p[3]]];
        const code = enc(q);
        if (t[code] === 255) {
          t[code] = depth + 1;
          next.push(q);
        }
      }
    frontier = next;
  }
  return { goals, posMap, facelets, table: t };
}

const PIECES = (() => {
  const edge = (a: number, b: number, ref: number) => ({ set: [a, b], ref, goal: home(add(NORMAL[a], NORMAL[b]), NORMAL[ref]) });
  const corner = (a: number, b: number, c: number, ref: number) => ({ set: [a, b, c], ref, goal: home(add(NORMAL[a], NORMAL[b], NORMAL[c]), NORMAL[ref]) });
  return {
    uEdges: [edge(U, F, U), edge(U, R, U), edge(U, B, U), edge(U, L, U)],
    dEdges: [edge(D, F, D), edge(D, R, D), edge(D, B, D), edge(D, L, D)],
    eEdges: [edge(F, R, F), edge(F, L, F), edge(B, L, B), edge(B, R, B)],
    uCorners: [corner(U, F, R, U), corner(U, F, L, U), corner(U, B, L, U), corner(U, B, R, U)],
    dCorners: [corner(D, F, R, D), corner(D, F, L, D), corner(D, B, L, D), corner(D, B, R, D)],
  };
})();

function getGroups() {
  if (groups) return groups;
  const g = (ps: { goal: number }[], map: Int16Array) => buildGroup(ps.map((p) => p.goal), map, []);
  groups = [g(PIECES.uEdges, EDGE_POS), g(PIECES.dEdges, EDGE_POS), g(PIECES.eEdges, EDGE_POS), g(PIECES.uCorners, CORNER_POS), g(PIECES.dCorners, CORNER_POS)];
  return groups;
}

export function solveOptimalColors(c: Colors, maxDepth = 10, budget = 3_000_000): number[] | null {
  if (isSolvedColors(c)) return [];
  const gs = getGroups();
  const all = [PIECES.uEdges, PIECES.dEdges, PIECES.eEdges, PIECES.uCorners, PIECES.dCorners];
  // 20 tracked stickers, 4 per group
  const pos = new Int16Array(20);
  all.forEach((grp, gi) => grp.forEach((p, k) => (pos[gi * 4 + k] = locate(c, p.set, p.ref))));
  const h = (p: Int16Array) => {
    let best = 0;
    for (let gi = 0; gi < 5; gi++) {
      const G = gs[gi];
      const o = gi * 4;
      const v = G.table[((G.posMap[p[o]] * 24 + G.posMap[p[o + 1]]) * 24 + G.posMap[p[o + 2]]) * 24 + G.posMap[p[o + 3]]];
      if (v > best) best = v;
    }
    return best;
  };
  const stack = Array.from({ length: maxDepth + 1 }, () => new Int16Array(20));
  const path: number[] = [];
  let nodes = 0;
  const dfs = (d: number, left: number, prev: number): boolean => {
    const p = stack[d];
    const hv = h(p);
    if (hv === 0) return true;
    if (hv > left || ++nodes > budget) return false;
    const q = stack[d + 1];
    for (let m = 0; m < 18; m++) {
      if (prev >= 0 && !sameAxisOrder(prev, m)) continue;
      const P = PERM[m];
      for (let i = 0; i < 20; i++) q[i] = P[p[i]];
      path.push(m);
      if (dfs(d + 1, left - 1, m)) return true;
      path.pop();
    }
    return false;
  };
  stack[0].set(pos);
  for (let depth = 1; depth <= maxDepth; depth++) {
    if (dfs(0, depth, -1)) return path;
    if (nodes > budget) return null;
  }
  return null;
}
