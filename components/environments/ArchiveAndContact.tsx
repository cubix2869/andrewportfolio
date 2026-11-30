'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import Hall from '@/components/world/Hall';
import LiquidMetal from '@/components/objects/LiquidMetal';
import { HangingMedal, MedalPodium } from './Medals';
import { FOCUS } from '@/lib/cameraPaths';
import { mats } from '@/lib/materials';
import { experience, awards } from '@/lib/content';
import { useExhibits } from '@/stores/exhibitStore';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { playClick, setGrind } from '@/lib/audio';

/** Logos on the slats: the organisation's own mark, or the project built there. */
const LOGOS: Record<string, string> = {
  uoft: './logos/uoft.webp',
  htn: './logos/japlan.webp',
  htv: './logos/rupert.webp',
  sne: './logos/uoft.webp',
  shad: './logos/shad.webp',
  sedulous: './logos/sedulous.webp',
};
/** Logos drawn light-on-dark sit on a dark card instead of a light one. */
const DARK_CARD = new Set(['sedulous']);

/** One slat: the logo on a light card, the title beneath it. Nothing else. */
function slatTexture(id: string, title: string) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 640;
  const g = c.getContext('2d')!;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const draw = (img?: HTMLImageElement) => {
    g.clearRect(0, 0, 256, 640);
    g.fillStyle = '#0f141f';
    g.fillRect(0, 0, 256, 640);
    g.strokeStyle = 'rgba(54,243,214,0.3)';
    g.lineWidth = 2;
    g.strokeRect(10, 10, 236, 620);
    if (img) {
      // light rounded card so dark and coloured marks both read
      const cw = 212;
      const ch = 170;
      const cx = 22;
      const cy = 130;
      g.fillStyle = DARK_CARD.has(id) ? '#000000' : '#f4f6f9';
      g.beginPath();
      g.roundRect(cx, cy, cw, ch, 18);
      g.fill();
      if (DARK_CARD.has(id)) {
        g.strokeStyle = 'rgba(255,255,255,0.18)';
        g.lineWidth = 2;
        g.stroke();
      }
      const s = Math.min((cw - 28) / img.width, (ch - 28) / img.height);
      const w = img.width * s;
      const h = img.height * s;
      g.save();
      g.beginPath();
      g.roundRect(cx, cy, cw, ch, 18);
      g.clip();
      g.drawImage(img, cx + (cw - w) / 2, cy + (ch - h) / 2, w, h);
      g.restore();
    }
    g.fillStyle = '#e8edf5';
    g.textAlign = 'center';
    const font = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
    g.font = img ? `600 27px ${font}` : `600 40px ${font}`;
    const words = title.split(' ');
    const lines: string[] = [];
    let line = '';
    for (const w of words) {
      const tt = line ? `${line} ${w}` : w;
      if (g.measureText(tt).width > 212 && line) {
        lines.push(line);
        line = w;
      } else line = tt;
    }
    lines.push(line);
    const y0 = img ? 368 : 320 - ((lines.length - 1) * 46) / 2;
    lines.forEach((l, i) => g.fillText(l, 128, y0 + i * (img ? 34 : 46)));
    t.needsUpdate = true;
  };
  draw();
  const src = LOGOS[id];
  if (src) {
    const img = new Image();
    img.onload = () => draw(img);
    img.src = src;
  }
  return t;
}

/**
 * Archive drum: one slat per entry, each with its icon. Drag sideways to spin it (it keeps
 * a little momentum and settles on the nearest entry); clicking a slat brings it to the front.
 */
/** Inner glow colours of the experience drum, one per slat step, cycling as it turns. */
const GLOW = ['#5CF2C0', '#36D6F3', '#4F7BFF', '#9A6BFF', '#E06BFF'].map((c) => new THREE.Color(c));

