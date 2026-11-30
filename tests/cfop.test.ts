import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSolved, applyMoves, parseAlg, isSolved, generateScramble } from '../lib/cubeLogic.ts';
import { solveCubies, OLL, PLL, _internal } from '../lib/cfop.ts';

test('every OLL and PLL algorithm keeps the first two layers intact', () => {
  const { solvedColors, applyAll, N } = _internal;
  const s = solvedColors();
  // an algorithm applied to a solved cube may only disturb the top layer
  const bad: string[] = [];
  const check = (name: string, alg: number[]) => {
    const c = applyAll(s, alg);
    for (let i = 0; i < N; i++) {
      // top-layer facelets are allowed to change
      if (c[i] !== s[i] && !isTop(i)) {
        bad.push(name);
        return;
      }
    }
  };
  const isTop = (i: number) => topSet.has(i);
  const topSet = new Set<number>();
  // facelets whose cubie is in the top layer: discover via a U turn
  const u = applyAll(s, [0]);
  for (let i = 0; i < N; i++) if (u[i] !== s[i]) topSet.add(i);
  // include U-face stickers themselves (a U turn keeps their colour)
  for (let i = 0; i < N; i++) if (s[i] === 0) topSet.add(i);
  OLL.forEach((a, i) => check(`OLL ${i + 1}`, a));
  PLL.forEach((a, i) => check(`PLL ${i + 1}`, a));
  assert.deepEqual(bad, []);
});

test('CFOP solves random scrambles, including slice moves', () => {
  for (let n = 0; n < 40; n++) {
    let scramble = generateScramble(25);
    if (n % 5 === 0) scramble += " M E' S2 M'";
    const start = applyMoves(createSolved(), parseAlg(scramble));
    const stages = solveCubies(start);
    const end = applyMoves(start, stages.flatMap((s) => s.moves));
    assert.ok(isSolved(end), `failed on ${scramble}`);
    assert.deepEqual(stages.map((s) => s.name), ['Cross', 'F2L 1', 'F2L 2', 'F2L 3', 'F2L 4', 'OLL', 'PLL']);
  }
});

test('a cube one turn from solved is solved in one turn', () => {
  for (const m of ['R', "U'", 'F2', 'D', 'L', "B'"]) {
    const start = applyMoves(createSolved(), parseAlg(m));
    const moves = solveCubies(start).flatMap((s) => s.moves);
    assert.ok(moves.length <= 2, `${m} took ${moves.length} quarter turns`);
    assert.ok(isSolved(applyMoves(start, moves)));
  }
});
