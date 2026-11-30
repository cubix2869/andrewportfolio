import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { START_FEN, statusOf, greedyMove } from '../lib/chessRules.ts';

test('game starts from the standard position with the visitor (White) to move', () => {
  assert.equal(START_FEN, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  assert.equal(statusOf(START_FEN), 'Your move.');
});

test('status names the winner from the visitor’s side', () => {
  const c = new Chess();
  for (const m of ['f3', 'e5', 'g4', 'Qh4#']) c.move(m);
  assert.equal(statusOf(c.fen()), 'Checkmate. Andrew wins.');
  const w = new Chess();
  for (const m of ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#']) w.move(m);
  assert.equal(statusOf(w.fen()), 'Checkmate. You win.');
});

test('fallback opponent takes a free queen', () => {
  const c = new Chess('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1');
  const m = greedyMove(c);
  assert.equal(m?.to, 'd5');
});

test('en passant and promotion are legal via chess.js', () => {
  const c = new Chess('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
  assert.ok(c.moves({ verbose: true }).some((m) => m.flags.includes('e')));
  const p = new Chess('8/4P3/8/8/8/8/k7/4K3 w - - 0 1');
  assert.ok(p.moves().includes('e8=Q'));
});
