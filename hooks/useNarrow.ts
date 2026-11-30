'use client';
import { useSyncExternalStore } from 'react';

const query = '(max-width: 760px)';
function subscribe(cb: () => void) {
  const m = window.matchMedia(query);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
}
/** Portrait / phone composition. */
export function useNarrow() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}
