import { live } from './worldStore';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { applyMove, createSolved, invert, isSolved, parseAlg, generateScramble, type Cubie, type Move } from '@/lib/cubeLogic';
import { solveCubies } from '@/lib/cfop';
import { validCubies, validMoves } from '@/lib/cubeSave';

/**
 * Game state for the hero cube. Moves are queued here; the renderer animates
 * the head of the queue and calls `commit()` when the turn finishes, so the
 * logical state only changes on whole quarter turns.
 */
export interface QueueItem {
  move: Move;
  record: 'push' | 'undo' | 'redo' | 'none' | 'auto';
  fast?: boolean;
  /** turn duration in seconds (overrides the defaults) */
  dur?: number;
  /** pause before this turn starts, in seconds */
  wait?: number;
  /** CFOP stage this turn belongs to */
  stage?: string;
}

/** Pause before each CFOP stage: look-ahead between pairs, recognition before OLL and PLL. */
const STAGE_PAUSE: Record<string, number> = { Cross: 0, 'F2L 1': 0.16, 'F2L 2': 0.12, 'F2L 3': 0.12, 'F2L 4': 0.14, OLL: 0.3, PLL: 0.28 };

interface CubeState {
  /** set while the CFOP solve plays */
  solveStart: number;
  /** seconds the last CFOP solve took */
  solveTime: number;
  cubies: Cubie[];
  history: Move[];
  future: Move[];
  queue: QueueItem[];
  /** every move applied since the cube was last solved, used by the assisted solve */
  trail: Move[];
  moveCount: number;
  scrambled: boolean;
  justSolved: number;
  turn: (m: Move) => void;
  scramble: () => void;
  undo: () => void;
  redo: () => void;
  rewind: () => void;
  solve: () => void;
  reset: () => void;
  commit: () => void;
  enqueueSilent: (moves: Move[]) => void;
}

/** seconds spent turning the cube to the solving orientation before the clock starts */
const ORIENT_TIME = 0.7;

