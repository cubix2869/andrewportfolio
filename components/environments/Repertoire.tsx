'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { FOCUS, STATION_IDS } from '@/lib/cameraPaths';
import { setPianoLevel } from '@/lib/audio';
import { live } from '@/stores/worldStore';
import { REPERTOIRE, excerptFor, onDemoChange, playDemo, splitPiece, stopDemo } from '@/lib/pianoDemo';
import { onNote } from '@/lib/piano';
import { useReducedMotion } from '@/hooks/useReducedMotion';


// a clean, glassy palette: clear panes, white type, ice-blue light
const ICE = new THREE.Color('#e6f4ff');
const SKY = new THREE.Color('#8cc9ff');
const PW = 1.0;
const PH = 0.34;
const PIANO_STATION = STATION_IDS.indexOf('piano');
// the belt circles the visitor's viewpoint at the piano stop, a little above eye level
const RING_R = 3.7;
const RING_UP = 0.0;
const ROW_GAP = 0.44;
const SPEED = 0.07; // radians per second

const ease = (cur: number, to: number, k: number, dt: number) => cur + (to - cur) * (1 - Math.exp(-k * dt));

function fonts() {
  const body = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
  const mono = getComputedStyle(document.documentElement).getPropertyValue('--font-geist-mono').trim();
  return { sans: body, mono: mono ? `${mono}, ui-monospace, monospace` : 'ui-monospace, monospace' };
}

