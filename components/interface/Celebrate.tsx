'use client';

import { useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { useChess } from '@/stores/chessStore';
import { useRally } from '@/stores/rallyStore';
import { playChime } from '@/lib/audio';
import { useReducedMotion } from '@/hooks/useReducedMotion';

const COLOURS = ['#36F3D6', '#D9FA63', '#CA7CFF', '#FF6A00', '#F4F6F8', '#FFD000'];
const PIECES = 46;

/** A small burst of confetti and a short "You win" when the visitor beats Andrew at chess or badminton. */
export default function Celebrate() {
  const reduced = useReducedMotion();
  const [burst, setBurst] = useState(0);
  const winner = useRally((s) => s.winner);
  const fen = useChess((s) => s.fen);
  const seenFen = useRef(fen);
  // ignore positions restored from storage as the page loads
  const since = useRef(0);
  useEffect(() => {
    since.current = performance.now();
  }, []);

  useEffect(() => {
    if (winner === 'you') setBurst(Date.now());
  }, [winner]);

  useEffect(() => {
    if (fen === seenFen.current) return;
    seenFen.current = fen;
    if (performance.now() - since.current < 2000) return;
    try {
      const c = new Chess(fen);
      // checkmate with Black to move: the visitor (White) won
      if (c.isCheckmate() && c.turn() === 'b') setBurst(Date.now());
    } catch {
      /* ignore a bad position */
    }
  }, [fen]);

  useEffect(() => {
    if (!burst) return;
    playChime(72);
    const t = setTimeout(() => setBurst(0), 2600);
    return () => clearTimeout(t);
  }, [burst]);

  if (!burst) return null;
  return (
    <div className="celebrate" aria-live="polite" key={burst}>
      <p className="celebrate-text">You win</p>
      {!reduced &&
        Array.from({ length: PIECES }, (_, i) => {
          const a = (i / PIECES) * Math.PI * 2 + (i % 3) * 0.4;
          const d = 140 + ((i * 53) % 120);
          return (
            <i
              key={i}
              style={
                {
                  '--x': `${Math.cos(a) * d}px`,
                  '--y': `${Math.sin(a) * d * 0.7 - 60}px`,
                  '--r': `${(i * 97) % 360}deg`,
                  '--c': COLOURS[i % COLOURS.length],
                  animationDelay: `${(i % 5) * 18}ms`,
                } as React.CSSProperties
              }
            />
          );
        })}
    </div>
  );
}
