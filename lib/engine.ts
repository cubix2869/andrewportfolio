/**
 * Thin UCI wrapper around Stockfish running in a Web Worker (asm.js build in public/engine).
 * Stockfish is GPL-3.0; its licence ships alongside the engine file.
 */

type Pending = { resolve: (uci: string | null) => void; timer: ReturnType<typeof setTimeout> };

let worker: Worker | null = null;
let failed = false;
let pending: Pending | null = null;

/** Full strength (Skill Level 20) with a short think per move. */
const SKILL = 20;
const MOVETIME = 1200;
/**
 * Fallback for the static preview only, where the bundled engine file isn't served. The real
 * site never loads third-party code: this is off unless the preview build switches it on.
 */
const CDN = process.env.NEXT_PUBLIC_ENGINE_CDN === '1' ? 'https://cdn.jsdelivr.net/npm/stockfish@10.0.2/src/stockfish.asm.js' : '';
let triedCdn = false;

function makeWorker(): Worker {
  if (!triedCdn || !CDN) return new Worker(new URL('engine/stockfish.asm.js', document.baseURI).href);
  const blob = new Blob([`importScripts(${JSON.stringify(CDN)});`], { type: 'application/javascript' });
  return new Worker(URL.createObjectURL(blob));
}

function boot(): Worker | null {
  if (failed || typeof window === 'undefined' || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    const w = makeWorker();
    w.onmessage = (e: MessageEvent) => {
      const line = String(e.data);
      if (line.startsWith('bestmove') && pending) {
        const mv = line.split(/\s+/)[1];
        clearTimeout(pending.timer);
        const p = pending;
        pending = null;
        p.resolve(mv && mv !== '(none)' ? mv : null);
      }
    };
    w.onerror = () => {
      worker = null;
      if (!triedCdn && CDN) {
        // preview only: try the CDN copy once, then fall back to the simple engine
        triedCdn = true;
        const p = pending;
        pending = null;
        if (p) {
          clearTimeout(p.timer);
          void engineMove(lastFen).then(p.resolve);
        }
        return;
      }
      failed = true;
      if (pending) {
        clearTimeout(pending.timer);
        pending.resolve(null);
        pending = null;
      }
    };
    w.postMessage('uci');
    w.postMessage(`setoption name Skill Level value ${SKILL}`);
    w.postMessage('isready');
    worker = w;
    return w;
  } catch {
    failed = true;
    return null;
  }
}

/** Warm the engine up before it's needed, so the first reply isn't slow. */
export function warmEngine() {
  boot();
}

/** Best move in UCI form (e.g. "e7e5", "e7e8q"), or null if the engine is unavailable. */
let lastFen = '';
export function engineMove(fen: string): Promise<string | null> {
  lastFen = fen;
  const w = boot();
  if (!w) return Promise.resolve(null);
  if (pending) {
    clearTimeout(pending.timer);
    pending.resolve(null);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending = null;
      resolve(null);
    }, 15000);
    pending = { resolve, timer };
    w.postMessage('ucinewgame');
    w.postMessage(`position fen ${fen}`);
    w.postMessage(`go movetime ${MOVETIME}`);
  });
}
