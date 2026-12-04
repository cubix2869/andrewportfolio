'use client';

import { useEffect, useRef, useState } from 'react';
import { sections, person } from '@/lib/content';
import { useWorld } from '@/stores/worldStore';
import { usePrefs } from '@/stores/preferencesStore';
import { useDiscovery, SECRETS, type SecretId } from '@/stores/discoveryStore';
import { useCube } from '@/stores/cubeStore';
import { useChess } from '@/stores/chessStore';
import { useExhibits } from '@/stores/exhibitStore';
import { goTo } from '@/components/world/ScrollDirector';
import { STATION_IDS } from '@/lib/stations';
import { live } from '@/stores/worldStore';

const MAP_NODES: { id: string; label: string; section: string }[] = [
  { id: 'home', label: 'Arrival', section: 'home' },
  { id: 'about', label: 'Introduction', section: 'about' },
  { id: 'work-lab', label: 'Lab', section: 'work' },
  { id: 'chess', label: 'Playground', section: 'playground' },
  { id: 'awards-hall', label: 'Awards', section: 'awards' },
  { id: 'experience-archive', label: 'Archive', section: 'experience' },
  { id: 'contact', label: 'Contact', section: 'contact' },
];

function Mark() {
  return (
    <svg viewBox="0 0 22 22" aria-hidden="true">
      {[0, 1, 2].map((r) =>
        [0, 1, 2].map((c) => (
          <rect key={`${r}${c}`} x={c * 7.5} y={r * 7.5} width="6.5" height="6.5" rx="1.2" fill={r === 1 && c === 1 ? '#36F3D6' : '#8E9AAA'} opacity={r === 1 && c === 1 ? 1 : 0.7} />
        )),
      )}
    </svg>
  );
}

