/**
 * Small Web Audio sound manager. Sound is always on; nothing is created until
 * `ensureAudio()` runs from a user gesture, because browsers require one.
 */

const VOLUME = 0.7;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let verbSend: GainNode | null = null;
/** Everything the piano plays goes through here, so it can be faded as a whole. */
let pianoBus: GainNode | null = null;
let pianoVerb: GainNode | null = null;

function build(c: AudioContext) {
  master = c.createGain();
  // gentle bus compression keeps chords and fast runs from clipping
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 12;
  comp.ratio.value = 3;
  comp.attack.value = 0.004;
  comp.release.value = 0.2;
  master.connect(comp);
  comp.connect(c.destination);
  // concert-hall style reverb from a generated impulse: stereo noise with an exponential
  // tail that gets darker as it decays
  const len = Math.floor(c.sampleRate * 2.6);
  const ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / c.sampleRate;
      const k = 0.25 + 0.7 * Math.exp(-t * 1.6); // smoothing: brighter early, darker late
      lp += (Math.random() * 2 - 1 - lp) * k;
      const pre = t < 0.012 ? 0 : 1; // short pre-delay
      d[i] = lp * Math.exp(-t * 2.4) * pre;
    }
  }
  const conv = c.createConvolver();
  conv.buffer = ir;
  verbSend = c.createGain();
  verbSend.gain.value = 0.32;
  verbSend.connect(conv);
  conv.connect(master);
  pianoBus = c.createGain();
  // take the edge off the top end and add a little body, for a calmer, rounder piano
  const air = c.createBiquadFilter();
  air.type = 'highshelf';
  air.frequency.value = 3200;
  air.gain.value = -7;
  const body = c.createBiquadFilter();
  body.type = 'lowshelf';
  body.frequency.value = 220;
  body.gain.value = 2;
  pianoBus.connect(air).connect(body).connect(master);
  pianoVerb = c.createGain();
  pianoVerb.connect(verbSend);
}

/** Fade the piano (0..1) over roughly `seconds`. */
export function setPianoLevel(level: number, seconds = 0.25) {
  if (!ctx || !pianoBus || !pianoVerb) return;
  const t = ctx.currentTime;
  for (const g of [pianoBus, pianoVerb]) {
    g.gain.cancelScheduledValues(t);
    g.gain.setTargetAtTime(level, t, seconds / 3);
  }
}

export function ensureAudio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    build(ctx);
    loadPianoSamples(ctx);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function ready(): AudioContext | null {
  const c = ensureAudio();
  if (c && master) master.gain.setTargetAtTime(VOLUME, c.currentTime, 0.02);
  return c;
}

export const midiToFreq = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export interface Voice {
  /** Damper down: the note dies away over a fraction of a second. */
  release: (at?: number) => void;
  /** Silence now, including a note that is scheduled but hasn't started yet. */
  kill?: () => void;
}

