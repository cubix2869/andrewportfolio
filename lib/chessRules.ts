import { Chess, type Move } from 'chess.js';

/** Standard starting position. The visitor is always White; Andrew replies as Black. */
export const START_FEN = new Chess().fen();

const VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Status line from the visitor's point of view (White = you, Black = Andrew). */
export function statusOf(fen: string, thinking = false) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return c.turn() === 'w' ? 'Checkmate. Andrew wins.' : 'Checkmate. You win.';
  if (c.isStalemate()) return 'Stalemate.';
  if (c.isDraw()) return 'Draw.';
  if (thinking || c.turn() === 'b') return 'Andrew is thinking…';
  if (c.inCheck()) return 'Your move. You’re in check.';
  return 'Your move.';
}

/** Fallback if the engine can't load: one-ply greedy, prefers captures and avoids hanging pieces. */
export function greedyMove(c: Chess): Move | null {
  const moves = c.moves({ verbose: true });
  if (!moves.length) return null;
  let best: Move | null = null;
  let bestScore = -Infinity;
  for (const m of moves) {
    let s = 0;
    if (m.captured) s += VALUES[m.captured] * 10;
    if (m.promotion) s += 80;
    c.move(m);
    if (c.isCheckmate()) s += 1000;
    else if (c.inCheck()) s += 2;
    if (c.moves({ verbose: true }).some((r) => r.to === m.to && r.captured)) s -= VALUES[m.piece] * 9;
    c.undo();
    s += Math.random();
    if (s > bestScore) {
      bestScore = s;
      best = m;
    }
  }
  return best;
}

