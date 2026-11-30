'use client';

const query = '(prefers-reduced-motion: reduce)';

export function systemReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia(query).matches;
}

/** Motion is always full: the site ignores the reduced-motion setting by design. */
export function useReducedMotion() {
  return false;
}

export function isReducedMotion() {
  return false;
}