/** Title in white, composer and catalogue in small grey capitals; the header card says REPERTOIRE. */
function plateTexture(piece: string | null) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = Math.round((1024 * PH) / PW);
  const g = c.getContext('2d')! as CanvasRenderingContext2D & { letterSpacing?: string };
  const { sans, mono } = fonts();
  const pad = 60;
  // hairline frame and a faint top sheen, like the edge of a glass pane
  const sheen = g.createLinearGradient(0, 0, 0, c.height);
  sheen.addColorStop(0, 'rgba(255,255,255,0.10)');
  sheen.addColorStop(0.45, 'rgba(255,255,255,0.02)');
  sheen.addColorStop(1, 'rgba(255,255,255,0.05)');
  g.fillStyle = sheen;
  g.beginPath();
  g.roundRect(3, 3, c.width - 6, c.height - 6, 26);
  g.fill();
  g.strokeStyle = 'rgba(235,245,255,0.55)';
  g.lineWidth = 3;
  g.stroke();
  if (!piece) {
    g.fillStyle = '#ffffff';
    g.font = `600 70px ${mono}`;
    g.letterSpacing = '20px';
    g.textBaseline = 'middle';
    g.fillText('REPERTOIRE', pad, c.height / 2);
  } else {
    const { composer, title } = splitPiece(piece);
    const cut = title.indexOf(', ');
    const name = (cut < 0 ? title : title.slice(0, cut)).replace(/ in [A-G](-flat|-sharp)? (major|minor)/, '');
    const cat = cut < 0 ? '' : title.slice(cut + 2);
    g.letterSpacing = '-1px';
    g.fillStyle = '#ffffff';
    let size = 72;
    g.font = `500 ${size}px ${sans}`;
    while (g.measureText(name).width > c.width - pad * 2 - 60 && size > 40) {
      size -= 3;
      g.font = `500 ${size}px ${sans}`;
    }
    g.fillText(name, pad, 150);
    g.fillStyle = 'rgba(220,232,245,0.62)';
    g.font = `500 26px ${mono}`;
    g.letterSpacing = '7px';
    g.fillText([composer, cat].filter(Boolean).join('  ·  ').toUpperCase(), pad, 230);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A large REPERTOIRE heading that hangs above the belt, straight ahead of the viewer. */
function titleTexture() {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 256;
  const g = c.getContext('2d')! as CanvasRenderingContext2D & { letterSpacing?: string };
  const { sans } = fonts();
  g.font = `300 168px ${sans}`;
  g.letterSpacing = '48px';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.fillText('REPERTOIRE', c.width / 2 + 24, c.height / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function Title({ center, visible }: { center: THREE.Vector3; visible: React.MutableRefObject<number> }) {
  const tex = useMemo(() => titleTexture(), []);
  useEffect(() => () => tex.dispose(), [tex]);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const mesh = useRef<THREE.Mesh>(null);
  const eye = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    if (mat.current) mat.current.opacity = visible.current * 0.95;
    if (mesh.current) {
      mesh.current.visible = visible.current > 0.01;
      // ahead of the viewer, above the moving band of cards
      mesh.current.position.set(center.x + 0.75, center.y + RING_UP + 0.36, center.z - RING_R);
      eye.set(center.x, center.y + RING_UP * 0.35, center.z);
      mesh.current.lookAt(eye);
    }
  });
  return (
    <mesh ref={mesh} raycast={() => null}>
      <planeGeometry args={[2.0, 0.25]} />
      <meshBasicMaterial ref={mat} map={tex} transparent toneMapped={false} depthWrite={false} />
    </mesh>
  );
}

const playShape = (() => {
  const s = new THREE.Shape();
  s.moveTo(-0.022, -0.028);
  s.lineTo(0.03, 0);
  s.lineTo(-0.022, 0.028);
  s.closePath();
  return new THREE.ShapeGeometry(s);
})();

/** Shared belt state: its turn angle, and whether a card is held under the cursor. */
/** The belt's resting angle: Étude Op. 10 No. 1 straight ahead, the rest in their usual order around it. */
const FIRST = Math.max(0, REPERTOIRE.findIndex((p) => p.endsWith('Op. 10 No. 1')));
// one slot right of dead ahead, which is where the open view beside the piano panel sits
const START = Math.PI - (FIRST / REPERTOIRE.length) * Math.PI * 2 - 0.39;
const belt = { angle: START, hovering: 0, vel: 0, drag: false, x: 0, moved: 0 };

interface PlateProps {
  piece: string | null;
  slot: number;
  count: number;
  playing: string | null;
  center: THREE.Vector3;
  visible: React.MutableRefObject<number>;
}

function Plate({ piece, slot, count, playing, center, visible }: PlateProps) {
  const tex = useMemo(() => plateTexture(piece), [piece]);
  useEffect(() => () => tex.dispose(), [tex]);
  const ex = piece ? excerptFor(piece) : undefined;
  const on = !!ex && playing === ex.id;
  const outer = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const label = useRef<THREE.MeshBasicMaterial>(null);
  const glass = useRef<THREE.MeshPhysicalMaterial>(null);
  const dot = useRef<THREE.MeshBasicMaterial>(null);
  const hover = useRef(false);
  const press = useRef(0);
  const reduced = useReducedMotion();
  const eye = useMemo(() => new THREE.Vector3(), []);
  const glassBase = useRef(0.16);

  useFrame(({ clock }, dt) => {
    const g = outer.current;
    const k = inner.current;
    if (!g || !k) return;
    const a = belt.angle + (slot / count) * Math.PI * 2;
    // gentle wave along the belt so it reads as a moving band, not a fixed ring
    const wave = reduced ? 0 : Math.sin(a * 3 + clock.elapsedTime * 0.4) * 0.05;
    // two tiers: neighbours alternate rows, so a long list fits around the ring without overlapping
    const row = slot % 2 ? -ROW_GAP : 0;
    g.position.set(center.x + Math.sin(a) * RING_R, center.y + RING_UP + row + wave, center.z + Math.cos(a) * RING_R);
    eye.set(center.x, center.y + RING_UP * 0.35, center.z);
    g.lookAt(eye);
    const h = hover.current ? 1 : 0;
    // hovering draws the card in toward the viewer
    k.position.z = ease(k.position.z, h * 0.45 + (on ? 0.12 : 0), 10, dt);
    const s = ease(k.scale.x, (press.current ? 0.97 : 1) * (1 + h * 0.06), 18, dt);
    k.scale.setScalar(s);
    const v = visible.current;
    if (label.current) label.current.opacity = v * (0.82 + h * 0.18);
    glassBase.current = ease(glassBase.current, 0.16 + h * 0.1 + (on ? 0.12 : 0), 8, dt);
    if (glass.current) glass.current.opacity = v * glassBase.current;
    if (dot.current) dot.current.opacity = v * (on ? 0.75 + Math.sin(clock.elapsedTime * 4) * 0.25 : 0.9);
    g.visible = v > 0.01;
  });

  const enter = (e: ThreeEvent<PointerEvent>) => {
    if (visible.current < 0.3) return;
    e.stopPropagation();
    if (!hover.current) belt.hovering++;
    hover.current = true;
    if (ex) document.body.style.cursor = 'pointer';
  };
  const leave = () => {
    if (hover.current) belt.hovering = Math.max(0, belt.hovering - 1);
    hover.current = false;
    press.current = 0;
    document.body.style.cursor = '';
  };
  useEffect(() => () => leave(), []);

  return (
    <group ref={outer}>
      <group ref={inner}>
        <mesh
          onPointerOver={enter}
          onPointerOut={leave}
          onPointerDown={(e) => {
            if (visible.current < 0.3) return;
            e.stopPropagation();
            if (ex) press.current = 1;
            // drag sideways to spin the belt
            belt.drag = true;
            belt.x = e.clientX;
            belt.moved = 0;
            belt.vel = 0;
            live.dragging = true;
          }}
          onPointerUp={() => (press.current = 0)}
          onClick={(e) => {
            if (!ex || visible.current < 0.3 || belt.moved > 6) return;
            e.stopPropagation();
            if (on) stopDemo();
            else playDemo(ex.id);
          }}
        >
          <planeGeometry args={[PW, PH]} />
          <meshPhysicalMaterial ref={glass} color="#cfe3f5" roughness={0.15} metalness={0.1} transparent opacity={0.16} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, 0, 0.003]} raycast={() => null}>
          <planeGeometry args={[PW, PH]} />
          <meshBasicMaterial ref={label} map={tex} transparent opacity={0.85} toneMapped={false} depthWrite={false} />
        </mesh>
        {ex && (
          <group position={[PW / 2 - 0.1, 0, 0.005]}>
            {on ? (
              <mesh raycast={() => null}>
                <planeGeometry args={[0.05, 0.05]} />
                <meshBasicMaterial ref={dot} color={SKY} transparent toneMapped={false} />
              </mesh>
            ) : (
              <mesh geometry={playShape} raycast={() => null}>
                <meshBasicMaterial ref={dot} color={ICE} transparent toneMapped={false} />
              </mesh>
            )}
          </group>
        )}
      </group>
    </group>
  );
}

