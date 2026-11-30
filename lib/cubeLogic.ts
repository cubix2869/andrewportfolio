/**
 * 3×3 Rubik's cube model.
 *
 * Each of the 26 visible cubies stores an integer position (x, y, z ∈ {-1,0,1})
 * and an integer 3×3 rotation matrix. Stickers are attached to the cubie's
 * original outward faces, so the colour of any face can always be derived:
 * current sticker normal = R · original normal.
 *
 * A move is a quarter turn of one layer about a principal axis:
 *   axis  0 = x, 1 = y, 2 = z
 *   layer -1, 0 or 1 (the coordinate along that axis)
 *   dir   +1 = counter-clockwise looking from +axis toward the origin (right-hand rule), -1 = clockwise
 */

export type Vec3 = [number, number, number];
export type Mat3 = [number, number, number, number, number, number, number, number, number];
export type Axis = 0 | 1 | 2;

export interface Move {
  axis: Axis;
  layer: -1 | 0 | 1;
  dir: 1 | -1;
}

export interface Sticker {
  /** Original outward normal, which also identifies the colour. */
  normal: Vec3;
  color: FaceColor;
}

export interface Cubie {
  id: number;
  home: Vec3;
  pos: Vec3;
  rot: Mat3;
  stickers: Sticker[];
}

export type FaceColor = 'U' | 'D' | 'R' | 'L' | 'F' | 'B';

export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function faceForNormal(n: Vec3): FaceColor {
  if (n[0] === 1) return 'R';
  if (n[0] === -1) return 'L';
  if (n[1] === 1) return 'U';
  if (n[1] === -1) return 'D';
  if (n[2] === 1) return 'F';
  return 'B';
}

export function createSolved(): Cubie[] {
  const cubies: Cubie[] = [];
  let id = 0;
  for (let x = -1; x <= 1; x++)
    for (let y = -1; y <= 1; y++)
      for (let z = -1; z <= 1; z++) {
        if (x === 0 && y === 0 && z === 0) continue;
        const stickers: Sticker[] = [];
        const home: Vec3 = [x, y, z];
        for (let a = 0; a < 3; a++) {
          if (home[a] !== 0) {
            const n: Vec3 = [0, 0, 0];
            n[a] = home[a];
            stickers.push({ normal: n, color: faceForNormal(n) });
          }
        }
        cubies.push({ id: id++, home, pos: [x, y, z], rot: [...IDENTITY] as Mat3, stickers });
      }
  return cubies;
}

/** Integer rotation matrix for a quarter turn about `axis` in direction `dir`. */
export function quarterTurn(axis: Axis, dir: 1 | -1): Mat3 {
  const s = dir; // sin(±90°)
  if (axis === 0) return [1, 0, 0, 0, 0, -s, 0, s, 0];
  if (axis === 1) return [0, 0, s, 0, 1, 0, -s, 0, 0];
  return [0, -s, 0, s, 0, 0, 0, 0, 1];
}

export function mulMat(a: Mat3, b: Mat3): Mat3 {
  const r = new Array(9).fill(0) as Mat3;
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      let v = 0;
      for (let k = 0; k < 3; k++) v += a[i * 3 + k] * b[k * 3 + j];
      r[i * 3 + j] = v;
    }
  return r;
}

export function mulVec(m: Mat3, v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

/** Returns a new cube state with the move applied. Pure. */
export function applyMove(cubies: Cubie[], move: Move): Cubie[] {
  const q = quarterTurn(move.axis, move.dir);
  return cubies.map((c) => {
    if (c.pos[move.axis] !== move.layer) return c;
    return { ...c, pos: mulVec(q, c.pos), rot: mulMat(q, c.rot) };
  });
}

export function applyMoves(cubies: Cubie[], moves: Move[]): Cubie[] {
  return moves.reduce(applyMove, cubies);
}

export function invert(move: Move): Move {
  return { ...move, dir: (move.dir === 1 ? -1 : 1) as 1 | -1 };
}

/** Solved when every sticker that faces a given direction has the same colour. */
export function isSolved(cubies: Cubie[]): boolean {
  const seen = new Map<string, FaceColor>();
  for (const c of cubies) {
    for (const s of c.stickers) {
      const n = mulVec(c.rot, s.normal).join(',');
      const prev = seen.get(n);
      if (prev && prev !== s.color) return false;
      seen.set(n, s.color);
    }
  }
  return true;
}

/** Standard notation ↔ move. Outer faces are clockwise when viewed from that face. */
const NOTATION: Record<string, Move> = {
  R: { axis: 0, layer: 1, dir: -1 },
  L: { axis: 0, layer: -1, dir: 1 },
  U: { axis: 1, layer: 1, dir: -1 },
  D: { axis: 1, layer: -1, dir: 1 },
  F: { axis: 2, layer: 1, dir: -1 },
  B: { axis: 2, layer: -1, dir: 1 },
  M: { axis: 0, layer: 0, dir: 1 },
  E: { axis: 1, layer: 0, dir: 1 },
  S: { axis: 2, layer: 0, dir: -1 },
};

export function parseMove(token: string): Move[] {
  const face = token[0];
  const base = NOTATION[face];
  if (!base) throw new Error(`Unknown move ${token}`);
  const suffix = token.slice(1);
  if (suffix === "'") return [invert(base)];
  if (suffix === '2') return [base, base];
  return [base];
}

export function parseAlg(alg: string): Move[] {
  return alg
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .flatMap(parseMove);
}

export function moveToNotation(m: Move): string {
  for (const [k, v] of Object.entries(NOTATION)) {
    if (v.axis === m.axis && v.layer === m.layer) return v.dir === m.dir ? k : `${k}'`;
  }
  return '?';
}

const FACES = ['U', 'D', 'R', 'L', 'F', 'B'] as const;
const FACE_AXIS: Record<string, number> = { U: 1, D: 1, R: 0, L: 0, F: 2, B: 2 };

/**
 * WCA-style random-move scramble: no face turned twice in a row, and no
 * redundant sequences like R L R on the same axis.
 */
export function generateScramble(length = 20, rand: () => number = Math.random): string {
  const out: string[] = [];
  let last = '';
  let secondLast = '';
  while (out.length < length) {
    const f = FACES[Math.floor(rand() * 6)];
    if (f === last) continue;
    if (FACE_AXIS[f] === FACE_AXIS[last] && f === secondLast) continue;
    const suffix = ['', "'", '2'][Math.floor(rand() * 3)];
    out.push(f + suffix);
    secondLast = last;
    last = f;
  }
  return out.join(' ');
}

/** Find the move that a drag on a sticker should produce. */
export function moveFromDrag(cubiePos: Vec3, faceNormal: Vec3, dragDir: Vec3): Move | null {
  // rotation axis ⟂ to both the face normal and the drag direction
  const ax: Vec3 = [
    faceNormal[1] * dragDir[2] - faceNormal[2] * dragDir[1],
    faceNormal[2] * dragDir[0] - faceNormal[0] * dragDir[2],
    faceNormal[0] * dragDir[1] - faceNormal[1] * dragDir[0],
  ];
  let best = 0;
  for (let i = 1; i < 3; i++) if (Math.abs(ax[i]) > Math.abs(ax[best])) best = i;
  if (Math.abs(ax[best]) < 1e-6) return null;
  const axis = best as Axis;
  return { axis, layer: cubiePos[axis] as -1 | 0 | 1, dir: (ax[best] > 0 ? 1 : -1) as 1 | -1 };
}
