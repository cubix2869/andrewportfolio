'use client';

import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { projects } from '@/lib/content';
import ProjectBody from './ProjectBody';

/** Which project is open over the world. The page underneath never scrolls, so closing lands exactly where you were. */
export const useProjectView = create<{ slug: string | null; open: (s: string) => void; close: () => void }>((set) => ({
  slug: null,
  open: (slug) => set({ slug }),
  close: () => {
    quietUntil = performance.now() + 900;
    set({ slug: null });
  },
}));

/** A scroll gesture that closes the view keeps coasting: swallow it so you land exactly where you were. */
let quietUntil = 0;
if (typeof window !== 'undefined') {
  window.addEventListener(
    'wheel',
    (e) => {
      const open = useProjectView.getState().slug !== null;
      const inside = (e.target as Element | null)?.closest?.('.project-view-scroll');
      const now = performance.now();
      if (open && !inside) e.preventDefault();
      else if (!open && now < quietUntil) {
        e.preventDefault();
        quietUntil = Math.max(quietUntil, now + 200); // keep swallowing while the momentum lasts
      }
    },
    { passive: false },
  );
}

const OUT_MS = 220;

export default function ProjectView() {
  const slug = useProjectView((s) => s.slug);
  const close = useProjectView((s) => s.close);
  const [shown, setShown] = useState<string | null>(null);
  const [phase, setPhase] = useState<'in' | 'out'>('in');
  const scroller = useRef<HTMLDivElement>(null);
  const pull = useRef(0);
  const touch = useRef(0);

  // mount, then animate out before unmounting
  useEffect(() => {
    if (slug) {
      setShown(slug);
      setPhase('in');
      return;
    }
    if (!shown) return;
    setPhase('out');
    const t = setTimeout(() => setShown(null), OUT_MS);
    return () => clearTimeout(t);
  }, [slug, shown]);

  // freeze the page scroll (and so the camera) while a project is open
  useEffect(() => {
    if (!shown) return;
    const html = document.documentElement;
    const prev = html.style.overflow;
    const y = window.scrollY;
    html.style.overflow = 'hidden';
    pull.current = 0;
    scroller.current?.scrollTo(0, 0);
    scroller.current?.focus({ preventScroll: true });
    return () => {
      html.style.overflow = prev;
      window.scrollTo(0, y);
    };
  }, [shown]);

  // ways back out: Escape, any nav link, pinch / ctrl-zoom out, or scrolling up past the top
  useEffect(() => {
    if (!slug) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    const onNav = (e: PointerEvent) => {
      if ((e.target as Element | null)?.closest?.('.nav a')) close();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onNav, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onNav, true);
    };
  }, [slug, close]);

  if (!shown) return null;
  const p = projects.find((x) => x.slug === shown);
  if (!p) return null;

  const onWheel = (e: React.WheelEvent) => {
    const el = scroller.current;
    if (!el || !slug) return;
    if (e.ctrlKey && e.deltaY > 0) {
      close();
      return;
    }
    if (el.scrollTop <= 0 && e.deltaY < 0) {
      pull.current += -e.deltaY;
      if (pull.current > 140) close();
    } else if (e.deltaY > 0) pull.current = 0;
  };
  return (
    <div className="project-view" data-phase={phase} role="dialog" aria-modal="true" aria-labelledby="pv-title">
      <div className="project-view-scrim" onClick={close} />
      <div
        ref={scroller}
        className="project-view-scroll"
        tabIndex={-1}
        onWheel={onWheel}
        onClick={(e) => e.target === e.currentTarget && close()}
        onTouchStart={(e) => (touch.current = e.touches[0].clientY)}
        onTouchMove={(e) => {
          const el = scroller.current;
          if (el && el.scrollTop <= 0 && e.touches[0].clientY - touch.current > 110) close();
        }}
      >
        <article className="project-view-card">
          <button className="project-back" onClick={close} aria-label="Back to Technical work">
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Technical work
          </button>
          <ProjectBody p={p} headingId="pv-title" />
        </article>
      </div>
    </div>
  );
}