export const useCube = create<CubeState>()(
  persist(
    (set, get) => ({
      cubies: createSolved(),
      history: [],
      future: [],
      queue: [],
      moveCount: 0,
      scrambled: false,
      justSolved: 0,
      trail: [],
      solveStart: 0,
      solveTime: 0,
      turn: (move) => set((s) => ({ queue: [...s.queue, { move, record: 'push' }] })),
      scramble: () => {
        const moves = parseAlg(generateScramble(22));
        set((s) => ({
          queue: [...s.queue, ...moves.map((move) => ({ move, record: 'none' as const, fast: true }))],
          history: [],
          future: [],
          moveCount: 0,
          scrambled: true,
        }));
      },
      undo: () => {
        const { history, queue } = get();
        const pending = queue.filter((q) => q.record === 'undo').length;
        const m = history[history.length - 1 - pending];
        if (!m) return;
        set({ queue: [...queue, { move: invert(m), record: 'undo' }] });
      },
      redo: () => {
        const { future, queue } = get();
        const pending = queue.filter((q) => q.record === 'redo').length;
        const m = future[future.length - 1 - pending];
        if (!m) return;
        set({ queue: [...queue, { move: m, record: 'redo' }] });
      },
      /** Plays the move history backwards: a guaranteed solve for this session's moves. */
      rewind: () => {
        const { history } = get();
        set((s) => ({
          queue: [...s.queue, ...[...history].reverse().map((m) => ({ move: invert(m), record: 'undo' as const }))],
        }));
      },
      /**
       * Solves the cube with CFOP (cross, F2L, OLL, PLL) at Andrew's turning speed
       * (his average is 8.5 s), with short pauses where a person would recognise the next case.
       */
      solve: () => {
        const { cubies, queue, trail } = get();
        if (queue.length || isSolved(cubies)) return;
        let stages;
        try {
          // close to solved: find the shortest solution instead of running full CFOP
          stages = solveCubies(cubies, { shortest: trail.length > 0 && trail.length <= 12 ? 10 : 0 });
        } catch {
          // never leave the visitor stuck: undo the moves since it was last solved
          set({ queue: [...trail].reverse().map((m) => ({ move: invert(m), record: 'auto' as const, fast: true })), trail: [] });
          return;
        }
        // Andrew's pace: a full solve is about 55 moves in 8.5 s, so a nearly solved cube finishes almost instantly
        const unit = 8.5 / 55;
        const items: QueueItem[] = [];
        for (const st of stages)
          st.moves.forEach((move, i) =>
            items.push({
              move,
              record: 'auto',
              stage: st.name,
              dur: st.weights[i] * unit * (0.88 + Math.random() * 0.24),
              // the first move waits while the cube is turned white-cross-down (inspection)
              wait: i === 0 && items.length > 0 ? STAGE_PAUSE[st.name] ?? 0 : items.length === 0 && i === 0 ? ORIENT_TIME : 0,
            }),
          );
        live.cubeOrient = performance.now();
        set({ queue: items, trail: [], solveStart: performance.now() + ORIENT_TIME * 1000, solveTime: 0 });
      },
      reset: () => set({ cubies: createSolved(), history: [], future: [], queue: [], moveCount: 0, scrambled: false, trail: [], solveStart: 0 }),
      enqueueSilent: (moves) => set((s) => ({ queue: [...s.queue, ...moves.map((move) => ({ move, record: 'none' as const }))] })),
      commit: () => {
        const s = get();
        const head = s.queue[0];
        if (!head) return;
        const cubies = applyMove(s.cubies, head.move);
        let { history, future, moveCount } = s;
        if (head.record === 'push') {
          history = [...history, head.move];
          future = [];
          moveCount++;
        } else if (head.record === 'undo') {
          const last = history[history.length - 1];
          history = history.slice(0, -1);
          if (last) future = [...future, last];
          moveCount++;
        } else if (head.record === 'redo') {
          history = [...history, head.move];
          future = future.slice(0, -1);
          moveCount++;
        }
        const queue = s.queue.slice(1);
        const trail = head.record === 'auto' ? s.trail : [...s.trail, head.move];
        const solvedNow = isSolved(cubies);
        const solvedEvent = solvedNow && s.scrambled && queue.length === 0 && head.record !== 'none';
        const settled = solvedNow && queue.length === 0;
        set({
          cubies,
          history: solvedNow && queue.length === 0 ? [] : history,
          future: solvedNow && queue.length === 0 ? [] : future,
          queue,
          moveCount,
          scrambled: settled ? false : s.scrambled,
          trail: settled ? [] : trail,
          justSolved: solvedEvent ? Date.now() : s.justSolved,
          ...(s.solveStart && queue.length === 0 ? { solveStart: 0, solveTime: (performance.now() - s.solveStart) / 1000 } : {}),
        });
      },
    }),
    {
      name: 'as-cube',
      storage: createJSONStorage(() => sessionStorage),
      partialize: (s) => ({ cubies: s.cubies, history: s.history, future: s.future, moveCount: s.moveCount, scrambled: s.scrambled, trail: s.trail }),
      // never trust what comes back from storage: a malformed or tampered save resets to solved
      merge: (saved, current) => {
        const p = (saved ?? {}) as Partial<CubeState>;
        const ok =
          validCubies(p.cubies) &&
          validMoves(p.history) &&
          validMoves(p.future) &&
          validMoves(p.trail) &&
          Number.isFinite(p.moveCount) &&
          (p.moveCount as number) >= 0 &&
          typeof p.scrambled === 'boolean';
        if (!ok) return current;
        return { ...current, cubies: p.cubies!, history: p.history!, future: p.future!, trail: p.trail!, moveCount: p.moveCount!, scrambled: p.scrambled! };
      },
    },
  ),
);