let noiseBuf: AudioBuffer | null = null;
function noise(c: AudioContext) {
  if (noiseBuf) return noiseBuf;
  const len = Math.floor(c.sampleRate * 0.08);
  noiseBuf = c.createBuffer(1, len, c.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  return noiseBuf;
}

const waves = new Map<number, PeriodicWave>();
/** Upper partials (5th and up) as one oscillator; the amplitude fall-off depends on register. */
function upperWave(c: AudioContext, midi: number) {
  const band = Math.max(0, Math.min(4, Math.floor((midi - 36) / 12)));
  const hit = waves.get(band);
  if (hit) return hit;
  const N = 24 - band * 4;
  const real = new Float32Array(N + 1);
  const imag = new Float32Array(N + 1);
  for (let n = 5; n <= N; n++) {
    // hammer strikes about 1/8 of the way along the string, which thins out the 8th partial
    const strike = Math.abs(Math.sin((Math.PI * n) / 8.3));
    imag[n] = (0.5 / Math.pow(n, 1.45)) * (0.25 + 0.75 * strike);
  }
  const w = c.createPeriodicWave(real, imag, { disableNormalization: true });
  waves.set(band, w);
  return w;
}

let voices = 0;
const MAX_VOICES = 40;

/**
 * Grand piano voice, tuned to A4 = 440 Hz equal temperament.
 * - The lowest partials are separate, slightly stretched sines (real strings are stiff),
 *   the first two doubled and detuned a few cents like a piano's unison strings, which
 *   gives the slow beating and two-stage decay of a real note.
 * - A lowpass that closes over time: notes start bright and mellow out, and harder
 *   strikes are brighter.
 * - A short felt-hammer thump at the attack.
 * - The note keeps ringing while held and is damped on release.
 */
export function playNote(midi: number, velocity = 0.8, at = 0, hold?: number): Voice {
  const none: Voice = { release: () => {} };
  const c = ready();
  if (!c || !master || !verbSend) return none;
  const sampled = sampleVoice(c, midi, velocity, at, hold);
  if (sampled) return sampled;
  if (voices >= MAX_VOICES) return none;
  voices++;
  const t = Math.max(c.currentTime, at || c.currentTime);
  const f = midiToFreq(midi);
  const v = Math.max(0.05, Math.min(1, velocity));
  const decay = decayFor(midi);

  const out = c.createGain();
  const pan = c.createStereoPanner();
  pan.pan.value = Math.max(-0.6, Math.min(0.6, (midi - 66) / 40)); // bass left, treble right, like sitting at the bench
  out.connect(pan);
  pan.connect(pianoBus ?? master);
  pan.connect(pianoVerb ?? verbSend);

  // brightness: cutoff opens with velocity, then closes as the note decays
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 0.4;
  const open = Math.min(7000, f * (2 + 7 * v * v) + 500);
  const settle = Math.min(9000, f * 2.2 + 300);
  lp.frequency.setValueAtTime(open, t);
  lp.frequency.setTargetAtTime(settle, t + 0.02, 0.25 + decay * 0.08);
  lp.connect(out);

  const peak = 0.16 * Math.pow(v, 1.4) * (midi < 45 ? 1.15 : 1);
  out.gain.setValueAtTime(0, t);
  out.gain.linearRampToValueAtTime(peak, t + 0.003);
  // prompt sound, then the long aftersound
  out.gain.setTargetAtTime(peak * 0.38, t + 0.004, 0.12 + decay * 0.03);
  out.gain.setTargetAtTime(0.0001, t + 0.35, decay / 3);

  const oscs: OscillatorNode[] = [];
  const B = 0.0004 * Math.pow(2, (midi - 60) / 24); // stiffer, shorter strings up high
  const low = [1, 0.55, 0.3, 0.18];
  low.forEach((amp, i) => {
    const n = i + 1;
    const fn = f * n * Math.sqrt(1 + B * n * n);
    if (fn > 14000) return;
    const copies = n <= 2 && midi > 40 ? [-1, 1] : [0];
    copies.forEach((side) => {
      const o = c.createOscillator();
      o.frequency.value = fn;
      o.detune.value = side * (0.9 + (midi % 5) * 0.25);
      const g = c.createGain();
      const a = (amp * (0.7 + 0.3 * v)) / copies.length;
      g.gain.setValueAtTime(a, t);
      // higher partials die sooner
      g.gain.setTargetAtTime(a * 0.02, t + 0.01, decay / (2 + n * 1.2));
      o.connect(g);
      g.connect(lp);
      oscs.push(o);
    });
  });
  // everything above the 4th partial
  const up = c.createOscillator();
  up.setPeriodicWave(upperWave(c, midi));
  up.frequency.value = f;
  const ug = c.createGain();
  ug.gain.setValueAtTime(0.4 + 0.9 * v, t);
  ug.gain.setTargetAtTime(0.0001, t + 0.01, 0.08 + decay * 0.05);
  up.connect(ug);
  ug.connect(lp);
  oscs.push(up);

  // hammer: a soft, pitched knock
  const h = c.createBufferSource();
  h.buffer = noise(c);
  const hb = c.createBiquadFilter();
  hb.type = 'bandpass';
  hb.frequency.value = Math.min(5000, f * 3 + 400);
  hb.Q.value = 1.2;
  const hg = c.createGain();
  hg.gain.value = 0.05 * v * v;
  h.connect(hb);
  hb.connect(hg);
  hg.connect(out);
  h.start(t);

  const end = t + decay * 2.2;
  oscs.forEach((o) => {
    o.start(t);
    o.stop(end);
  });
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    voices--;
  };
  oscs[oscs.length - 1].onended = finish;

  const release = (when?: number) => {
    if (done) return;
    const r = Math.max(c.currentTime, when ?? c.currentTime, t + 0.02);
    // felt damper: quick but not instant; the top octaves have no dampers on a real piano
    const tau = midi >= 89 ? decay / 4 : 0.07 + Math.max(0, 60 - midi) * 0.003;
    out.gain.cancelScheduledValues(r);
    out.gain.setTargetAtTime(0, r, tau);
    const stopAt = r + tau * 8;
    oscs.forEach((o) => {
      try {
        o.stop(stopAt);
      } catch {
        /* already stopped */
      }
    });
  };
  const kill = () => {
    if (done) return;
    const n = c.currentTime;
    out.gain.cancelScheduledValues(0);
    out.gain.setTargetAtTime(0, n, 0.025);
    oscs.forEach((o) => {
      try {
        o.stop(n + 0.2);
      } catch {
        /* already stopped */
      }
    });
  };
  if (hold !== undefined) release(t + hold);
  return { release, kill };
}