function SpatialMap({ onPick }: { onPick: () => void }) {
  const [pos, setPos] = useState(0);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      setPos(live.station);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const W = 320;
  const stationX = (s: number) => 16 + (s / (STATION_IDS.length - 1)) * (W - 32);
  return (
    <div className="map">
      <svg viewBox={`0 0 ${W} 150`} role="group" aria-label="Map of the spaces">
        {/* corridor */}
        <line x1="16" y1="40" x2={W - 16} y2="40" stroke="#8E9AAA" strokeOpacity="0.4" strokeWidth="6" strokeLinecap="round" />
        <line x1="16" y1="40" x2={stationX(pos)} y2="40" stroke="#36F3D6" strokeWidth="2" />
        {MAP_NODES.map((n, i) => {
          const s = STATION_IDS.indexOf(n.id as (typeof STATION_IDS)[number]);
          const x = stationX(s);
          const below = i % 2 === 1;
          return (
            <g key={n.id}>
              <a
                href={`#${n.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  onPick();
                  goTo(n.id);
                }}
              >
                <rect x={x - 7} y={33} width="14" height="14" rx="2" fill="#151C2B" stroke={Math.round(pos) === s ? '#36F3D6' : '#8E9AAA'} />
                <line x1={x} y1={below ? 47 : 33} x2={x} y2={below ? 74 : 18} stroke="#8E9AAA" strokeOpacity="0.5" />
                <text x={x} y={below ? 88 : 12} fill="#E8EDF5" fontSize="10" textAnchor={i === 0 ? 'start' : i === MAP_NODES.length - 1 ? 'end' : 'middle'}>
                  {n.label}
                </text>
              </a>
            </g>
          );
        })}
        <circle cx={stationX(pos)} cy="40" r="3.5" fill="#D9FA63" />
      </svg>
    </div>
  );
}

export default function Navigation() {
  const section = useWorld((s) => s.section);
  const [sheet, setSheet] = useState<'none' | 'map' | 'settings'>('none');
  const prefs = usePrefs();
  const allFound = useDiscovery((s) => s.found);
  // ignore secrets saved by an older version that no longer exist
  const found = allFound.filter((k) => k in SECRETS);
  const ref = useRef<HTMLDivElement>(null);
  const links = useRef<HTMLUListElement>(null);

  // on a phone the section links are a swipeable row: keep the current one in view
  useEffect(() => {
    const row = links.current;
    const a = row?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!row || !a || row.scrollWidth <= row.clientWidth) return;
    row.scrollTo({ left: a.offsetLeft - (row.clientWidth - a.offsetWidth) / 2, behavior: 'smooth' });
  }, [section]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSheet('none');
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setSheet('none');
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onClick);
    };
  }, []);

  const resetAll = () => {
    useCube.getState().reset();
    useChess.getState().reset();
    useExhibits.getState().reset();
    useDiscovery.getState().reset();
    setSheet('none');
  };

  return (
    <div ref={ref}>
      <a className="skip" href="#content">
        Skip to content
      </a>
      <nav className="nav" aria-label="Main">
        <a
          className="mark"
          href="#home"
          onClick={(e) => {
            e.preventDefault();
            goTo('home');
          }}
        >
          <Mark />
          <span>{person.name}</span>
        </a>
        <div className="nav-tools">
          <ul className="nav-links" ref={links}>
            {sections
              .filter((s) => s.id !== 'home')
              .map((s) => (
                <li key={s.id} className={s.id === 'experience' ? 'wide' : undefined}>
                  <a
                    href={`#${s.id}`}
                    aria-current={section === s.id ? 'true' : undefined}
                    onClick={(e) => {
                      e.preventDefault();
                      goTo(s.id);
                    }}
                  >
                    {s.label}
                  </a>
                </li>
              ))}
          </ul>
          {found.length > 0 && (
            <span className="found" title="Secrets found" aria-label={`${found.length} of ${Object.keys(SECRETS).length} secrets found`}>
              {found.length}/{Object.keys(SECRETS).length}
            </span>
          )}
          <button className="nav-tool" aria-expanded={sheet === 'map'} aria-controls="map-sheet" onClick={() => setSheet(sheet === 'map' ? 'none' : 'map')} aria-label="Map">
            <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4">
              <path d="M2 4.5 6.5 3l5 1.5L16 3v10.5L11.5 15l-5-1.5L2 15z" />
              <path d="M6.5 3v10.5M11.5 4.5V15" />
            </svg>
          </button>
          <button className="nav-tool" aria-expanded={sheet === 'settings'} aria-controls="settings-sheet" onClick={() => setSheet(sheet === 'settings' ? 'none' : 'settings')} aria-label="Settings">
            <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4">
              <path d="M3 5h12M3 9h12M3 13h12" />
              <circle cx="6" cy="5" r="1.6" fill="#0B0E15" />
              <circle cx="12" cy="9" r="1.6" fill="#0B0E15" />
              <circle cx="8" cy="13" r="1.6" fill="#0B0E15" />
            </svg>
          </button>
        </div>
      </nav>

      <div id="map-sheet" className="sheet" data-open={sheet === 'map'} role="dialog" aria-label="Map">
        <h2>Map</h2>
        {sheet === 'map' && <SpatialMap onPick={() => setSheet('none')} />}
        <ul className="sr-only">
          {MAP_NODES.map((n) => (
            <li key={n.id}>
              <a href={`#${n.id}`}>{n.label}</a>
            </li>
          ))}
        </ul>
      </div>

      <div id="settings-sheet" className="sheet" data-open={sheet === 'settings'} role="dialog" aria-label="Settings">
        <div className="setting">
          <span>View</span>
          <div className="seg">
            <button aria-pressed={!prefs.plainView} onClick={() => prefs.setPlainView(false)}>
              3D world
            </button>
            <button aria-pressed={prefs.plainView} onClick={() => prefs.setPlainView(true)}>
              Plain page
            </button>
          </div>
        </div>
        {found.length > 0 && (
          <div className="setting">
            <span>Found</span>
            <ul className="note" style={{ margin: 0, paddingLeft: '1.1em' }}>
              {(Object.keys(SECRETS) as SecretId[]).map((k) => (
                <li key={k}>{found.includes(k) ? SECRETS[k] : 'Not yet'}</li>
              ))}
            </ul>
          </div>
        )}
        <button className="btn" onClick={resetAll}>
          Reset the experience
        </button>
      </div>
    </div>
  );
}
