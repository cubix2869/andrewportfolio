'use client';

import { useEffect, useState } from 'react';

const FLAG = 'as-recovered';

/** Clears this site's saved state (cube, chess, preferences, exhibits, discoveries). */
function clearSaved() {
  for (const store of [() => window.localStorage, () => window.sessionStorage]) {
    try {
      const s = store();
      for (const k of Object.keys(s)) if (k.startsWith('as-') && k !== FLAG) s.removeItem(k);
    } catch {
      // storage can be blocked entirely (private modes, sandboxed frames): nothing to clear
    }
  }
}

/**
 * Shown when the page crashes. Saved state from an older version is the usual cause, so the first
 * time it clears that and reloads by itself; if the page still fails it shows the error so it can
 * be reported, with a button to try again.
 */
export function Recover({ error, reset }: { error: Error & { digest?: string }; reset?: () => void }) {
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    console.error(error);
    let tried = false;
    try {
      tried = window.sessionStorage.getItem(FLAG) === '1';
      if (!tried) window.sessionStorage.setItem(FLAG, '1');
    } catch {
      tried = true;
    }
    if (!tried) {
      clearSaved();
      window.location.reload();
      return;
    }
    setAuto(false);
  }, [error]);

  if (auto) return null;
  return (
    <div style={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', background: '#0B0E15', color: '#E7EDF5', fontFamily: 'system-ui, sans-serif', padding: 24 }}>
      <div style={{ maxWidth: 520, textAlign: 'center' }}>
        <p style={{ fontSize: 18, margin: '0 0 8px' }}>Something went wrong loading the scene.</p>
        <p style={{ fontSize: 13, opacity: 0.6, margin: '0 0 20px', wordBreak: 'break-word' }}>{error.message || 'Unknown error'}</p>
        <button
          type="button"
          onClick={() => {
            clearSaved();
            try {
              window.sessionStorage.removeItem(FLAG);
            } catch {}
            if (reset) reset();
            window.location.reload();
          }}
          style={{ background: '#25D99B', color: '#04110c', border: 0, borderRadius: 8, padding: '10px 18px', fontSize: 14, cursor: 'pointer' }}
        >
          Try again
        </button>
      </div>
    </div>
  );
}