const MAX_STREAKS = 260;

/** Notes that sound anywhere rise as light along the corridor, placed by pitch. */
function NoteRain({ x0, width, y0, from, to }: { x0: number; width: number; y0: number; from: number; to: number }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const reduced = useReducedMotion();
  const st = useMemo(
    () => ({
      x: new Float32Array(MAX_STREAKS),
      y: new Float32Array(MAX_STREAKS),
      z: new Float32Array(MAX_STREAKS),
      v: new Float32Array(MAX_STREAKS),
      len: new Float32Array(MAX_STREAKS),
      life: new Float32Array(MAX_STREAKS),
      next: 0,
    }),
    [],
  );
  const m4 = useMemo(() => new THREE.Matrix4(), []);
  const col = useMemo(() => new THREE.Color(), []);

  useEffect(() => {
    if (reduced) return;
    return onNote((e) => {
      if (!e.on) return;
      const i = st.next;
      st.next = (st.next + 1) % MAX_STREAKS;
      const p = (e.midi - 21) / 87;
      st.x[i] = x0 + (p - 0.5) * width + (Math.random() - 0.5) * 0.03;
      st.z[i] = from + Math.random() * (to - from);
      st.y[i] = y0;
      st.v[i] = 1.2 + e.velocity * 1.6;
      st.len[i] = 0.25 + e.velocity * 0.6;
      st.life[i] = 1;
      if (mesh.current) mesh.current.setColorAt(i, col.copy(ICE).lerp(SKY, p));
      if (mesh.current?.instanceColor) mesh.current.instanceColor.needsUpdate = true;
    });
  }, [reduced, st, from, to, col, x0, width, y0]);

  useFrame((_, dt) => {
    const m = mesh.current;
    if (!m) return;
    for (let i = 0; i < MAX_STREAKS; i++) {
      if (st.life[i] <= 0) {
        m4.makeScale(0, 0, 0);
      } else {
        st.y[i] += st.v[i] * dt;
        st.life[i] -= dt * 0.32;
        const s = Math.max(0, st.life[i]);
        m4.makeScale(s, st.len[i], s).setPosition(st.x[i], st.y[i] + st.len[i] / 2, st.z[i]);
      }
      m.setMatrixAt(i, m4);
    }
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, MAX_STREAKS]} frustumCulled={false} raycast={() => null}>
      <boxGeometry args={[0.018, 1, 0.018]} />
      <meshBasicMaterial transparent opacity={0.85} blending={THREE.AdditiveBlending} toneMapped={false} depthWrite={false} />
    </instancedMesh>
  );
}

