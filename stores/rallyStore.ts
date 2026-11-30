import { create } from 'zustand';

export type Side = 'you' | 'andrew';
export const GAME_TO = 11;

interface Rally {
  you: number;
  andrew: number;
  server: Side;
  /** set briefly when a game ends */
  winner: Side | null;
  point: (w: Side) => void;
  reset: () => void;
}

/** Score for the badminton rally against Andrew (rally scoring, winner serves). */
export const useRally = create<Rally>((set, get) => ({
  you: 0,
  andrew: 0,
  server: 'andrew',
  winner: null,
  point: (w) => {
    const s = get();
    const you = s.you + (w === 'you' ? 1 : 0);
    const andrew = s.andrew + (w === 'andrew' ? 1 : 0);
    const over = (you >= GAME_TO || andrew >= GAME_TO) && Math.abs(you - andrew) >= 2;
    set({ you, andrew, server: w, winner: over ? w : null });
  },
  reset: () => set({ you: 0, andrew: 0, winner: null, server: 'andrew' }),
}));