function ArchiveDrum() {
  const [x, y, z] = FOCUS['experience-archive'];
  const drum = useRef<THREE.Group>(null);
  const slats = useRef<(THREE.Group | null)[]>([]);
  const reduced = useReducedMotion();
  const n = experience.length;
  const R = 1.25;
  const step = (Math.PI * 2) / n;
  const textures = useMemo(() => experience.map((e) => slatTexture(e.id, e.title)), []);
  const spin = useRef({ dragging: false, free: false, lastX: 0, lastT: 0, startX: 0, vel: 0, moved: false });

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const s = spin.current;
      if (!s.dragging || !drum.current) return;
      const dx = e.clientX - s.lastX;
      const now = performance.now();
      if (Math.abs(e.clientX - s.startX) > 4) s.moved = true;
      // one full turn for a little over a screen width of drag
      const d = (dx / window.innerWidth) * Math.PI * 1.6;
      drum.current.rotation.y += d;
      s.vel = s.vel * 0.6 + (d / Math.max(1, now - s.lastT)) * 1000 * 0.4;
      s.lastX = e.clientX;
      s.lastT = now;
    };
    const up = () => {
      const s = spin.current;
      if (!s.dragging) return;
      s.dragging = false;
      document.body.style.cursor = '';
      if (s.moved) s.free = true;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);

  const grindLevel = useRef(0);
  useEffect(() => () => setGrind(0), []);
  const backGlow = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(32, 64, 0, 32, 64, 64);
    // white: the colour comes from the material, which shifts as the drum turns
    r.addColorStop(0, 'rgba(255,255,255,0.8)');
    r.addColorStop(0.45, 'rgba(255,255,255,0.3)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 128);
    return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  }, []);
  // a thin fog hanging over the drum, lit the same colour as the drum's glow
  const fogMat = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    // a few overlapping soft blobs, so each puff is uneven like real mist
    for (let k = 0; k < 7; k++) {
      const x = 40 + Math.random() * 48;
      const y = 44 + Math.random() * 40;
      const r = 26 + Math.random() * 26;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.32)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 128, 128);
    }
    return new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.15, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  }, []);
  const fog = useRef<(THREE.Sprite | null)[]>([]);
  const puffs = useMemo(
    () =>
      Array.from({ length: 11 }, (_, i) => ({
        a: (i / 11) * Math.PI * 2 + Math.random() * 0.4,
        r: 0.6 + Math.random() * 1.3,
        y: 0.7 + Math.random() * 1.0,
        s: 1.3 + Math.random() * 1.1,
        v: (0.05 + Math.random() * 0.06) * (i % 2 ? 1 : -1),
        ph: Math.random() * 6,
      })),
    [],
  );
  const lastY = useRef(0);
  const innerGlow = useRef<THREE.MeshBasicMaterial>(null);
  const innerLight = useRef<THREE.PointLight>(null);
  const glowCol = useMemo(() => new THREE.Color(), []);
  useFrame((_, dt) => {
    const s = spin.current;
    const d = drum.current;
    if (!d) return;
    // a heavy stone drum: it grinds while it turns, louder the faster it goes
    const speed = Math.abs(d.rotation.y - lastY.current) / Math.max(dt, 1e-3);
    grindLevel.current += (speed - grindLevel.current) * (1 - Math.exp(-dt * 10));
    setGrind(grindLevel.current);
    lastY.current = d.rotation.y;
    // the inner light drifts through green, cyan, blue, violet and magenta as the drum turns
    const u = ((((-d.rotation.y / step) % GLOW.length) + GLOW.length) % GLOW.length);
    const i0 = Math.floor(u);
    const f = u - i0;
    const fs = f * f * (3 - 2 * f);
    glowCol.copy(GLOW[i0]).lerp(GLOW[(i0 + 1) % GLOW.length], fs);
    backGlow.color.copy(glowCol);
    innerGlow.current?.color.copy(glowCol);
    innerLight.current?.color.copy(glowCol);
    fogMat.color.copy(glowCol);
    const ft = performance.now() / 1000;
    puffs.forEach((p, i) => {
      const sp = fog.current[i];
      if (!sp) return;
      const a = p.a + (reduced ? 0 : ft * p.v);
      sp.position.set(Math.cos(a) * p.r, p.y + (reduced ? 0 : Math.sin(ft * 0.3 + p.ph) * 0.08), Math.sin(a) * p.r);
    });
    if (s.free) {
      // momentum after a flick, then settle on whichever entry is facing you
      d.rotation.y += s.vel * dt;
      s.vel *= Math.exp(-dt * 3.2);
      if (Math.abs(s.vel) < 0.35) {
        s.free = false;
        const idx = (((Math.round(-d.rotation.y / step) % n) + n) % n) as number;
        useExhibits.getState().set({ archiveIndex: idx });
      }
    }
    const idx = useExhibits.getState().archiveIndex;
    if (!s.dragging && !s.free) {
      // shortest rotation to bring slat idx to the front
      const goal = -idx * step;
      let diff = goal - d.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      d.rotation.y += diff * (1 - Math.exp(-dt * (reduced ? 30 : 5)));
    }
    slats.current.forEach((sl, i) => {
      if (!sl) return;
      const out = i === idx && !s.dragging && !s.free ? 0.25 : 0;
      sl.position.z += (R + out - sl.position.z) * (1 - Math.exp(-dt * 6));
    });
  });

  return (
    <group position={[x + 0.95, y - 0.3, z - 1.6]} scale={0.95}>
      <mesh position={[0, -1.55, 0]} material={mats().obsidian}>
        <cylinderGeometry args={[1.9, 2, 0.12, 64]} />
      </mesh>
      <mesh material={mats().titanium} position={[0, 0, 0]}>
        <cylinderGeometry args={[0.12, 0.12, 3.2, 16]} />
      </mesh>
      {/* a soft lantern glow inside the drum, behind the slats */}
      <mesh>
        <cylinderGeometry args={[0.5, 0.5, 2.6, 32, 1, true]} />
        <meshBasicMaterial ref={innerGlow} color="#9ff7d8" transparent opacity={0.16} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      {puffs.map((p, i) => (
        <sprite key={i} ref={(el) => void (fog.current[i] = el)} material={fogMat} scale={[p.s * 1.6, p.s, 1]} raycast={() => null} />
      ))}
      <pointLight ref={innerLight} position={[0, 0.3, 0]} intensity={14} distance={3.2} color="#bff9a0" />
      <group ref={drum}>
        {experience.map((e, i) => {
          const a = i * step;
          return (
            <group key={e.id} rotation={[0, a, 0]}>
              <group
                ref={(el) => void (slats.current[i] = el)}
                position={[0, 0, R]}
                onPointerDown={(ev) => {
                  ev.stopPropagation();
                  const s = spin.current;
                  s.dragging = true;
                  s.free = false;
                  s.moved = false;
                  s.vel = 0;
                  s.startX = s.lastX = ev.clientX;
                  s.lastT = performance.now();
                  document.body.style.cursor = 'grabbing';
                }}
                onClick={(ev) => {
                  ev.stopPropagation();
                  if (spin.current.moved) return;
                  useExhibits.getState().set({ archiveIndex: i });
                  playClick(1.2, 0.08);
                }}
                onPointerOver={() => !spin.current.dragging && (document.body.style.cursor = 'grab')}
                onPointerOut={() => !spin.current.dragging && (document.body.style.cursor = '')}
              >
                {/* a solid block, not a banner */}
                <RoundedBox args={[1.05, 2.6, 0.24]} radius={0.035} smoothness={3} material={mats().darkMetal} />
                {/* light spilling from inside the drum onto the back of each slat */}
                <mesh position={[0, 0, -0.13]} rotation={[0, Math.PI, 0]} material={backGlow}>
                  <planeGeometry args={[1.5, 3.1]} />
                </mesh>
                {/* the face: icon, title and where */}
                <mesh position={[0, 0, 0.122]}>
                  <planeGeometry args={[0.98, 2.45]} />
                  <meshStandardMaterial map={textures[i]} emissiveMap={textures[i]} emissive="#ffffff" emissiveIntensity={0.55} roughness={0.5} metalness={0.2} />
                </mesh>
              </group>
            </group>
          );
        })}
      </group>
    </group>
  );
}

