import { playNote, type Voice } from './audio';
import { live, useWorld } from '@/stores/worldStore';
import { useDiscovery } from '@/stores/discoveryStore';

export interface PianoKey {
  midi: number;
  black: boolean;
  /** horizontal slot in white-key units */
  x: number;
  key?: string;
}

const KEYMAP: Record<string, number> = {
  a: 60, w: 61, s: 62, e: 63, d: 64, f: 65, t: 66, g: 67, y: 68, h: 69, u: 70, j: 71,
  k: 72, o: 73, l: 74, p: 75, ';': 76, "'": 77,
};
export const keyForMidi = Object.fromEntries(Object.entries(KEYMAP).map(([k, m]) => [m, k]));
export const midiForKey = (k: string) => KEYMAP[k.toLowerCase()];

let keys: PianoKey[] | null = null;
/** A full 88-key keyboard, A0 to C8, so the pieces play in their real register. */
export function pianoKeys(): PianoKey[] {
  if (keys) return keys;
  const out: PianoKey[] = [];
  let white = 0;
  for (let m = 21; m <= 108; m++) {
    const pc = m % 12;
    const black = [1, 3, 6, 8, 10].includes(pc);
    if (black) out.push({ midi: m, black, x: white - 0.5, key: keyForMidi[m] });
    else out.push({ midi: m, black, x: white++, key: keyForMidi[m] });
  }
  keys = out;
  return out;
}

export const pressed = new Set<number>();
const recent: number[] = [];
/** Opening of Beethoven's "Ode to Joy" (public domain), any octave. */
const MELODY = [4, 4, 5, 7, 7, 5, 4, 2];

export function noteName(m: number) {
  return ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][m % 12] + (Math.floor(m / 12) - 1);
}

/** Note on/off events, for visuals that follow what is being played. */
export type NoteEvent = { midi: number; on: boolean; velocity: number };
let noteListeners: ((e: NoteEvent) => void)[] = [];
export function onNote(l: (e: NoteEvent) => void) {
  noteListeners.push(l);
  return () => {
    noteListeners = noteListeners.filter((x) => x !== l);
  };
}
const emitNote = (e: NoteEvent) => noteListeners.forEach((l) => l(e));

const voices = new Map<number, Voice>();

/**
 * Strike a key. With `hold`, the note sounds until releaseNote (like holding the key down);
 * otherwise it is released after a short tap.
 */
export function triggerNote(midi: number, hold = false, velocity = 0.62) {
  live.playedAt.piano = performance.now();
  voices.get(midi)?.release();
  const voice = playNote(midi, velocity);
  voices.set(midi, voice);
  pressed.add(midi);
  emitNote({ midi, on: true, velocity });
  if (!hold) setTimeout(() => voices.get(midi) === voice && releaseNote(midi), 260);
  live.note.midi = midi;
  live.note.hue = ((midi % 12) / 12 + 0.55) % 1;
  live.note.energy = Math.max(live.note.energy, velocity);
  recent.push(midi % 12);
  if (recent.length > MELODY.length) recent.shift();
  if (recent.length === MELODY.length && recent.every((v, i) => v === MELODY[i])) {
    recent.length = 0;
    useWorld.getState().pulseMelody();
    useDiscovery.getState().discover('melody');
  }
}

export function releaseNote(midi: number) {
  if (!pressed.has(midi)) return;
  pressed.delete(midi);
  voices.get(midi)?.release();
  voices.delete(midi);
  emitNote({ midi, on: false, velocity: 0 });
}

/**
 * Play a note at an exact audio-clock time with a known length (used by the self-playing
 * excerpts). Audio is sample-accurate; the visuals follow on timers.
 */
const held = new Map<number, number>();
/** voices from the current performance, so stopping it silences everything already queued */
let demoVoices: Voice[] = [];
export function scheduleNote(midi: number, at: number, dur: number, velocity: number, now: number) {
  demoVoices.push(playNote(midi, velocity, at, dur));
  if (demoVoices.length > 400) demoVoices = demoVoices.slice(-200);
  const delay = Math.max(0, (at - now) * 1000);
  const on = setTimeout(() => {
    held.set(midi, (held.get(midi) ?? 0) + 1);
    pressed.add(midi);
    emitNote({ midi, on: true, velocity });
    live.note.midi = midi;
    live.note.hue = ((midi % 12) / 12 + 0.55) % 1;
    live.note.energy = Math.max(live.note.energy, velocity);
  }, delay);
  const off = setTimeout(() => {
    const n = (held.get(midi) ?? 1) - 1;
    held.set(midi, n);
    if (n <= 0 && !voices.has(midi)) pressed.delete(midi);
    emitNote({ midi, on: false, velocity: 0 });
  }, delay + dur * 1000);
  return [on, off];
}

/** Lift the keys a performance was holding (after its timers are cleared). */
export function clearScheduled() {
  demoVoices.forEach((v) => v.kill?.());
  demoVoices = [];
  held.forEach((n, midi) => {
    if (n > 0 && !voices.has(midi)) {
      pressed.delete(midi);
      emitNote({ midi, on: false, velocity: 0 });
    }
  });
  held.clear();
}

/** Lift every key (used when a performance stops). */
export function releaseAll() {
  [...pressed].forEach(releaseNote);
}