/* ------------------------- sampled grand piano ------------------------- */

/**
 * Salamander Grand Piano V3 by Alexander Holm (CC BY 3.0), one velocity layer sampled every
 * minor third (A, C, D♯, F♯) from A0 to C8. Each note uses the nearest sample, re-pitched.
 * Served from /piano/; falls back to the package's public CDN copy, then to the synth voice.
 */
const SAMPLE_NOTES: [string, number][] = [];
for (let o = 0; o <= 8; o++) {
  for (const [n, pc] of [['C', 0], ['Ds', 3], ['Fs', 6], ['A', 9]] as const) {
    const m = 12 * (o + 1) + pc;
    if (m >= 21 && m <= 108) SAMPLE_NOTES.push([`${n}${o}`, m]);
  }
}
const samples = new Map<number, AudioBuffer>();
let samplesRequested = false;

function loadPianoSamples(c: AudioContext) {
  if (samplesRequested || typeof fetch === 'undefined') return;
  samplesRequested = true;
  // preview only: the real site serves its own copies and never fetches from elsewhere
  const cdn = process.env.NEXT_PUBLIC_ENGINE_CDN === '1' ? 'https://unpkg.com/@audio-samples/piano-mp3-velocity8@1.0.5/audio/' : '';
  // middle of the keyboard first, so the notes people play most get real samples soonest
  const order = [...SAMPLE_NOTES].sort((a, b) => Math.abs(a[1] - 62) - Math.abs(b[1] - 62));
  const get = (url: string) => fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))));
  let i = 0;
  const next = (): Promise<void> | undefined => {
    const item = order[i++];
    if (!item) return;
    const [name, midi] = item;
    return get(`./piano/${name}.mp3`)
      .catch((e) => (cdn ? get(`${cdn}${name.replace('s', '%23')}v8.mp3`) : Promise.reject(e)))
      .then((buf) => c.decodeAudioData(buf))
      .then((ab) => void samples.set(midi, ab))
      .catch(() => {})
      .then(next);
  };
  // a few downloads at a time
  for (let k = 0; k < 4; k++) void next();
  // if the recordings haven't arrived shortly, model the notes they would have covered
  setTimeout(() => modelPiano(c), 1500);
}

function nearestIn(map: Map<number, AudioBuffer>, midi: number, within: number): [number, AudioBuffer] | null {
  let best: [number, AudioBuffer] | null = null;
  for (const [m, b] of map) if (!best || Math.abs(m - midi) < Math.abs(best[0] - midi)) best = [m, b];
  // only use a sample within a few semitones; otherwise it sounds stretched
  return best && Math.abs(best[0] - midi) <= within ? best : null;
}
function nearestSample(midi: number): [number, AudioBuffer] | null {
  return nearestIn(samples, midi, 3) ?? nearestIn(modeled, midi, 2);
}

/* ---------------- modelled grand (when the recordings can't load) ---------------- */

/**
 * When the recorded samples are unavailable (offline, or a host that blocks media), notes
 * are rendered once, ahead of time, from a string model and then played like samples:
 * - stiff-string partials, stretched upward (f_n = n·f0·√(1+B·n²)), with the hammer's strike
 *   point at about 1/8 of the string shaping which partials are strong;
 * - two or three strings per note, a cent or so apart, so notes beat and bloom like a real
 *   unison, with the two-stage decay (prompt sound, then a long aftersound);
 * - higher partials dying sooner, so notes start bright and mellow;
 * - a felt-hammer knock and a soundboard thump at the attack.
 */
