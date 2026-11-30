import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSolved, applyMoves, parseAlg, isSolved, invert, generateScramble, moveFromDrag, moveToNotation,
} from '../lib/cubeLogic.ts';

const solved = createSolved();

test('solved cube has 26 cubies and 54 stickers', () => {
  assert.equal(solved.length, 26);
  assert.equal(solved.reduce((n, c) => n + c.stickers.length, 0), 54);
  assert.ok(isSolved(solved));
});

test('every face turned four times returns to solved', () => {
  for (const f of ['R', 'L', 'U', 'D', 'F', 'B', 'M', 'E', 'S']) {
    const s = applyMoves(solved, parseAlg(`${f} ${f} ${f} ${f}`));
    assert.ok(isSolved(s), f);
    assert.ok(!isSolved(applyMoves(solved, parseAlg(f))), `${f} once should not be solved`);
  }
});

test("sexy move (R U R' U') has order 6", () => {
  const alg = parseAlg("R U R' U'");
  let s = solved;
  for (let i = 1; i <= 6; i++) {
    s = applyMoves(s, alg);
    assert.equal(isSolved(s), i === 6, `after ${i}`);
  }
});

test('scramble followed by its inverse is solved', () => {
  for (let i = 0; i < 50; i++) {
    const moves = parseAlg(generateScramble(25));
    const scrambled = applyMoves(solved, moves);
    const undone = applyMoves(scrambled, [...moves].reverse().map(invert));
    assert.ok(isSolved(undone));
  }
});

test('scramble never repeats a face consecutively', () => {
  for (let i = 0; i < 100; i++) {
    const t = generateScramble(20).split(' ');
    assert.equal(t.length, 20);
    for (let j = 1; j < t.length; j++) assert.notEqual(t[j][0], t[j - 1][0]);
  }
});

test('superflip is not solved, and preserves corner positions', () => {
  const s = applyMoves(solved, parseAlg("U R2 F B R B2 R U2 L B2 R U' D' R2 F R' L B2 U2 F2"));
  assert.ok(!isSolved(s));
  for (const c of s) if (c.home.every((v) => v !== 0)) assert.deepEqual(c.pos, c.home);
});

test('cubie positions stay on the grid', () => {
  const s = applyMoves(solved, parseAlg(generateScramble(40)));
  const keys = new Set(s.map((c) => c.pos.join(',')));
  assert.equal(keys.size, 26);
});

test('drag on the front face of the top-right cubie toward +x maps to the expected layer turn', () => {
  // Dragging right on the front face of a top-layer cubie rotates the top layer about +y (positive).
  const m = moveFromDrag([1, 1, 1], [0, 0, 1], [1, 0, 0]);
  assert.deepEqual(m, { axis: 1, layer: 1, dir: 1 });
  assert.equal(moveToNotation(m!), "U'");
  // Dragging up on the front face of a right-column cubie is an R move.
  const r = moveFromDrag([1, 0, 1], [0, 0, 1], [0, 1, 0]);
  assert.equal(moveToNotation(r!), 'R');
});
