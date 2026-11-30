import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export const SECRETS = {
  cube: 'Solved the entrance cube',
  knight: 'Followed the knight',
  melody: 'Played the melody',
  shuttle: 'Landed the shuttlecock',
  inspector: 'Opened the geometry inspector',
} as const;
export type SecretId = keyof typeof SECRETS;

interface Discovery {
  found: SecretId[];
  lastFound: SecretId | null;
  discover: (id: SecretId) => boolean;
  reset: () => void;
}

export const useDiscovery = create<Discovery>()(
  persist(
    (set, get) => ({
      found: [],
      lastFound: null,
      discover: (id) => {
        if (get().found.includes(id)) return false;
        set({ found: [...get().found, id], lastFound: id });
        return true;
      },
      reset: () => set({ found: [], lastFound: null }),
    }),
    { name: 'as-discoveries', storage: createJSONStorage(() => localStorage), partialize: (s) => ({ found: s.found }) },
  ),
);
