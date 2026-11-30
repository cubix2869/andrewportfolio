'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import Loader from './Loader';
import Navigation from './Navigation';
import Celebrate from './Celebrate';
import CubeHud from './CubeHud';
import ProjectView from './ProjectView';
import ScrollDirector from '@/components/world/ScrollDirector';
import { live, useWorld, glStats } from '@/stores/worldStore';
import { usePrefs } from '@/stores/preferencesStore';
import { useDiscovery, SECRETS } from '@/stores/discoveryStore';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { midiForKey, releaseNote, triggerNote } from '@/lib/piano';
import { playChime, ensureAudio, startAmbient, setAmbientMotion, setPianoLevel } from '@/lib/audio';
import { STATION_IDS } from '@/lib/stations';
import { demoPlaying, stopDemo } from '@/lib/pianoDemo';

// The 3D world is client-only and loads after the readable page.
const WorldCanvas = dynamic(() => import('@/components/world/WorldCanvas'), { ssr: false });

function Toast() {
  const lastFound = useDiscovery((s) => s.lastFound);
  const found = useDiscovery((s) => s.found);
  const [msg, setMsg] = useState('');
  const [show, setShow] = useState(false);
  const prev = useRef(found.length);
  useEffect(() => {
    if (found.length > prev.current && lastFound) {
      setMsg(`${SECRETS[lastFound]}. ${found.length} of ${Object.keys(SECRETS).length} found.`);
      setShow(true);
      playChime(79);
      const t = setTimeout(() => setShow(false), 3200);
      prev.current = found.length;
      return () => clearTimeout(t);
    }
    prev.current = found.length;
  }, [found, lastFound]);
  useEffect(() => {
    const onCopy = (e: Event) => {
      setMsg((e as CustomEvent<string>).detail);
      setShow(true);
      setTimeout(() => setShow(false), 1800);
    };
    window.addEventListener('as-toast', onCopy);
    return () => window.removeEventListener('as-toast', onCopy);
  }, []);
  return (
    <div className="toast" data-show={show} role="status" aria-live="polite">
      {msg}
    </div>
  );
}

function InspectorPanel() {
  const on = useWorld((s) => s.inspector);
  const [, force] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => force((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [on]);
  if (!on) return null;
  return (
    <div className="sheet meta" data-open="true" style={{ top: 'auto', bottom: 16, left: 16, right: 'auto', width: 220, gap: 4 }} aria-live="off">
      <span>Geometry inspector</span>
      <span>{glStats.fps} fps</span>
      <span>{glStats.calls} draw calls</span>
      <span>{glStats.triangles.toLocaleString()} triangles</span>
      <span>{glStats.geometries} geometries</span>
      <span>station {live.station.toFixed(2)}</span>
      <span>Type “wire” again to close</span>
    </div>
  );
}

export default function SiteShell() {
  const plain = usePrefs((s) => s.plainView);
  const webgl = useWorld((s) => s.webgl);
  const reduced = useReducedMotion();

  useEffect(() => {
    document.documentElement.classList.toggle('plain', plain || webgl === 'failed');
  }, [plain, webgl]);
  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', reduced);
  }, [reduced]);

  // Sound is always on. Browsers block audio until the first gesture, so start it then.
  useEffect(() => {
    const unlock = () => {
      ensureAudio();
      startAmbient();
      off();
    };
    const off = () => {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
      window.removeEventListener('touchend', unlock, true);
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    window.addEventListener('touchend', unlock, true);
    const contact = STATION_IDS.indexOf('contact');
    const piano = STATION_IDS.indexOf('piano');
    let fading = false;
    const t = setInterval(() => {
      setAmbientMotion(live.velocity, 1 - Math.abs(live.station - contact) / 0.8);
      // the piano scene fades its excerpt out as you leave; this stops one that outlived it
      // (a fast scroll, or the 3D view being off)
      if (demoPlaying() && !fading && Math.abs(live.station - piano) > 0.75) {
        fading = true;
        setPianoLevel(0, 0.6);
        setTimeout(() => {
          stopDemo();
          setPianoLevel(1, 0.05);
          fading = false;
        }, 650);
      }
    }, 100);
    return () => {
      off();
      clearInterval(t);
    };
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      live.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      live.pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
    };
    let typed = '';
    const typing = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || (t as HTMLElement | null)?.isContentEditable;
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (useWorld.getState().mode === 'cube') return;
      // hidden developer command
      typed = (typed + e.key.toLowerCase()).slice(-4);
      if (typed === 'wire') {
        useWorld.getState().toggleInspector();
        useDiscovery.getState().discover('inspector');
        typed = '';
      }
      // piano keys work while you're at the piano
      if (Math.abs(live.station - STATION_IDS.indexOf('piano')) < 0.5 && !e.repeat) {
        const m = midiForKey(e.key);
        if (m) {
          e.preventDefault();
          triggerNote(m, true);
        }
      }
    };
    const onUp = (e: KeyboardEvent) => {
      const m = midiForKey(e.key);
      if (m) releaseNote(m);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  return (
    <>
      <Loader />
      <Navigation />
      <ProjectView />
      {!plain && <WorldCanvas />}
      <ScrollDirector />
      <CubeHud />
      <Celebrate />
      <Toast />
      <InspectorPanel />
    </>
  );
}