/** Awards hall: one medal per verified award, hanging from a peg on its ribbon. */
// the scholarship takes the top step; the rest step down either side
const ORDER = ['basef', 'principals-trophy', 'hillier', 'lichess', 'cwossa'];
const medals = awards.filter((a) => a.medal).sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
const SPACING = 1.0;
const TOPS = medals.map((_, i) => -0.56 - Math.abs(i - (medals.length - 1) / 2) * 0.16);

function AwardsHall() {
  const [x, y, z] = FOCUS['awards-hall'];
  return (
    <group position={[x + 0.6, y - 0.1, z - 0.8]} scale={0.66}>
      <MedalPodium count={medals.length} spacing={SPACING} tops={TOPS} />
      {medals.map((a, i) => (
        <HangingMedal key={a.id} index={i} count={medals.length} kind={a.medal!} baseY={TOPS[i]} spacing={SPACING} />
      ))}
      <pointLight position={[0, 2.2, 1.6]} intensity={18} distance={7} color="#ffffff" />
      {/* key light from above-left so the podium reads as solid, shaded stone */}
      <pointLight position={[-2.6, 2.6, 2.4]} intensity={16} distance={9} decay={1.6} color="#fff4e6" />
    </group>
  );
}

export default function ArchiveAndContact() {
  const [cx, cy, cz] = FOCUS.contact;
  return (
    <group>
      <Hall from={-178} to={-212} accent="#D9FA63" width={13} height={7} wall="#121620" />
      <pointLight position={[2, 3, -188]} intensity={26} distance={16} color="#e8edf5" />
      <pointLight position={[2, 3, -202]} intensity={30} distance={16} color="#e8edf5" />
      <AwardsHall />
      <ArchiveDrum />
      {/* contact chamber: open, dark, one object */}
      <mesh position={[0, -1.6, cz]} rotation={[-Math.PI / 2, 0, 0]} material={mats().graphite}>
        <circleGeometry args={[12, 64]} />
      </mesh>
      <mesh position={[0, -1.59, cz]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[2.4, 2.43, 128]} />
        <meshBasicMaterial color="#36F3D6" toneMapped={false} />
      </mesh>
      <pointLight position={[3, 3, cz + 4]} intensity={40} distance={16} color="#e8edf5" />
      <pointLight position={[-3, 0, cz - 2]} intensity={20} distance={12} color="#36F3D6" />
      <LiquidMetal position={[cx + 0.3, cy + 0.15, cz]} radius={1.0} />
      {/* pink light on the sculpture itself, like the cyan and blue reflections (no halo) */}
      <pointLight position={[cx + 0.6, cy + 1.6, cz + 0.6]} intensity={20} distance={4.5} color="#ff5fb8" />
    </group>
  );
}