const modeled = new Map<number, AudioBuffer>();
let modelling = false;

function renderModeled(sr: number, midi: number): Promise<AudioBuffer> {
  const f0 = midiToFreq(midi);
  const decay = decayFor(midi);
  const dur = Math.min(9, Math.max(2.6, decay * 1.1));
  const oc = new OfflineAudioContext(1, Math.ceil(sr * dur), sr);
  const out = oc.createGain();
  out.connect(oc.destination);
  const B = 0.00025 * Math.pow(2, (midi - 48) / 16);
  const strings = midi < 32 ? [0] : midi < 46 ? [-0.6, 0.6] : [-1.0, 0.1, 0.85];
  const nyq = Math.min(9000, sr * 0.45);
  const t0 = 0.004;
  for (let n = 1; n <= 48; n++) {
    const fn = f0 * n * Math.sqrt(1 + B * n * n);
    if (fn > nyq) break;
    const strike = Math.abs(Math.sin((Math.PI * n) / 7.7));
    // brightness falls with partial number, faster in the treble where hammers are harder but strings are short
    const amp = (0.15 + 0.85 * strike) * Math.pow(n, -1.3) * Math.exp(-fn / (3000 + 1600 * (midi < 60 ? 1 : 0)));
    if (amp < 0.0015) continue;
    const tau1 = (0.12 + decay * 0.05) / (1 + 0.07 * n);
    const tau2 = (decay * 0.5) / (1 + 0.03 * Math.pow(n, 1.35));
    strings.forEach((cents, si) => {
      const o = oc.createOscillator();
      o.frequency.value = fn;
      o.detune.value = 0.7 * cents * (1 + 0.15 * Math.sin(midi * 1.7 + n)) + (si === 0 ? 0 : 0.05 * n);
      const g = oc.createGain();
      const a = amp / strings.length;
      g.gain.setValueAtTime(0, 0);
      g.gain.linearRampToValueAtTime(a, t0 + 0.004 + n * 0.00008);
      g.gain.setTargetAtTime(a * 0.32, t0 + 0.002, tau1);
      g.gain.setTargetAtTime(0, t0 + tau1 * 2.5, tau2);
      o.connect(g);
      g.connect(out);
      o.start(Math.random() * 0.0005);
    });
  }
  // felt hammer: a short pitched knock plus a low, woody soundboard thump
  const nb = oc.createBuffer(1, Math.floor(sr * 0.06), sr);
  const nd = nb.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / nd.length, 4);
  const knock = oc.createBufferSource();
  knock.buffer = nb;
  const kb = oc.createBiquadFilter();
  kb.type = 'bandpass';
  kb.frequency.value = Math.min(2400, f0 * 1.5 + 400);
  kb.Q.value = 0.9;
  const kg = oc.createGain();
  kg.gain.value = 0.01;
  knock.connect(kb).connect(kg).connect(out);
  knock.start(t0);
  for (const [fr, q, gv] of [
    [95, 6, 0.05],
    [210, 7, 0.035],
    [420, 5, 0.02],
  ] as const) {
    const b = oc.createBufferSource();
    b.buffer = nb;
    const bp = oc.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = fr;
    bp.Q.value = q;
    const bg = oc.createGain();
    bg.gain.value = gv * (midi < 60 ? 1.4 : 0.7);
    b.connect(bp).connect(bg).connect(out);
    b.start(t0);
  }
  return oc.startRendering().then((buf) => {
    // level-match the recordings, and fade the tail so nothing clicks off
    const d = buf.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
    const k = peak > 0 ? 0.55 / peak : 1;
    const fade = Math.floor(sr * 0.4);
    for (let i = 0; i < d.length; i++) d[i] *= k * (i > d.length - fade ? (d.length - i) / fade : 1);
    return buf;
  });
}

