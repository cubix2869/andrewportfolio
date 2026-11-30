import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export type Interest = 'cube' | 'chess' | 'piano' | 'shuttle' | 'laptop';
export type JaplanTheme = 'food' | 'music' | 'outdoors';
export type RoomMaterial = 'oak' | 'concrete' | 'terrazzo';

/** State for the exhibits. Kept for the visit (sessionStorage) so exhibits remember what you did. */
interface Exhibits {
  interest: Interest | null;
  glucose: number; // 0..1 illustrative level
  deviceExploded: boolean;
  devicePart: number | null;
  endoDose: number; // increments when visitor adds glucose
  rupertTracking: boolean;
  rupertFall: number; // timestamp of simulated fall
  japlan: JaplanTheme;
  roomMaterial: RoomMaterial;
  sofa: [number, number];
  roomTurn: number;
  load: number; // 0..1 along the span
  showMoment: boolean;
  archiveIndex: number;
  set: (p: Partial<Omit<Exhibits, 'set'>>) => void;
  reset: () => void;
}

const initial = {
  interest: null,
  glucose: 0.35,
  deviceExploded: false,
  devicePart: null,
  endoDose: 0,
  rupertTracking: true,
  rupertFall: 0,
  japlan: 'food' as JaplanTheme,
  roomMaterial: 'oak' as RoomMaterial,
  sofa: [-0.4, 0.2] as [number, number],
  roomTurn: 0,
  load: 0.5,
  showMoment: true,
  archiveIndex: 0,
};

export const useExhibits = create<Exhibits>()(
  persist(
    (set) => ({
      ...initial,
      set: (p) => set(p),
      reset: () => set(initial),
    }),
    {
      name: 'as-exhibits',
      storage: createJSONStorage(() => sessionStorage),
      partialize: ({ glucose, deviceExploded, japlan, roomMaterial, sofa, roomTurn, load, showMoment, rupertTracking }) => ({
        glucose, deviceExploded, japlan, roomMaterial, sofa, roomTurn, load, showMoment, rupertTracking,
      }),
    },
  ),
);
