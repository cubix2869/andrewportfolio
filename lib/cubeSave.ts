import { createSolved, type Cubie, type Move } from './cubeLogic.ts';

/** Checks for the cube saved in sessionStorage: anything odd falls back to a solved cube. */
const unit = (n: unknown) => n === -1 || n === 0 || n === 1;
const COLORS = new Set(['U', 'D', 'R', 'L', 'F', 'B']);
const MAX_SAVED_MOVES = 4000;
const isVec = (v: unknown, len: number) => Array.isArray(v) && v.length === len && v.every(unit);
export function validMove(m: unknown): m is Move {
  if (!m || typeof m !== 'object') return false;
  const { axis, layer, dir } = m as Move;
  return (axis === 0 || axis === 1 || axis === 2) && unit(layer) && (dir === 1 || dir === -1);
}
export function validMoves(a: unknown): a is Move[] {
  return Array.isArray(a) && a.length <= MAX_SAVED_MOVES && a.every(validMove);
}
export function validCubies(a: unknown): a is Cubie[] {
  const solved = createSolved();
  if (!Array.isArray(a) || a.length !== solved.length) return false;
  const ids = new Set<number>();
  for (const c of a as Cubie[]) {
    if (!c || typeof c !== 'object' || !Number.isInteger(c.id) || ids.has(c.id)) return false;
    ids.add(c.id);
    if (!isVec(c.home, 3) || !isVec(c.pos, 3) || !isVec(c.rot, 9)) return false;
    if (!Array.isArray(c.stickers) || c.stickers.length > 3) return false;
    if (!c.stickers.every((st) => st && isVec(st.normal, 3) && COLORS.has(st.color))) return false;
  }
  return solved.every((c) => ids.has(c.id));
}