/** Render the modelled notes in the background, a few at a time, middle of the keyboard first. */
function modelPiano(c: AudioContext) {
  if (modelling || typeof OfflineAudioContext === 'undefined') return;
  modelling = true;
  const anchors: number[] = [];
  for (let m = 21; m <= 108; m += 2) anchors.push(m);
  anchors.sort((a, b) => Math.abs(a - 62) - Math.abs(b - 62));
  let i = 0;
  const next = (): Promise<void> | undefined => {
    const m = anchors[i++];
    if (m === undefined) return;
    // skip notes the recordings already cover
    if (nearestIn(samples, m, 3)) return next();
    return renderModeled(c.sampleRate, m)
      .then((b) => void modeled.set(m, b))
      .catch(() => {})
      .then(next);
  };
  for (let k = 0; k < 2; k++) void next();
}

let sampleVoices = 0;
function sampleVoice(c: AudioContext, midi: number, velocity: number, at: number, hold?: number): Voice | null {
  const hit = nearestSample(midi);
  if (!hit || !master || !verbSend) return null;
  if (sampleVoices > 72) return { release: () => {} };
  sampleVoices++;
  const [root, buffer] = hit;
  const t = Math.max(c.currentTime, at || c.currentTime);
  const v = Math.max(0.05, Math.min(1, velocity));
  const src = c.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = Math.pow(2, (midi - root) / 12);
  // one recorded velocity: softer playing is quieter and darker, like a real hammer
  const tone = c.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 700 + 7000 * v * v;
  tone.Q.value = 0.3;
  const g = c.createGain();
  g.gain.value = 0.62 * Math.pow(v, 1.5);
  const pan = c.createStereoPanner();
  pan.pan.value = Math.max(-0.5, Math.min(0.5, (midi - 64) / 50));
  src.connect(tone);
  tone.connect(g);
  g.connect(pan);
  pan.connect(pianoBus ?? master);
  pan.connect(pianoVerb ?? verbSend);
  src.start(t);
  let done = false;
  src.onended = () => {
    if (!done) {
      done = true;
      sampleVoices--;
    }
  };
  const release = (when?: number) => {
    if (done) return;
    const r = Math.max(c.currentTime, when ?? c.currentTime, t + 0.03);
    // dampers: quick in the middle, slower in the bass; the top keys have none
    const tau = midi >= 89 ? 0.6 : 0.06 + Math.max(0, 60 - midi) * 0.004;
    g.gain.setTargetAtTime(0, r, tau);
    try {
      src.stop(r + tau * 8);
    } catch {
      /* already stopped */
    }
  };
  const kill = () => {
    if (done) return;
    const n = c.currentTime;
    g.gain.cancelScheduledValues(0);
    g.gain.setTargetAtTime(0, n, 0.025);
    try {
      src.stop(n + 0.2);
    } catch {
      /* already stopped */
    }
  };
  if (hold !== undefined) release(t + hold);
  return { release, kill };
}

/** How long a note rings with the key held: low strings ring far longer than high ones. */
function decayFor(midi: number) {
  return Math.max(0.9, 9 * Math.pow(2, -(midi - 40) / 15));
}

/** Current audio clock, for scheduling. */
export const audioNow = () => ensureAudio()?.currentTime ?? 0;

/** Short mechanical click used for cube turns, switches and UI. */
export function playClick(pitch = 1, gain = 0.15) {
  const c = ready();
  if (!c || !master) return;
  const t = c.currentTime;
  const len = Math.floor(c.sampleRate * 0.03);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 6);
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 2200 * pitch;
  bp.Q.value = 3;
  const g = c.createGain();
  g.gain.setValueAtTime(gain, t);
  src.connect(bp);
  bp.connect(g);
  g.connect(master);
  src.start(t);
}

/** A low, calm bloom: the cursor has just come onto something you can play with. */
export function playHover() {
  const c = ready();
  if (!c || !master) return;
  const t = c.currentTime;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(900, t);
  lp.frequency.exponentialRampToValueAtTime(300, t + 0.7);
  lp.Q.value = 0.4;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.05, t + 0.035);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
  lp.connect(g).connect(master);
  if (verbSend) g.connect(verbSend);
  // a soft low fundamental with a quiet fifth and octave above, like a felt mallet on a deep bar
  ([[110, 1], [165, 0.35], [220, 0.22]] as const).forEach(([f, a]) => {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f, t);
    const og = c.createGain();
    og.gain.value = a;
    o.connect(og).connect(lp);
    o.start(t);
    o.stop(t + 0.9);
  });
}

