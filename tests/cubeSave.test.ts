import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyMove, createSolved, type Move } from '../lib/cubeLogic.ts';
import { validCubies, validMoves } from '../lib/cubeSave.ts';

test('a real saved cube passes the checks', () => {
  const moves: Move[] = [{ axis: 0, layer: 1, dir: 1 }, { axis: 1, layer: -1, dir: -1 }];
  let c = createSolved();
  for (const m of moves) c = applyMove(c, m);
  const saved = JSON.parse(JSON.stringify({ c, moves }));
  assert.ok(validCubies(saved.c));
  assert.ok(validMoves(saved.moves));
});

test('tampered or malformed saves are rejected', () => {
  const solved = createSolved();
  assert.equal(validCubies(null), false);
  assert.equal(validCubies('x'), false);
  assert.equal(validCubies(solved.slice(1)), false);
  assert.equal(validCubies([...solved.slice(1), { ...solved[1] }]), false);
  assert.equal(validCubies(solved.map((c, i) => (i ? c : { ...c, pos: [5, 0, 0] }))), false);
  assert.equal(validCubies(solved.map((c, i) => (i ? c : { ...c, stickers: [{ normal: [1, 0, 0], color: '<img>' }] }))), false);
  assert.equal(validMoves([{ axis: 3, layer: 0, dir: 1 }]), false);
  assert.equal(validMoves('R U'), false);
  assert.equal(validMoves(Array(5000).fill({ axis: 0, layer: 0, dir: 1 })), false);
});
