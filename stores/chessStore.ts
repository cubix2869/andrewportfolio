import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { Chess, type Square, type Move } from 'chess.js';
import { engineMove } from '@/lib/engine';
import { START_FEN, greedyMove } from '@/lib/chessRules';
export { START_FEN, statusOf, greedyMove } from '@/lib/chessRules';
import { live } from '@/stores/worldStore';
import { playPieceMove } from '@/lib/audio';

interface ChessState {
  fen: string;
  selected: Square | null;
  targets: Square[];
  lastMove: { from: Square; to: Square } | null;
  thinking: boolean;
  knightClicks: number;
  knightSquare: Square | null;
  tourAt: number;
  select: (sq: Square) => void;
  reset: () => void;
}

let restartTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Andrew's openings as Black: against 1.e4 the Caro-Kann, 1...e5 or the Sicilian
 * (one per game), and the King's Indian against everything else. The engine takes over after.
 */
type Line = 'caro' | 'e5' | 'sicilian';
const pickLine = (): Line => (['caro', 'e5', 'sicilian'] as const)[Math.floor(Math.random() * 3)];
let line: Line = pickLine();
let kid = false;

function bookMove(c: Chess): string | null {
  if (c.inCheck()) return null;
  const n = c.moveNumber();
  const is = (sq: Square, type: string, color: 'w' | 'b') => {
    const p = c.get(sq);
    return !!p && p.type === type && p.color === color;
  };
  const legal = (san: string) => (c.moves().includes(san) ? san : null);
  if (n === 1) {
    kid = !is('e4', 'p', 'w');
    if (!kid) return legal(line === 'caro' ? 'c6' : line === 'e5' ? 'e5' : 'c5');
  }
  if (kid && n <= 6) {
    if (is('g8', 'n', 'b')) return legal('Nf6');
    if (is('g7', 'p', 'b')) return legal('g6');
    if (is('f8', 'b', 'b')) return legal('Bg7');
    if (is('d7', 'p', 'b')) return legal('d6');
    if (is('e8', 'k', 'b') && is('h8', 'r', 'b')) return legal('O-O');
    return null;
  }
  if (!kid && n === 2) {
    if (line === 'caro') return legal('d5');
    if (line === 'e5' && is('f3', 'n', 'w')) return legal('Nc6');
    if (line === 'sicilian' && is('f3', 'n', 'w')) return legal('d6');
  }
  return null;
}

export const useChess = create<ChessState>()(
  persist(
    (set, get) => {
      const scheduleRestart = () => {
        if (restartTimer) clearTimeout(restartTimer);
        restartTimer = setTimeout(() => get().reset(), 6000);
      };

      const reply = async () => {
        const fen = get().fen;
        const c = new Chess(fen);
        if (c.turn() !== 'b' || c.isGameOver()) return;
        set({ thinking: true });
        const started = performance.now();
        const book = bookMove(c);
        if (book) {
          await new Promise((r) => setTimeout(r, 450 + Math.random() * 500));
          if (get().fen !== fen) return;
          const bm = c.move(book);
          playPieceMove(!!bm.captured);
          set({ fen: c.fen(), lastMove: { from: bm.from, to: bm.to }, thinking: false });
          return;
        }
        let uci = await engineMove(fen);
        // the board may have been reset while the engine was thinking
        if (get().fen !== fen) return;
        let m: Move | null = null;
        if (uci) {
          try {
            m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q' });
          } catch {
            uci = null;
          }
        }
        if (!m) {
          // a short, human pause before the fallback moves
          const wait = 600 - (performance.now() - started);
          if (wait > 0) await new Promise((r) => setTimeout(r, wait));
          if (get().fen !== fen) return;
          const g = greedyMove(c);
          if (!g) return set({ thinking: false });
          m = c.move(g);
        }
        playPieceMove(!!m.captured);
        set({ fen: c.fen(), lastMove: { from: m.from, to: m.to }, thinking: false });
        if (c.isGameOver()) scheduleRestart();
      };

      return {
        fen: START_FEN,
        selected: null,
        targets: [],
        lastMove: null,
        thinking: false,
        knightClicks: 0,
        knightSquare: null,
        tourAt: 0,
        select: (sq) => {
          const { fen, selected, targets, thinking } = get();
          const c = new Chess(fen);
          if (c.isGameOver() || thinking || c.turn() !== 'w') return;
          live.playedAt.chess = performance.now();
          const piece = c.get(sq);
          // Easter egg: tap the same white knight three times
          if (piece && piece.type === 'n' && piece.color === 'w') {
            const k = get().knightSquare === sq ? get().knightClicks + 1 : 1;
            set({ knightClicks: k, knightSquare: sq, tourAt: k === 3 ? Date.now() : get().tourAt });
          } else if (piece) set({ knightClicks: 0, knightSquare: null });

          if (selected && targets.includes(sq)) {
            const m = c.move({ from: selected, to: sq, promotion: 'q' });
            playPieceMove(!!m.captured);
            set({ fen: c.fen(), selected: null, targets: [], lastMove: { from: m.from, to: m.to } });
            if (c.isGameOver()) scheduleRestart();
            else void reply();
            return;
          }
          if (piece && piece.color === 'w') {
            if (selected === sq) return set({ selected: null, targets: [] });
            const t = c.moves({ square: sq, verbose: true }).map((mv) => mv.to);
            return set({ selected: sq, targets: t });
          }
          set({ selected: null, targets: [] });
        },
        reset: () => {
          if (restartTimer) clearTimeout(restartTimer);
          restartTimer = null;
          line = pickLine();
          kid = false;
          set({ fen: START_FEN, selected: null, targets: [], lastMove: null, thinking: false });
        },
      };
    },
    {
      name: 'as-chess-v2',
      storage: createJSONStorage(() => sessionStorage),
      partialize: (s) => ({ fen: s.fen, lastMove: s.lastMove }),
      onRehydrateStorage: () => (state) => {
        // if the visitor left mid-reply, finish the game state cleanly
        if (!state) return;
        // anything unreadable in storage (edited by hand, or from an old version) starts fresh
        try {
          const c = new Chess(state.fen);
          if (c.isGameOver() || c.turn() === 'b') state.reset();
        } catch {
          state.reset();
        }
      },
    },
  ),
);