const hovers: Record<string, { on: boolean; t: ReturnType<typeof setTimeout> | null }> = {};
/** Cursor entered part of an object: plays the hover tick once, on first contact. */
export function hoverIn(key: string) {
  const h = (hovers[key] ??= { on: false, t: null });
  if (h.t) clearTimeout(h.t);
  h.t = null;
  if (!h.on) {
    h.on = true;
    playHover();
  }
}
/** Cursor left a part; if it doesn't land on another part of the same object soon, the object counts as left. */
export function hoverOut(key: string) {
  const h = (hovers[key] ??= { on: false, t: null });
  if (h.t) clearTimeout(h.t);
  h.t = setTimeout(() => {
    h.on = false;
    h.t = null;
  }, 160);
}

/** A wooden chess piece set down on the board; a capture lands a little harder, with a second knock. */
export function playPieceMove(capture = false) {
  const c = ready();
  if (!c || !master) return;
  const t = c.currentTime;
  const knock = (at: number, gain: number, freq: number) => {
    const src = c.createBufferSource();
    src.buffer = noise(c);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 2.2;
    const g = c.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.07);
    src.connect(bp).connect(g).connect(master!);
    src.start(at);
    src.stop(at + 0.09);
    // the hollow body of the piece and board
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq * 0.24, at);
    o.frequency.exponentialRampToValueAtTime(freq * 0.16, at + 0.08);
    const og = c.createGain();
    og.gain.setValueAtTime(0, at);
    og.gain.linearRampToValueAtTime(gain * 0.9, at + 0.003);
    og.gain.exponentialRampToValueAtTime(0.0001, at + 0.11);
    o.connect(og).connect(master!);
    o.start(at);
    o.stop(at + 0.13);
  };
  knock(t, 0.16, 900);
  if (capture) knock(t + 0.06, 0.1, 760);
}

/**
 * A struck metal medal: inharmonic partials (a free disc's modes) that ring and decay,
 * over a short bright strike. `gain` scales with how hard it was hit.
 */
export function playMetal(gain = 0.12, pitch = 1) {
  const c = ready();
  if (!c || !master) return;
  const t = c.currentTime;
  // a hard, heavy clang: thick metal struck by metal. Instant attack, a low body, and bright
  // inharmonic partials (the ratios of a struck plate) that die away faster the higher they are
  const base = 98 * pitch * (0.98 + Math.random() * 0.04);
  const out = c.createGain();
  out.gain.value = gain * 1.5;
  const tone = c.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.setValueAtTime(6000, t);
  tone.frequency.exponentialRampToValueAtTime(900, t + 0.5);
  tone.Q.value = 0.6;
  out.connect(tone);
  tone.connect(master);
  [
    // ratio, level, ring time (s)
    [1, 1, 1.6],
    [2.76, 0.55, 1.1],
    [5.4, 0.38, 0.7],
    [8.93, 0.22, 0.45],
    [13.34, 0.12, 0.28],
    [18.64, 0.06, 0.18],
  ].forEach(([ratio, amp, ring]) => {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = base * ratio * (1 + (Math.random() - 0.5) * 0.006);
    const g = c.createGain();
    g.gain.setValueAtTime(amp * 0.5, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ring);
    o.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + ring + 0.05);
  });
  // the impact itself: a short, bright metallic crack
  const len = Math.floor(c.sampleRate * 0.025);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 2800;
  bp.Q.value = 1.1;
  const sg = c.createGain();
  sg.gain.value = 0.8;
  src.connect(bp);
  bp.connect(sg);
  sg.connect(out);
  src.start(t);
  // and the weight behind it: a quick low knock
  const k = c.createOscillator();
  k.frequency.setValueAtTime(140 * pitch, t);
  k.frequency.exponentialRampToValueAtTime(60, t + 0.08);
  const kg = c.createGain();
  kg.gain.setValueAtTime(0.9, t);
  kg.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  k.connect(kg);
  kg.connect(out);
  k.start(t);
  k.stop(t + 0.14);
}

export function playChime(base = 72) {
  const c = ready();
  if (!c) return;
  [0, 7, 12].forEach((iv, i) => setTimeout(() => playNote(base + iv, 0.5, 0, 0.6), i * 90));
}

/* ------------------------------ ambient room tone ------------------------------ */