/**
 * The repertoire, compact, at the piano: two tiered stacks of glass cards above the keyboard.
 * Cards that can play send the piece to the keyboard, and the notes rise as light behind them.
 * Scrolling away from the piano fades the music out, then stops it.
 */
export default function Repertoire() {
  const [fx, , fz] = FOCUS.piano;
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => onDemoChange(setPlaying), []);
  const level = useRef(1);
  const visible = useRef(0);
  const reduced = useReducedMotion();
  // the visitor's viewpoint at the piano stop (see buildCameraPath's exhibit framing)
  const center = useMemo(() => new THREE.Vector3(fx - 1.5, 0.9, fz + 6), [fx, fz]);
  // every piece, evenly around the belt
  const cards = useMemo(() => [...REPERTOIRE] as (string | null)[], []);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (!belt.drag) return;
      const dx = e.clientX - belt.x;
      belt.x = e.clientX;
      belt.moved += Math.abs(dx);
      belt.angle -= dx * 0.004;
      belt.vel = belt.vel * 0.5 + -dx * 0.004 * 60 * 0.5;
    };
    const up = () => {
      if (!belt.drag) return;
      belt.drag = false;
      live.dragging = false;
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

  useFrame((_, dt) => {
    const d = Math.abs(live.station - PIANO_STATION);
    // the belt fades in as you arrive at the piano and away as you leave
    visible.current = ease(visible.current, Math.max(0, Math.min(1, 1 - (d - 0.3) / 0.35)), 6, dt);
    // out of sight, the belt rewinds so every visit starts at the first piece, straight ahead
    if (visible.current < 0.01 && !belt.drag) {
      belt.angle = START;
      belt.vel = 0;
    }
    // turn slowly; pause while a card is under the cursor
    if (!belt.drag) {
      // a flick keeps the belt coasting, then it settles back to its slow turn
      belt.angle += belt.vel * dt;
      belt.vel *= Math.exp(-dt * 1.8);
      if (!reduced && belt.hovering === 0) belt.angle += SPEED * dt;
    }

    if (!playing) {
      if (level.current !== 1) {
        level.current = 1;
        setPianoLevel(1, 0.05);
      }
      return;
    }
    const target = Math.max(0, Math.min(1, 1 - (d - 0.25) / 0.45));
    if (Math.abs(target - level.current) > 0.02) {
      level.current = target;
      setPianoLevel(target, 0.3);
    }
    if (target === 0) {
      stopDemo();
      level.current = 1;
      // let the fade finish before opening the bus again
      setTimeout(() => setPianoLevel(1, 0.05), 400);
    }
  });

  return (
    <group>
      {cards.map((p, i) => (
        <Plate key={p ?? 'header'} piece={p} slot={i} count={cards.length} playing={playing} center={center} visible={visible} />
      ))}
      <Title center={center} visible={visible} />
      <NoteRain x0={fx + 0.35} width={2.6} y0={-0.75} from={fz - 2.3} to={fz - 3.4} />
      <pointLight position={[fx + 0.4, 1.4, fz - 1.2]} intensity={3} distance={6} color={SKY} />
    </group>
  );
}
