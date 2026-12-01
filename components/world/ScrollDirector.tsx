'use client';

import { useEffect } from 'react';
import { live, useWorld } from '@/stores/worldStore';
import { sections, type SectionId } from '@/lib/content';
import { isReducedMotion } from '@/hooks/useReducedMotion';

interface Anchor {
  start: number;
  end: number;
  section: SectionId;
  id: string;
}

let anchors: Anchor[] = [];

function measure() {
  const vh = window.innerHeight;
  const stops = Array.from(document.querySelectorAll<HTMLElement>('[data-station]'));
  anchors = stops.map((el) => {
    const r = el.getBoundingClientRect();
    const top = r.top + window.scrollY;
    const center = top + r.height / 2 - vh / 2;
    // hold the camera still while the stop's text is comfortably on screen
    const half = Math.max(vh * 0.16, (r.height - vh) / 2 + vh * 0.1);
    const section = (el.closest('[data-section]') as HTMLElement | null)?.dataset.section as SectionId;
    return { start: center - half, end: center + half, section, id: el.id };
  });
}

const smoother = (x: number) => x * x * x * (x * (x * 6 - 15) + 10);

function stationFor(y: number) {
  if (!anchors.length) return 0;
  if (y <= anchors[0].end) return 0;
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    if (y >= a.start && y <= a.end) return i;
    if (y > a.end && y < b.start) return i + smoother((y - a.end) / Math.max(1, b.start - a.end));
  }
  return anchors.length - 1;
}

/** Scroll target that rests the camera at a stop (or the first stop of a section). */
export function scrollTargetFor(id: string): number | null {
  measure();
  const idx = anchors.findIndex((a) => a.id === id || (a.section === id && anchors.find((b) => b.section === id) === a));
  if (idx >= 0) {
    const a = anchors[idx];
    return Math.max(0, (a.start + a.end) / 2);
  }
  const el = document.getElementById(id);
  return el ? el.getBoundingClientRect().top + window.scrollY - 56 : null;
}

export function goTo(id: string, opts: { push?: boolean; instant?: boolean } = {}) {
  const y = scrollTargetFor(id);
  if (y === null) return;
  // picking a destination from the menu or map while solving the cube leaves the puzzle first,
  // otherwise the camera stayed locked on the cube while the page scrolled underneath
  if (useWorld.getState().mode === 'cube') useWorld.getState().setMode('explore');
  const instant = opts.instant || isReducedMotion() || document.documentElement.classList.contains('plain');
  if (document.documentElement.classList.contains('plain')) {
    document.getElementById(id)?.scrollIntoView({ block: 'start' });
  } else {
    window.scrollTo({ top: y, behavior: instant ? 'auto' : 'smooth' });
  }
  const hash = id === 'home' ? ' ' : `#${id}`;
  if (opts.push !== false) history.pushState(null, '', hash === ' ' ? location.pathname : hash);
  if (instant) live.station = stationFor(y);
}

/**
 * Maps native scroll onto the camera path. No scroll hijacking: the page scrolls
 * normally and the camera follows. Also keeps the URL hash and active section in sync.
 */
export default function ScrollDirector() {
  useEffect(() => {
    measure();
    let lastY = window.scrollY;
    let lastT = performance.now();
    let raf = 0;
    let rawVel = 0;

    const tick = () => {
      const now = performance.now();
      const y = window.scrollY;
      const dt = Math.max(1, now - lastT) / 1000;
      const vh = window.innerHeight;
      const v = Math.abs(y - lastY) / vh / dt; // viewport heights per second
      rawVel = rawVel * 0.85 + Math.min(1, v / 3) * 0.15;
      live.velocity = rawVel;
      lastY = y;
      lastT = now;
      live.station = stationFor(y);
      const idx = Math.round(live.station);
      const sec = anchors[idx]?.section;
      if (sec && sec !== useWorld.getState().section) useWorld.getState().setSection(sec);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    const ro = new ResizeObserver(() => measure());
    ro.observe(document.body);
    window.addEventListener('resize', measure);

    // deep link on load
    const initial = decodeURIComponent(location.hash.slice(1));
    if (initial && document.getElementById(initial)) {
      requestAnimationFrame(() => goTo(initial, { push: false, instant: true }));
    }
    const onPop = () => {
      const id = decodeURIComponent(location.hash.slice(1)) || 'home';
      goTo(id, { push: false });
    };
    window.addEventListener('popstate', onPop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('popstate', onPop);
    };
  }, []);

  return null;
}

export const sectionIds = sections.map((s) => s.id);