let ambient: { bed: GainNode; air: GainNode; airFilter: BiquadFilterNode } | null = null;

/**
 * A quiet, low room tone plus filtered "air" that rises with scroll speed.
 * Browsers only allow audio after a gesture, so this is started on the first click or key.
 */
export function startAmbient() {
  const c = ready();
  if (!c || !master || ambient) return;
  const t = c.currentTime;
  const bed = c.createGain();
  // silent until the visitor reaches the contact stop (see setAmbientMotion)
  bed.gain.setValueAtTime(0, t);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 700;
  lp.connect(bed);
  bed.connect(master);
  // open fifth, slowly beating
  for (const [f, a] of [
    [110, 0.5],
    [110.4, 0.4],
    [164.8, 0.35],
    [220.3, 0.12],
  ] as const) {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    g.gain.value = a;
    o.connect(g);
    g.connect(lp);
    o.start(t);
  }
  // looping noise for movement
  const len = c.sampleRate * 2;
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const airFilter = c.createBiquadFilter();
  airFilter.type = 'bandpass';
  airFilter.frequency.value = 500;
  airFilter.Q.value = 0.8;
  const air = c.createGain();
  air.gain.value = 0;
  src.connect(airFilter);
  airFilter.connect(air);
  air.connect(master);
  src.start(t);
  ambient = { bed, air, airFilter };
}

/**
 * Feed scroll speed (stations per second) into the air layer, and how close the visitor is
 * to the contact stop (0..1): the low hum only plays there and fades out everywhere else.
 */
export function setAmbientMotion(speed: number, hum = 0) {
  if (!ctx || !ambient) return;
  const s = Math.min(1, Math.abs(speed) / 1.5);
  const t = ctx.currentTime;
  ambient.bed.gain.setTargetAtTime(0.035 * Math.max(0, Math.min(1, hum)), t, 0.8);
  ambient.air.gain.setTargetAtTime(s * 0.0375, t, 0.12); // 25% quieter than it was
  ambient.airFilter.frequency.setTargetAtTime(400 + s * 1400, t, 0.12);
}

/* ------------------------------ liquid metal ------------------------------ */

let liquid: { air: GainNode; band: BiquadFilterNode; pad: GainNode; tone: BiquadFilterNode } | null = null;
let softNoise: AudioBuffer | null = null;

/** Two seconds of brown-ish noise: soft and warm, like air or distant water. */
function brown(c: AudioContext) {
  if (softNoise) return softNoise;
  const len = c.sampleRate * 2;
  softNoise = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = softNoise.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
  }
  return softNoise;
}

/**
 * A calm, ASMR-like texture for the liquid-metal sculpture: a soft brush of warm noise that
 * swells as you move across it (where you touch shifts its colour), over a quiet low drone
 * that fades in with motion and settles away when you stop.
 */
export function liquidTone(speed: number, pitch: number) {
  const c = ready();
  if (!c || !master || !verbSend) return;
  const t = c.currentTime;
  if (!liquid) {
    // a whisper of air underneath, kept far back so it reads as room, not hiss
    const src = c.createBufferSource();
    src.buffer = brown(c);
    src.loop = true;
    const band = c.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 0.9;
    band.frequency.value = 500;
    const air = c.createGain();
    air.gain.value = 0;
    src.connect(band);
    band.connect(air);
    air.connect(verbSend);
    src.start(t);
    // the voice: a warm A major (add 9) chord of sines and soft triangles,
    // each partial drifting a few cents so it breathes like a choir pad
    const pad = c.createGain();
    pad.gain.value = 0;
    const tone = c.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 0.4;
    tone.frequency.value = 600;
    tone.connect(pad);
    pad.connect(master);
    pad.connect(verbSend);
    for (const [f, a, type] of [
      [110, 0.32, 'sine'],
      [164.81, 0.22, 'sine'],
      [220, 0.2, 'triangle'],
      [277.18, 0.16, 'triangle'],
      [329.63, 0.13, 'sine'],
      [493.88, 0.06, 'sine'],
      [659.26, 0.035, 'sine'],
    ] as const) {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const drift = c.createOscillator();
      drift.frequency.value = 0.07 + Math.random() * 0.12;
      const depth = c.createGain();
      depth.gain.value = f * 0.0025;
      drift.connect(depth);
      depth.connect(o.frequency);
      const g = c.createGain();
      g.gain.value = a;
      o.connect(g);
      g.connect(tone);
      o.start(t);
      drift.start(t);
    }
    liquid = { air, band, pad, tone };
  }
  const s = Math.min(1, speed);
  // moving it brightens and lifts the chord; higher on the sphere is brighter still
  liquid.tone.frequency.setTargetAtTime(500 + s * 900 + pitch * 1100, t, 0.35);
  liquid.band.frequency.setTargetAtTime(350 + pitch * 500, t, 0.4);
  liquid.air.gain.cancelScheduledValues(t);
  liquid.air.gain.setTargetAtTime(0.012 + 0.02 * s, t, 0.3);
  liquid.air.gain.setTargetAtTime(0, t + 0.4, 1.2);
  liquid.pad.gain.cancelScheduledValues(t);
  liquid.pad.gain.setTargetAtTime(0.06 + 0.06 * s, t, 0.45);
  liquid.pad.gain.setTargetAtTime(0, t + 0.7, 2.4);
}

