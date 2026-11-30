'use client';

import { useEffect, useState } from 'react';
import { useWorld } from '@/stores/worldStore';

/**
 * Loading state that tracks real readiness, not a timer:
 *   1 page hydrated → 2 WebGL context created → 3 scene compiled → 4 first frame drawn.
 * The SVG cube assembles one stage at a time; the 3D cube then finishes assembling itself.
 * Without WebGL the loader steps aside as soon as the page is interactive.
 */
const LABELS = ['', 'Starting', 'Building the scene', 'Compiling materials', 'Ready'];

export default function Loader() {
  const ready = useWorld((s) => s.ready);
  const webgl = useWorld((s) => s.webgl);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

  const stage = !hydrated ? 0 : ready.frame ? 4 : ready.scene ? 3 : ready.canvas ? 2 : 1;
  const done = (hydrated && webgl === 'failed') || stage === 4;
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setGone(true), 700);
    return () => clearTimeout(t);
  }, [done]);
  // safety valve: never hold the page for more than 12s
  useEffect(() => {
    const t = setTimeout(() => setGone(true), 12000);
    return () => clearTimeout(t);
  }, []);
  if (gone) return null;

  // isometric cube: 3 visible faces, 9 stickers each
  const top = 'M66 14 L118 44 L66 74 L14 44 Z';
  const left = 'M14 44 L66 74 L66 132 L14 102 Z';
  const right = 'M118 44 L66 74 L66 132 L118 102 Z';
  const stickers: string[] = [];
  const quad = (o: number[], u: number[], v: number[], color: string) => {
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) {
        const p = (a: number, b: number) => [o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b];
        const g = 0.08;
        const pts = [p(i + g, j + g), p(i + 1 - g, j + g), p(i + 1 - g, j + 1 - g), p(i + g, j + 1 - g)];
        stickers.push(`<path class="sticker" style="transition-delay:${(i + j) * 30}ms" fill="${color}" d="M${pts.map((q) => q.join(' ')).join(' L')} Z"/>`);
      }
  };
  quad([66, 14], [52 / 3, 30 / 3], [-52 / 3, 30 / 3], '#F4F6F8');
  quad([14, 44], [52 / 3, 30 / 3], [0, 58 / 3], '#00A651');
  quad([66, 74], [52 / 3, -30 / 3], [0, 58 / 3], '#D7263D');

  return (
    <div className="loader" data-stage={stage} data-done={done} role="status" aria-live="polite">
      <div className="loader-inner">
        <svg viewBox="0 0 132 146" aria-hidden="true">
          <g className="face" fill="#151C2B">
            <path d={top} />
            <path d={left} />
            <path d={right} />
          </g>
          <g dangerouslySetInnerHTML={{ __html: stickers.join('') }} />
          <path className="edge s1" d={top} />
          <path className="edge s1" d={left} />
          <path className="edge" d={right} />
        </svg>
        <p>{LABELS[stage] || ' '}</p>
      </div>
    </div>
  );
}
