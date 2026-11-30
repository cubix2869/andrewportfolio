import { scheduleNote, clearScheduled } from './piano';
import { audioNow, ensureAudio } from './audio';

import { PIECES, decodePiece } from './pieceData';
import { piano } from './content';

/**
 * Self-playing openings of pieces Andrew plays, at the tempo in the score. The note data is
 * typeset (Mutopia Project), so it is given a pianist's shape here: the top voice sings, the
 * bass is supported, inner voices sit back, and dynamics follow the phrase.
 * Each note: [start s, midi, length s, velocity 0..1].
 */
type Note = [number, number, number, number];
export interface Excerpt {
  id: string;
  /** must match a title in content.piano */
  piece: string;
  notes: () => Note[];
}

function shape(raw: [number, number, number, number][]): Note[] {
  const notes = raw.map(([t, m, len, v]) => [t, m, len, v] as Note);
  // group notes struck together (within 30 ms) to find the melody and bass of each chord
  let i = 0;
  while (i < notes.length) {
    let j = i;
    while (j + 1 < notes.length && notes[j + 1][0] - notes[i][0] < 0.03) j++;
    const group = notes.slice(i, j + 1);
    const top = Math.max(...group.map((n) => n[1]));
    const low = Math.min(...group.map((n) => n[1]));
    for (const n of group) {
      // typeset velocities are often flat (or all 127): map into a natural range first
      let v = 0.38 + 0.4 * (n[3] / 127);
      if (n[1] === top) v += group.length > 1 ? 0.14 : 0.06;
      else if (n[1] === low) v += 0.04;
      else v -= 0.1;
      // a slow swell and ebb over each few seconds, so phrases breathe
      v *= 0.92 + 0.1 * Math.sin(n[0] * 0.9);
      n[3] = Math.max(0.12, Math.min(0.95, v));
      // a touch of legato: real hands hold notes a little past their written length
      n[2] = n[2] + Math.min(0.12, n[2] * 0.15);
    }
    i = j + 1;
  }
  return notes;
}

const cache = new Map<string, Note[]>();
export const EXCERPTS: Excerpt[] = PIECES.map((p) => ({
  id: p.id,
  piece: p.piece,
  notes: () => {
    if (!cache.has(p.id)) cache.set(p.id, shape(decodePiece(p.data)));
    return cache.get(p.id)!;
  },
}));
export const excerptFor = (piece: string) => EXCERPTS.find((e) => e.piece === piece);

/** Pieces in corridor order: the ones the keyboard can play come first. */
export const REPERTOIRE = [...piano.repertoire, ...piano.extra].sort((a, b) => Number(!!excerptFor(b)) - Number(!!excerptFor(a)));

/** "Composer, Title" → parts. */
export const splitPiece = (p: string) => {
  const i = p.indexOf(', ');
  return i < 0 ? { composer: '', title: p } : { composer: p.slice(0, i), title: p.slice(i + 2) };
};

let timers: ReturnType<typeof setTimeout>[] = [];
let pump: ReturnType<typeof setInterval> | null = null;
let listeners: ((id: string | null) => void)[] = [];
let current: string | null = null;

const emit = () => listeners.forEach((l) => l(current));
export const onDemoChange = (l: (id: string | null) => void) => {
  listeners.push(l);
  return () => {
    listeners = listeners.filter((x) => x !== l);
  };
};

/** id of the excerpt that is playing, if any */
export const demoPlaying = () => current;

export function stopDemo() {
  timers.forEach(clearTimeout);
  timers = [];
  if (pump) clearInterval(pump);
  pump = null;
  current = null;
  clearScheduled();
  emit();
}

/**
 * Lookahead scheduler: notes are handed to the audio clock ~150 ms ahead so timing stays
 * steady even when the 3D scene is busy.
 */
export function playDemo(id: string) {
  stopDemo();
  const ex = EXCERPTS.find((e) => e.id === id);
  if (!ex || !ensureAudio()) return;
  current = id;
  emit();
  const beat = 1;
  const notes = ex.notes();
  const start = audioNow() + 0.12;
  let i = 0;
  const end = Math.max(...notes.map(([b, , len]) => b + len)) * beat;
  const tick = () => {
    const now = audioNow();
    while (i < notes.length && start + notes[i][0] * beat < now + 0.15) {
      const [b, m, len, v] = notes[i++];
      timers.push(...scheduleNote(m, start + b * beat, len * beat, v, now));
    }
    if (i >= notes.length && now > start + end + 0.6) stopDemo();
  };
  tick();
  pump = setInterval(tick, 40);
}