/** A soft touch: a short, warm breath of noise rather than a struck tone. */
export function softTouch(pitch = 0.5) {
  const c = ready();
  if (!c || !master || !verbSend) return;
  const t = c.currentTime;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 900 + pitch * 900;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.09, t + 0.08);
  g.gain.setTargetAtTime(0, t + 0.12, 0.6);
  lp.connect(g);
  g.connect(master);
  g.connect(verbSend);
  // A and C♯ an octave up when touched higher on the sphere
  const base = pitch > 0.5 ? 440 : 220;
  for (const [f, a] of [
    [base, 1],
    [base * 1.26, 0.6],
    [base * 1.5, 0.35],
  ] as const) {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const og = c.createGain();
    og.gain.value = a;
    o.connect(og);
    og.connect(lp);
    o.start(t);
    o.stop(t + 3);
  }
}

/* ------------------------------ stone drum ------------------------------ */

let grind: { gain: GainNode; tone: BiquadFilterNode; grit: GainNode } | null = null;

/**
 * Something small sliding along a smooth track: a soft, airy hiss with a faint, fine texture,
 * whose loudness and brightness follow the speed. Call every frame; 0 silences it.
 */
export function setGrind(speed: number) {
  if (!grind && speed < 0.05) return;
  const c = ensureAudio();
  if (!c || !master) return;
  if (!grind) {
    // a second of pink-ish noise, looped
    const len = c.sampleRate;
    const nb = c.createBuffer(1, len, c.sampleRate);
    const nd = nb.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) {
      b = b * 0.6 + (Math.random() * 2 - 1) * 0.4;
      nd[i] = b;
    }
    const src = c.createBufferSource();
    src.buffer = nb;
    src.loop = true;
    const tone = c.createBiquadFilter();
    tone.type = 'bandpass';
    tone.frequency.value = 1600;
    tone.Q.value = 0.9;
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 500;
    const gain = c.createGain();
    gain.gain.value = 0;
    src.connect(hp);
    hp.connect(tone);
    tone.connect(gain);
    gain.connect(master);
    // a faint, fine texture: tiny ticks, like a felt runner over a seam
    const gb = c.createBuffer(1, len, c.sampleRate);
    const gd = gb.getChannelData(0);
    for (let i = 0; i < len; i++) gd[i] = Math.random() < 0.0025 ? (Math.random() * 2 - 1) * 0.6 : 0;
    const gs = c.createBufferSource();
    gs.buffer = gb;
    gs.loop = true;
    const gbp = c.createBiquadFilter();
    gbp.type = 'bandpass';
    gbp.frequency.value = 3200;
    gbp.Q.value = 1.4;
    const grit = c.createGain();
    grit.gain.value = 0;
    gs.connect(gbp);
    gbp.connect(grit);
    grit.connect(master);
    src.start();
    gs.start();
    grind = { gain, tone, grit };
  }
  const t = c.currentTime;
  const k = Math.min(1, speed / 2.5);
  grind.gain.gain.setTargetAtTime(k * 0.07, t, 0.06);
  grind.grit.gain.setTargetAtTime(k * 0.025, t, 0.06);
  grind.tone.frequency.setTargetAtTime(1300 + k * 1100, t, 0.08);
}
