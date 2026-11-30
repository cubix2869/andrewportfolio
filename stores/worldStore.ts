import { create } from 'zustand';
import type { SectionId } from '@/lib/content';

/**
 * High-frequency values (scroll, velocity, pointer) live in this mutable
 * object and are read inside useFrame, so they never trigger React renders.
 */
export const live = {
  /** continuous station index along the camera path, e.g. 2.4 */
  station: 0,
  /** smoothed, normalized scroll speed 0..1 */
  velocity: 0,
  pointer: { x: 0, y: 0 },
  /** hue (0..1) and energy of the last piano note, for environment response */
  note: { hue: 0.5, energy: 0, midi: 60 },
  /** set while a 3D object is being dragged so the camera parallax relaxes */
  dragging: false,
  /** hero cube view orientation (quaternion x, y, z, w), for keyboard turns relative to the screen */
  cubeView: [0, 0, 0, 1] as [number, number, number, number],
  /** whole-cube quarter rotations requested from the arrow keys */
  cubeRotations: [] as { axis: 'x' | 'y'; dir: 1 | -1 }[],
  /** set when Andrew starts a solve: turn the cube white-cross-down, green-front first */
  cubeOrient: 0,
  /** last time a pointer went down on the cube (to tell cube clicks from background clicks) */
  cubeHitAt: -1e9,
  /** last time (performance.now) the visitor played the piano or badminton, for the camera lean-in */
  playedAt: { piano: -1e9, badminton: -1e9, chess: -1e9 },
  /** 0..1, how far the camera has leaned in over the chess board */
  chessZoom: 0, pianoZoom: 0,
};

export type Mode = 'explore' | 'cube';

interface World {
  ready: { dom: boolean; canvas: boolean; scene: boolean; frame: boolean };
  webgl: 'unknown' | 'ok' | 'failed';
  section: SectionId;
  mode: Mode;
  lightsAlt: boolean;
  inspector: boolean;
  melodyPulse: number;
  setReady: (k: keyof World['ready']) => void;
  setWebgl: (v: World['webgl']) => void;
  setSection: (s: SectionId) => void;
  setMode: (m: Mode) => void;
  toggleLights: () => void;
  toggleInspector: () => void;
  pulseMelody: () => void;
}

export const useWorld = create<World>((set) => ({
  ready: { dom: false, canvas: false, scene: false, frame: false },
  webgl: 'unknown',
  section: 'home',
  mode: 'explore',
  lightsAlt: false,
  inspector: false,
  melodyPulse: 0,
  setReady: (k) => set((s) => (s.ready[k] ? s : { ready: { ...s.ready, [k]: true } })),
  setWebgl: (webgl) => set({ webgl }),
  setSection: (section) => set({ section }),
  setMode: (mode) => set({ mode }),
  toggleLights: () => set((s) => ({ lightsAlt: !s.lightsAlt })),
  toggleInspector: () => set((s) => ({ inspector: !s.inspector })),
  pulseMelody: () => set((s) => ({ melodyPulse: s.melodyPulse + 1 })),
}));

/** Filled by the geometry inspector while it is open. */
export const glStats = { calls: 0, triangles: 0, geometries: 0, textures: 0, fps: 0 };
