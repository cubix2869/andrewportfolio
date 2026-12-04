'use client';

import { useEffect, useRef, useState } from 'react';
import { useCube } from '@/stores/cubeStore';
import { useWorld, live } from '@/stores/worldStore';
import { isSolved, type Axis, type Move } from '@/lib/cubeLogic';
import { goTo } from '@/components/world/ScrollDirector';

export function enterCubeMode() {
  goTo('home', { push: false, instant: true });
  useWorld.getState().setMode('cube');
}

const exitCubeMode = () => useWorld.getState().setMode('explore');

// after scrolling out of the cube, keep eating that same swipe until it has gone quiet
let swallowWheelUntil = 0;
if (typeof window !== 'undefined') {
  window.addEventListener(
    'wheel',
    (e) => {
      const now = performance.now();
      if (now < swallowWheelUntil) {
        e.preventDefault();
        // momentum keeps arriving while the fingers are off: extend until it stops
        swallowWheelUntil = now + 350;
      }
    },
    { passive: false },
  );
}

type V = [number, number, number];

/** Rotate a vector by the inverse of quaternion q (world → cube model space). */
function toModel(q: [number, number, number, number], v: V): V {
  const [x, y, z, w] = [-q[0], -q[1], -q[2], q[3]];
  // t = 2 (u × v); v' = v + w t + u × t
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

/** Nearest principal axis of a model-space direction, as (axis, sign). */
function nearest(v: V): { axis: Axis; sign: 1 | -1 } {
  const a = [0, 1, 2].reduce((best, i) => (Math.abs(v[i]) > Math.abs(v[best]) ? i : best), 0) as Axis;
  return { axis: a, sign: v[a] >= 0 ? 1 : -1 };
}

/**
 * Keyboard turns follow what you see: F is the face pointing at you, U the face on top,
 * however the cube has been rotated with the arrow keys or by dragging.
 */
function moveForKey(key: string, prime: boolean): Move | null {
  const q = live.cubeView;
  const dirs: Record<string, V> = {
    U: [0, 1, 0],
    D: [0, -1, 0],
    R: [1, 0, 0],
    L: [-1, 0, 0],
    F: [0, 0, 1],
    B: [0, 0, -1],
  };
  // slices turn like L (M), D (E) and F (S)
  const slice: Record<string, string> = { M: 'L', E: 'D', S: 'F' };
  const face = slice[key] ?? key;
  if (!dirs[face]) return null;
  const { axis, sign } = nearest(toModel(q, dirs[face]));
  const dir = (prime ? sign : -sign) as 1 | -1;
  return { axis, layer: slice[key] ? 0 : sign, dir };
}

/** Puzzle mode: type U D L R F B (Shift for counter-clockwise), arrows rotate the cube. */
export default function CubeHud() {
  const mode = useWorld((s) => s.mode);
  const cubies = useCube((s) => s.cubies);
  const queue = useCube((s) => s.queue);
  const solveStart = useCube((s) => s.solveStart);
  const solveTime = useCube((s) => s.solveTime);
  const open = mode === 'cube';
  const first = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const html = document.documentElement;
    html.classList.toggle('locked', open);
    html.classList.toggle('cube-mode', open);
    if (open) {
      returnFocus.current = document.activeElement as HTMLElement;
      setTimeout(() => first.current?.focus({ preventScroll: true }), 50);
    } else returnFocus.current?.focus?.({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // any key while solving counts as the visitor being busy with the cube (pauses its idle show)
      live.cubeHitAt = performance.now();
      if (e.key === 'Escape') return exitCubeMode();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) useCube.getState().redo();
        else useCube.getState().undo();
        return;
      }
      const arrows: Record<string, { axis: 'x' | 'y'; dir: 1 | -1 }> = {
        ArrowLeft: { axis: 'y', dir: -1 },
        ArrowRight: { axis: 'y', dir: 1 },
        ArrowUp: { axis: 'x', dir: -1 },
        ArrowDown: { axis: 'x', dir: 1 },
      };
      if (arrows[e.key]) {
        e.preventDefault();
        if (live.cubeRotations.length < 4) live.cubeRotations.push(arrows[e.key]);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const k = e.key.toUpperCase();
      if (k.length === 1 && 'UDLRFBMES'.includes(k)) {
        e.preventDefault();
        if (useCube.getState().solveStart) return;
        const m = moveForKey(k, e.shiftKey);
        if (m) useCube.getState().turn(m);
      }
    };
    // scrolling leaves puzzle mode (as do Escape, the close button and double-clicking the
    // background). The page itself doesn't move on that gesture: the rest of the swipe, including
    // trackpad momentum, is swallowed so it can't carry the page several sections forward.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // a tiny nudge, or a wheel tick right after turning the cube, isn't a request to leave
      if (Math.abs(e.deltaY) < 4 || performance.now() - live.cubeHitAt < 400) return;
      swallowWheelUntil = performance.now() + 900;
      exitCubeMode();
    };
    const onDbl = (e: MouseEvent) => {
      if ((e.target as HTMLElement)?.closest?.('.cube-hud')) return;
      if (performance.now() - live.cubeHitAt < 600) return;
      exitCubeMode();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('dblclick', onDbl);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('dblclick', onDbl);
    };
  }, [open]);

  // live solve clock
  useEffect(() => {
    if (!solveStart) return;
    let raf = 0;
    const tick = () => {
      setNow(performance.now());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [solveStart]);

  const s = useCube.getState();
  const solved = isSolved(cubies) && queue.length === 0;
  const clock = solveStart ? Math.max(0, (now - solveStart) / 1000) : solveTime;
  const showClock = !!solveStart || (solveTime > 0 && solved);

  return (
    <div className="cube-hud" data-open={open} role="region" aria-label="Cube controls" aria-hidden={!open}>
      <p className="meta cube-clock" aria-live="polite" data-show={showClock}>
        {showClock ? (
          <span>{clock.toFixed(2)}</span>
        ) : (
          ' '
        )}
      </p>
      <div className="btn-row">
        <button ref={first} className="btn primary" tabIndex={open ? 0 : -1} disabled={!!solveStart} onClick={() => s.scramble()}>
          Scramble
        </button>
        <button className="btn" tabIndex={open ? 0 : -1} disabled={solved || !!solveStart || queue.length > 0} onClick={() => s.solve()}>
          Make Andrew solve it
        </button>
      </div>
    </div>
  );
}
