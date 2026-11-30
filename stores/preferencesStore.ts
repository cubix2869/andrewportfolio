import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export type Quality = 'auto' | 'high' | 'balanced' | 'low';

interface Prefs {
  quality: Quality;
  /** quality chosen by the auto monitor when quality === 'auto' */
  autoLevel: Exclude<Quality, 'auto'>;
  /** user override on top of prefers-reduced-motion */
  motion: 'system' | 'reduced' | 'full';
  plainView: boolean;
  setQuality: (q: Quality) => void;
  setAutoLevel: (q: Exclude<Quality, 'auto'>) => void;
  setMotion: (m: Prefs['motion']) => void;
  setPlainView: (v: boolean) => void;
}

export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({
      quality: 'auto',
      autoLevel: 'high',
      motion: 'system',
      plainView: false,
      setQuality: (quality) => set({ quality }),
      setAutoLevel: (autoLevel) => set({ autoLevel }),
      setMotion: (motion) => set({ motion }),
      setPlainView: (plainView) => set({ plainView }),
    }),
    {
      name: 'as-prefs-v2',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ plainView: s.plainView }),
      merge: (saved, current) => {
        const v = (saved as { plainView?: unknown } | null)?.plainView;
        return typeof v === 'boolean' ? { ...current, plainView: v } : current;
      },
    },
  ),
);

/** Always the full experience: graphics quality is fixed at its highest. */
export function effectiveQuality(): Exclude<Quality, 'auto'> {
  return 'high';
}
