'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import { Chess, type Square } from 'chess.js';
import Hall from '@/components/world/Hall';
import { FOCUS } from '@/lib/cameraPaths';
import { mats } from '@/lib/materials';
import { pieceGeometries } from '@/lib/pieces';
import { useChess } from '@/stores/chessStore';
import { useDiscovery } from '@/stores/discoveryStore';
import { live, useWorld } from '@/stores/worldStore';
import { onNote, pianoKeys, pressed, releaseNote, triggerNote } from '@/lib/piano';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { playClick, playChime, hoverIn, hoverOut } from '@/lib/audio';
import Badminton from './Badminton';
import Repertoire from './Repertoire';

const ORCHID = '#CA7CFF';
const SQ = 0.34;
const FILES = 'abcdefgh';

/* ------------------------------ chess ------------------------------ */

function squarePos(sq: string): [number, number] {
  const f = FILES.indexOf(sq[0]);
  const r = Number(sq[1]) - 1;
  return [(f - 3.5) * SQ, (3.5 - r) * SQ];
}

let pm: { white: THREE.Material; black: THREE.Material } | null = null;
function pieceMats() {
  if (!pm)
    pm = {
      // frosted light polymer with a faint ion glow, and machined black alloy with an orchid sheen
      white: new THREE.MeshPhysicalMaterial({ color: '#e9f3ff', roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.12, emissive: '#36F3D6', emissiveIntensity: 0.06 }),
      black: new THREE.MeshPhysicalMaterial({ color: '#10131b', roughness: 0.24, metalness: 0.75, clearcoat: 1, clearcoatRoughness: 0.1, sheen: 1, sheenColor: new THREE.Color(ORCHID), sheenRoughness: 0.4 }),
    };
  return pm;
}

/** The squares of one colour, in a fixed order (index = instance id). */
const SQUARES: Record<'l' | 'd', Square[]> = { l: [], d: [] };
for (let i = 0; i < 64; i++) {
  const f = i % 8;
  const r = Math.floor(i / 8);
  SQUARES[(f + r) % 2 === 1 ? 'l' : 'd'].push((FILES[f] + (r + 1)) as Square);
}
const squaresOf = (lit: boolean) => SQUARES[lit ? 'l' : 'd'];

/** Shared drag state between the board and the piece being dragged (board-local coordinates). */
interface DragState {
  square: Square | null;
  pos: THREE.Vector3;
  moved: boolean;
  wasSelected: boolean;
  startX: number;
  startY: number;
}

function ChessPiece({ type, color, square, from, drag }: { type: string; color: 'w' | 'b'; square: Square; from?: Square; drag: React.MutableRefObject<DragState> }) {
  const g = pieceGeometries();
  const ref = useRef<THREE.Group>(null);
  const anim = useRef({ t: from ? 0 : 1, from: from ? squarePos(from) : squarePos(square) });
  const reduced = useReducedMotion();
  const { white, black } = pieceMats();
  useFrame((_, dt) => {
    const el = ref.current;
    if (!el) return;
    const d = drag.current;
    if (d.square === square && d.moved) {
      // follows the pointer 1:1, lifted off the board
      el.position.set(d.pos.x, 0.22, d.pos.z);
      anim.current = { t: 1, from: [d.pos.x, d.pos.z] };
      return;
    }
    const a = anim.current;
    const [tx, tz] = squarePos(square);
    if (a.t < 1) a.t = Math.min(1, a.t + dt / (reduced ? 0.05 : 0.32));
    // lift, glide and settle
    const e = 1 - Math.pow(1 - a.t, 3);
    const lift = Math.sin(Math.PI * Math.min(1, a.t * 1.05)) * 0.16;
    el.position.set(a.from[0] + (tx - a.from[0]) * e, lift, a.from[1] + (tz - a.from[1]) * e);
  });
  return (
    <group ref={ref} userData={{ square }}>
      <mesh
        geometry={g[type]}
        material={color === 'w' ? white : black}
        scale={0.3}
        rotation={[0, type === 'n' ? (color === 'w' ? Math.PI / 2 : -Math.PI / 2) : 0, 0]}
      />
    </group>
  );
}

function ChessBoard() {
  const [x, y, z] = FOCUS.chess;
  const fen = useChess((s) => s.fen);
  const selected = useChess((s) => s.selected);
  const targets = useChess((s) => s.targets);
  const lastMove = useChess((s) => s.lastMove);
  const thinking = useChess((s) => s.thinking);
  const tourAt = useChess((s) => s.tourAt);
  const board = useRef<THREE.Group>(null);
  const drag = useRef<DragState>({ square: null, pos: new THREE.Vector3(), moved: false, wasSelected: false, startX: 0, startY: 0 });
  const plane = useMemo(() => new THREE.Plane(), []);
  const hit = useMemo(() => new THREE.Vector3(), []);

  const chess = useMemo(() => new Chess(fen), [fen]);
  const pieces = useMemo(() => chess.board().flat().filter(Boolean) as { type: string; color: 'w' | 'b'; square: Square }[], [chess]);
  const inCheckKing = useMemo(() => {
    if (!chess.inCheck()) return null;
    return pieces.find((p) => p.type === 'k' && p.color === chess.turn())?.square ?? null;
  }, [chess, pieces]);

  // dark glass squares on a lit grid
  const light = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#2b3548', metalness: 0.5, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 }), []);
  const dark = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#0c1018', metalness: 0.6, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 }), []);
  const gridGeo = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    const h = SQ * 4;
    for (let i = 0; i <= 8; i++) {
      const v = -h + i * SQ;
      pts.push(new THREE.Vector3(v, 0.003, -h), new THREE.Vector3(v, 0.003, h), new THREE.Vector3(-h, 0.003, v), new THREE.Vector3(h, 0.003, v));
    }
    return new THREE.BufferGeometry().setFromPoints(pts);
  }, []);
  const glow = useRef<THREE.MeshBasicMaterial>(null);

  // knight Easter egg: a knight's path lights up across the board
  const tourGeo = useMemo(() => {
    const path = ['g1', 'f3', 'g5', 'e6', 'c5', 'b3', 'd4', 'f5', 'h6', 'g8', 'e7', 'c8', 'a7'];
    const pts = path.map((s) => {
      const [px, pz] = squarePos(s);
      return new THREE.Vector3(px, 0.05, pz);
    });
    return new THREE.BufferGeometry().setFromPoints(pts);
  }, []);
  const tourLine = useMemo(() => {
    const l = new THREE.Line(tourGeo, new THREE.LineBasicMaterial({ color: '#D9FA63', transparent: true, toneMapped: false }));
    l.visible = false;
    return l;
  }, [tourGeo]);
  const tour = useRef(tourLine);
  tour.current = tourLine;
  const tourMat = useRef(tourLine.material as THREE.LineBasicMaterial);
  useEffect(() => {
    if (!tourAt || Date.now() - tourAt > 2000) return;
    useDiscovery.getState().discover('knight');
    playChime(65);
  }, [tourAt]);

  useFrame((state, dt) => {
    // the edge light breathes while Andrew is thinking
    if (glow.current) {
      const goal = thinking ? 0.45 + Math.sin(state.clock.elapsedTime * 4) * 0.25 : 0.12;
      glow.current.opacity += (goal - glow.current.opacity) * (1 - Math.exp(-dt * 6));
    }
    if (tour.current && tourMat.current) {
      const age = (Date.now() - tourAt) / 1000;
      const on = tourAt && age < 6;
      tour.current.visible = !!on;
      if (on) {
        tourGeo.setDrawRange(0, Math.min(13, Math.floor(age * 4) + 2));
        tourMat.current.opacity = age > 4.5 ? Math.max(0, 1 - (age - 4.5) / 1.5) : 1;
      }
    }
  });

  const click = (sq: Square) => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    useChess.getState().select(sq);
    playClick(1.4, 0.08);
  };

  /** pointer ray → point on the board surface, in board-local coordinates */
  const boardPoint = (e: ThreeEvent<PointerEvent>) => {
    const b = board.current;
    if (!b) return null;
    b.updateMatrixWorld();
    const n = new THREE.Vector3(0, 1, 0).transformDirection(b.matrixWorld);
    plane.setFromNormalAndCoplanarPoint(n, new THREE.Vector3().setFromMatrixPosition(b.matrixWorld));
    if (!e.ray.intersectPlane(plane, hit)) return null;
    return b.worldToLocal(hit.clone());
  };
  const squareAt = (p: THREE.Vector3): Square | null => {
    const f = Math.floor(p.x / SQ + 4);
    const r = 7 - Math.floor(p.z / SQ + 4);
    if (f < 0 || f > 7 || r < 0 || r > 7) return null;
    return (FILES[f] + (r + 1)) as Square;
  };

  const onPieceDown = (sq: Square, color: 'w' | 'b') => (e: ThreeEvent<PointerEvent>) => {
    if (color !== 'w') return; // black pieces are captured by clicking them
    const st = useChess.getState();
    if (st.thinking || new Chess(st.fen).turn() !== 'w') return;
    e.stopPropagation();
    (e.target as Element | null)?.setPointerCapture?.(e.pointerId);
    const d = drag.current;
    d.square = sq;
    d.moved = false;
    d.wasSelected = st.selected === sq;
    d.startX = e.clientX;
    d.startY = e.clientY;
    if (!d.wasSelected) {
      st.select(sq);
      playClick(1.4, 0.08);
    }
    live.dragging = true;
  };
  const onPieceMove = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current;
    if (!d.square) return;
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 6) return;
    const p = boardPoint(e);
    if (!p) return;
    d.moved = true;
    d.pos.copy(p);
    document.body.style.cursor = 'grabbing';
  };
  const onPieceUp = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current;
    if (!d.square) return;
    e.stopPropagation();
    const from = d.square;
    live.dragging = false;
    document.body.style.cursor = '';
    if (d.moved) {
      const p = boardPoint(e);
      const to = p && squareAt(p);
      d.square = null;
      d.moved = false;
      if (to && useChess.getState().targets.includes(to)) {
        useChess.getState().select(to);
        playClick(1.1, 0.1);
      }
      return;
    }
    d.square = null;
    // a plain click on an already-selected piece deselects it
    if (d.wasSelected) useChess.getState().select(from);
  };

  return (
    <group position={[x - 0.05, y - 0.75, z - 0.4]} rotation={[0.4, -0.22, 0.04]} scale={0.74}>
      {/* machined frame with a lit inner edge, floating over a dark plinth */}
      <RoundedBox args={[SQ * 8 + 0.36, 0.12, SQ * 8 + 0.36]} radius={0.04} smoothness={4} position={[0, -0.065, 0]} material={mats().darkMetal} />
      <mesh position={[0, 0.0015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[SQ * 4 * Math.SQRT2 + 0.015, SQ * 4 * Math.SQRT2 + 0.03, 4, 1, Math.PI / 4]} />
        <meshBasicMaterial color="#36F3D6" toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[SQ * 4 * Math.SQRT2 + 0.04, SQ * 4 * Math.SQRT2 + 0.17, 4, 1, Math.PI / 4]} />
        <meshBasicMaterial ref={glow} color={ORCHID} transparent opacity={0.12} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh position={[0, -0.24, 0]} material={mats().obsidian}>
        <boxGeometry args={[SQ * 8 - 0.2, 0.2, SQ * 8 - 0.2]} />
      </mesh>
      <group ref={board}>
        {/* the 64 squares as two instanced meshes (light and dark): two draw calls instead of 64 */}
        {([false, true] as const).map((lit) => (
          <instancedMesh
            key={lit ? 'l' : 'd'}
            args={[undefined, undefined, 32]}
            material={lit ? light : dark}
            ref={(m) => {
              if (!m || m.userData.placed) return;
              m.userData.placed = true;
              const o = new THREE.Object3D();
              squaresOf(lit).forEach((sq, k) => {
                const [px, pz] = squarePos(sq);
                o.position.set(px, 0, pz);
                o.rotation.set(-Math.PI / 2, 0, 0);
                o.updateMatrix();
                m.setMatrixAt(k, o.matrix);
              });
              m.instanceMatrix.needsUpdate = true;
              m.computeBoundingSphere();
            }}
            onClick={(e) => {
              if (e.instanceId === undefined) return;
              click(squaresOf(lit)[e.instanceId])(e);
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'pointer';
              hoverIn('chess');
            }}
            onPointerOut={() => {
              document.body.style.cursor = '';
              hoverOut('chess');
            }}
          >
            <planeGeometry args={[SQ, SQ]} />
          </instancedMesh>
        ))}
        <lineSegments geometry={gridGeo}>
          <lineBasicMaterial color="#36F3D6" transparent opacity={0.28} toneMapped={false} />
        </lineSegments>
        {/* highlights */}
        {lastMove &&
          [lastMove.from, lastMove.to].map((s) => (
            <mesh key={`lm-${s}`} position={[squarePos(s)[0], 0.002, squarePos(s)[1]]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[SQ, SQ]} />
              <meshBasicMaterial color={ORCHID} transparent opacity={0.22} depthWrite={false} toneMapped={false} />
            </mesh>
          ))}
        {selected && (
          <mesh position={[squarePos(selected)[0], 0.003, squarePos(selected)[1]]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[SQ * 0.4, SQ * 0.48, 4, 1, Math.PI / 4]} />
            <meshBasicMaterial color="#D9FA63" toneMapped={false} />
          </mesh>
        )}
        {targets.map((s) => (
          <mesh key={`t-${s}`} position={[squarePos(s)[0], 0.004, squarePos(s)[1]]} rotation={[-Math.PI / 2, 0, 0]} onClick={click(s)}>
            <circleGeometry args={[SQ * 0.14, 20]} />
            <meshBasicMaterial color="#36F3D6" toneMapped={false} transparent opacity={0.85} />
          </mesh>
        ))}
        {inCheckKing && (
          <mesh position={[squarePos(inCheckKing)[0], 0.005, squarePos(inCheckKing)[1]]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[SQ * 0.3, SQ * 0.46, 32]} />
            <meshBasicMaterial color="#FF6248" toneMapped={false} />
          </mesh>
        )}
        {pieces.map((p) => (
          <group
            key={`${p.square}-${p.color}${p.type}`}
            // white pieces select on pointer down; swallow the click so the square under the
            // piece doesn't toggle the selection straight back off
            onClick={p.color === 'b' ? click(p.square) : (e) => e.stopPropagation()}
            onPointerDown={onPieceDown(p.square, p.color)}
            onPointerMove={onPieceMove}
            onPointerUp={onPieceUp}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = p.color === 'w' ? 'grab' : 'pointer';
              hoverIn('chess');
            }}
            onPointerOut={() => {
              if (!drag.current.moved) document.body.style.cursor = '';
              hoverOut('chess');
            }}
          >
            <ChessPiece {...p} drag={drag} from={lastMove && lastMove.to === p.square ? lastMove.from : undefined} />
          </group>
        ))}
        <primitive object={tourLine} />
      </group>
    </group>
  );
}

/* ------------------------------ piano ------------------------------ */

const BARS = 96;

/**
 * Misty light columns: each bar is a soft cylinder of glowing air. Brightest through its core,
 * feathered at the edges and ends, with slow noise drifting upward through it like vapour.
 * One shader for the bright core and (with uHalo) the wide, faint haze around it.
 */
const MIST_VERT = /* glsl */ `
  varying vec3 vLocal;
  varying vec3 vWorld;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vCol;
  void main() {
    vLocal = position;
    vCol = vec3(1.0);
    #ifdef USE_INSTANCING_COLOR
      vCol = instanceColor;
    #endif
    vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vec4 mv = viewMatrix * wp;
    vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const MIST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uHalo;
  varying vec3 vLocal;
  varying vec3 vWorld;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vCol;
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  void main() {
    float facing = abs(dot(normalize(vN), normalize(vV)));
    // ends: a clean leading edge, a gentle fade at the tail
    float ends = smoothstep(0.5, 0.46, abs(vLocal.y));
    if (uHalo > 0.5) {
      // the outer halo: a faint, tight glow so the column keeps a sharp silhouette
      vec3 q = vWorld * vec3(16.0, 6.0, 16.0) - vec3(0.0, uTime * 2.2, 0.0);
      float n = noise(q) * 0.6 + noise(q * 2.3 + 7.0) * 0.4;
      float a = pow(facing, 3.2) * (0.35 + 0.6 * n) * ends;
      gl_FragColor = vec4(vCol * a * 0.22, 1.0);
      return;
    }
    // hologram: a crisp bright outline at the silhouette, a see-through fill with scan lines
    // travelling up, a hot filament down the middle and a bright cap on the leading edge
    float edge = 1.0 - smoothstep(0.0, 0.2, facing);
    float sl = fract(vWorld.y * 36.0 - uTime * 1.6);
    float aa = fwidth(vWorld.y * 36.0) + 0.001;
    float scan = 0.45 + 0.55 * (smoothstep(0.0, aa, sl) - smoothstep(0.45, 0.45 + aa, sl));
    float fill = (0.22 + 0.2 * facing) * scan;
    float filament = pow(facing, 22.0) * 1.1;
    float cap = smoothstep(0.42, 0.455, vLocal.y) * ends;
    float flicker = 0.94 + 0.06 * sin(uTime * 37.0 + vWorld.y * 11.0);
    float a = (fill + edge * 1.25 + filament + cap * 0.9) * ends * flicker;
    // a faint spectral shimmer along the outline, and a near-white core
    vec3 shimmer = 0.5 + 0.5 * cos(6.2831 * (facing * 0.9 + vWorld.y * 0.35 + vec3(0.0, 0.33, 0.67)));
    vec3 col = mix(vCol, vCol * 0.55 + shimmer * 0.6, edge * 0.35);
    col = mix(col, vec3(dot(vCol, vec3(0.33))) * 1.4 + vCol * 0.5, clamp(filament + cap, 0.0, 1.0) * 0.75);
    gl_FragColor = vec4(col * a * 0.9, 1.0);
  }
`;
const SPARKS = 360;
const RISE = 0.85; // how fast the light bars travel up, units per second
const TOP = 2.4; // bars fade out by this height

interface Bar {
  midi: number;
  x: number;
  w: number;
  start: number;
  end: number | null;
  color: THREE.Color;
  live: boolean;
}

function Piano() {
  const [x, y, z] = FOCUS.piano;
  const keys = pianoKeys();
  const keyMeshes = useRef<(THREE.InstancedMesh | null)[]>([null, null]);
  // key index lists per colour: instance id -> index into keys
  const keyIdx = useMemo(() => [keys.map((k, i) => (k.black ? -1 : i)).filter((i) => i >= 0), keys.map((k, i) => (k.black ? i : -1)).filter((i) => i >= 0)], [keys]);
  const slotOf = useMemo(() => keys.map((k, i) => keyIdx[k.black ? 1 : 0].indexOf(i)), [keys, keyIdx]);
  const keyObj = useMemo(() => new THREE.Object3D(), []);
  const keyInner = useMemo(() => new THREE.Matrix4(), []);
  // key action: each key pivots near its back end, bottoms out on the felt with a tiny rebound,
  // and springs back on release (angle and angular velocity per key)
  const action = useMemo(() => keys.map(() => ({ a: 0, v: 0 })), [keys]);
  const barMesh = useRef<THREE.InstancedMesh>(null);
  const mistMats = useMemo(
    () =>
      [0, 1].map(
        (halo) =>
          new THREE.ShaderMaterial({
            vertexShader: MIST_VERT,
            fragmentShader: MIST_FRAG,
            uniforms: { uTime: { value: 0 }, uHalo: { value: halo } },
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
            toneMapped: false,
          }),
      ),
    [],
  );
  const glowMesh = useRef<THREE.InstancedMesh>(null);
  const sparkRef = useRef<THREE.Points>(null);
  const light = useRef<THREE.PointLight>(null);
  const melodyPulse = useWorld((s) => s.melodyPulse);
  const reduced = useReducedMotion();
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const col = useMemo(() => new THREE.Color(), []);
  const whites = keys.filter((k) => !k.black).length;
  // keep the keyboard the same overall width however many keys it has
  const WHITE_W = 3.3 / whites;
  const keyX = (k: { x: number }) => k.x * WHITE_W - ((whites - 1) * WHITE_W) / 2;
  // in the un-tilted frame of the light layer: just above and behind the fallboard
  const BASE_Y = 0.31;
  const BAR_Z = -0.56;

  const bars = useRef<Bar[]>([]);
  const held = useRef(new Map<number, Bar>());
  const sparks = useMemo(() => {
    const pos = new Float32Array(SPARKS * 3);
    const colr = new Float32Array(SPARKS * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colr, 3));
    return { geo, vel: new Float32Array(SPARKS * 3), life: new Float32Array(SPARKS), base: new Float32Array(SPARKS * 3), next: 0 };
  }, []);
  const sparkTex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    // a crisp bright point with a short falloff, so motes read as sharp specks rather than smudges
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.18, 'rgba(255,255,255,0.85)');
    gr.addColorStop(0.45, 'rgba(255,255,255,0.18)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }, []);

  const emit = (px: number, py: number, color: THREE.Color, n: number, spread = 0.02) => {
    const sp = sparks;
    for (let i = 0; i < n; i++) {
      const j = sp.next;
      sp.next = (sp.next + 1) % SPARKS;
      const pos = sp.geo.attributes.position as THREE.BufferAttribute;
      pos.setXYZ(j, px + (Math.random() - 0.5) * spread, py, BAR_Z + (Math.random() - 0.5) * 0.04);
      sp.vel[j * 3] = (Math.random() - 0.5) * 0.35;
      sp.vel[j * 3 + 1] = 0.3 + Math.random() * 0.7;
      sp.vel[j * 3 + 2] = (Math.random() - 0.5) * 0.15;
      sp.life[j] = 0.6 + Math.random() * 0.7;
      sp.base[j * 3] = color.r;
      sp.base[j * 3 + 1] = color.g;
      sp.base[j * 3 + 2] = color.b;
    }
  };

  // every note on/off from the keyboard, typing or Andrew's playing becomes a light bar
  useEffect(() => {
    const byMidi = new Map(keys.map((k) => [k.midi, k]));
    return onNote((e) => {
      const k = byMidi.get(e.midi);
      if (!k) return;
      const now = performance.now() / 1000;
      if (e.on) {
        const prev = held.current.get(e.midi);
        if (prev && prev.end === null) prev.end = now;
        const u = (e.midi - 21) / 87;
        const c = new THREE.Color().setHSL(0.47 + u * 0.33, 0.95, k.black ? 0.62 : 0.58);
        const bar: Bar = { midi: e.midi, x: keyX(k), w: k.black ? WHITE_W * 1.35 : WHITE_W * 1.7, start: now, end: null, color: c, live: true };
        bars.current.push(bar);
        if (bars.current.length > BARS) bars.current.shift();
        held.current.set(e.midi, bar);
        emit(bar.x, BASE_Y, c, 10 + Math.round(e.velocity * 14), bar.w);
      } else {
        const b = held.current.get(e.midi);
        if (b && b.end === null) b.end = now;
        held.current.delete(e.midi);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the hidden-melody easter egg: a shower of sparks across the whole keyboard
  useEffect(() => {
    if (!melodyPulse) return;
    keys.forEach((k, i) => {
      if (i % 2) return;
      emit(keyX(k), BASE_Y + Math.random() * 0.8, new THREE.Color().setHSL(0.47 + (i / keys.length) * 0.33, 0.95, 0.6), 4, WHITE_W);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [melodyPulse]);

  useFrame((_, dt) => {
    dt = Math.min(dt, 1 / 30);
    const now = performance.now() / 1000;
    const steps = 4;
    const h = dt / steps;
    keys.forEach((k, i) => {
      const m = keyMeshes.current[k.black ? 1 : 0];
      if (!m) return;
      const st = action[i];
      const down = pressed.has(k.midi);
      // the front dips by about a third of the key's height: it reads as pressed into the keybed
      // while its top stays in view above the front rail
      const depth = k.black ? 0.032 : 0.024;
      for (let n = 0; n < steps; n++) {
        if (down) {
          // finger force drives the key down fast
          st.v += (depth * 1.15 - st.a) * 2600 * h - st.v * 55 * h;
        } else {
          // the hammer's weight returns it, a touch underdamped so it settles with a small bob
          st.v += (0 - st.a) * 900 * h - st.v * 34 * h;
        }
        st.a += st.v * h;
        // keybed felt: bottoming out stops the key with a small cushioned rebound
        if (st.a > depth) {
          st.a = depth;
          if (st.v > 0) st.v *= -0.18;
        }
        // front rail: keys can't rise above rest
        if (st.a < -0.004) {
          st.a = -0.004;
          if (st.v < 0) st.v *= -0.2;
        }
      }
      // pivot at the key's back end, then the key body sits ahead of the pivot
      const len = k.black ? 0.5 : 0.82;
      const backZ = k.black ? -0.4 : -0.41;
      keyObj.position.set(keyX(k), k.black ? 0.07 : 0, backZ - 0.18);
      keyObj.rotation.set(st.a, 0, 0);
      keyObj.updateMatrix();
      keyInner.makeTranslation(0, 0, 0.18 + len / 2);
      keyObj.matrix.multiply(keyInner);
      m.setMatrixAt(slotOf[i], keyObj.matrix);
    });
    keyMeshes.current.forEach((m) => m && (m.instanceMatrix.needsUpdate = true));
    live.note.energy *= Math.exp(-dt * 2.5);

    mistMats.forEach((m) => (m.uniforms.uTime.value = reduced ? 0 : now));
    // light bars: grow from the key while it's held, then float up and fade
    const bm = barMesh.current;
    const gm = glowMesh.current;
    if (bm && gm) {
      let n = 0;
      bars.current = bars.current.filter((b) => {
        const top = (now - b.start) * RISE;
        const bottom = b.end === null ? 0 : (now - b.end) * RISE;
        if (bottom > TOP) return false;
        const h = Math.max(0.012, top - bottom);
        const fade = THREE.MathUtils.clamp(1 - (bottom + h * 0.5) / TOP, 0, 1);
        const cy = BASE_Y + bottom + h / 2;
        dummy.position.set(b.x, cy, BAR_Z);
        dummy.rotation.set(0, 0, 0);
        // round columns: as deep as they are wide, so they read as 3D from any angle
        dummy.scale.set(b.w, h, b.w);
        dummy.updateMatrix();
        bm.setMatrixAt(n, dummy.matrix);
        col.copy(b.color).multiplyScalar(0.3 + 0.6 * fade);
        bm.setColorAt(n, col);
        dummy.scale.set(b.w * 1.35, h + 0.08, b.w * 1.35);
        dummy.updateMatrix();
        gm.setMatrixAt(n, dummy.matrix);
        col.copy(b.color).multiplyScalar(0.85 * fade);
        gm.setColorAt(n, col);
        // a held note keeps shedding glowing motes; released ones leave a thinner trail
        if (!reduced && Math.random() < dt * (b.end === null ? 26 : 6 * fade)) {
          emit(b.x, b.end === null ? BASE_Y + 0.02 : cy + (Math.random() - 0.5) * h, b.color, 1, b.w * 1.6);
        }
        n++;
        return true;
      });
      bm.count = n;
      gm.count = n;
      bm.instanceMatrix.needsUpdate = true;
      gm.instanceMatrix.needsUpdate = true;
      if (bm.instanceColor) bm.instanceColor.needsUpdate = true;
      if (gm.instanceColor) gm.instanceColor.needsUpdate = true;
    }

    // sparks drift up and fade
    const sp = sparks;
    const pos = sp.geo.attributes.position as THREE.BufferAttribute;
    const cl = sp.geo.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < SPARKS; i++) {
      if (sp.life[i] <= 0) {
        cl.setXYZ(i, 0, 0, 0);
        continue;
      }
      sp.life[i] -= dt;
      sp.vel[i * 3 + 1] *= Math.exp(-dt * 0.8);
      pos.setXYZ(i, pos.getX(i) + sp.vel[i * 3] * dt, pos.getY(i) + sp.vel[i * 3 + 1] * dt, pos.getZ(i) + sp.vel[i * 3 + 2] * dt);
      const a = Math.max(0, Math.min(1, sp.life[i] * 1.6)) * (0.6 + 0.4 * Math.sin(now * 30 + i));
      cl.setXYZ(i, sp.base[i * 3] * a, sp.base[i * 3 + 1] * a, sp.base[i * 3 + 2] * a);
    }
    pos.needsUpdate = true;
    cl.needsUpdate = true;

    if (light.current) {
      col.setHSL(live.note.hue, 0.7, 0.6);
      light.current.color.lerp(col, 1 - Math.exp(-dt * 6));
      light.current.intensity = 6 + live.note.energy * 24;
    }
  });

  // keys sound for as long as they're held down
  const down = useRef(new Set<number>());
  useEffect(() => {
    const up = () => {
      down.current.forEach((m) => releaseNote(m));
      down.current.clear();
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);
  const press = (midi: number) => (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    down.current.add(midi);
    triggerNote(midi, true);
  };
  // sliding across the keys while holding plays each one, like a glissando
  const enter = (midi: number) => (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    document.body.style.cursor = 'pointer';
    hoverIn('piano');
    if (down.current.size && !down.current.has(midi) && e.buttons) {
      down.current.forEach((m) => releaseNote(m));
      down.current.clear();
      down.current.add(midi);
      triggerNote(midi, true, 0.5);
    }
  };

  return (
    <group position={[x + 0.35, y - 0.8, z]} rotation={[0.42, -0.12, 0]} scale={0.82}>
      <RoundedBox args={[whites * WHITE_W + 0.3, 0.16, 1.05]} radius={0.04} position={[0, -0.1, -0.08]} material={mats().darkMetal} />
      <mesh position={[0, 0.05, -0.55]} material={mats().titanium}>
        <boxGeometry args={[whites * WHITE_W + 0.3, 0.12, 0.08]} />
      </mesh>
      {/* keybed felt and the red key-slip felt along the back */}
      <mesh position={[0, -0.035, -0.02]} material={mats().graphite}>
        <boxGeometry args={[whites * WHITE_W, 0.01, 0.8]} />
      </mesh>
      <mesh position={[0, 0.03, -0.425]}>
        <boxGeometry args={[whites * WHITE_W, 0.05, 0.03]} />
        <meshStandardMaterial color="#5a1420" roughness={1} />
      </mesh>
      {/* all 88 keys as two instanced meshes (white and black): two draw calls instead of 88 */}
      {([false, true] as const).map((blk) => {
        const ids = keyIdx[blk ? 1 : 0];
        const lastId = { v: -1 };
        return (
          <instancedMesh
            key={blk ? 'b' : 'w'}
            ref={(m) => void (keyMeshes.current[blk ? 1 : 0] = m)}
            args={[undefined, undefined, ids.length]}
            material={blk ? mats().graphite : mats().ceramic}
            frustumCulled={false}
            onPointerDown={(e) => {
              if (e.instanceId === undefined) return;
              lastId.v = e.instanceId;
              press(keys[ids[e.instanceId]].midi)(e);
            }}
            onPointerMove={(e) => {
              if (e.instanceId === undefined || e.instanceId === lastId.v) return;
              lastId.v = e.instanceId;
              enter(keys[ids[e.instanceId]].midi)(e);
            }}
            onPointerOver={(e) => {
              if (e.instanceId === undefined) return;
              lastId.v = e.instanceId;
              enter(keys[ids[e.instanceId]].midi)(e);
            }}
            onPointerOut={() => {
              lastId.v = -1;
              document.body.style.cursor = '';
              hoverOut('piano');
            }}
          >
            <boxGeometry args={blk ? [WHITE_W * 0.56, 0.08, 0.5] : [WHITE_W * 0.94, 0.06, 0.82]} />
          </instancedMesh>
        );
      })}
      {/* light bars rising from the keys, Synthesia style */}
      <group rotation={[-0.42, 0, 0]} position={[0, 0, 0]}>
        <instancedMesh ref={glowMesh} args={[undefined, undefined, BARS]} frustumCulled={false} material={mistMats[1]} raycast={() => null}>
          <cylinderGeometry args={[0.5, 0.5, 1, 32, 1, true]} />
        </instancedMesh>
        <instancedMesh ref={barMesh} args={[undefined, undefined, BARS]} frustumCulled={false} material={mistMats[0]} raycast={() => null}>
          <cylinderGeometry args={[0.5, 0.5, 1, 32, 1, true]} />
        </instancedMesh>
        <points ref={sparkRef} geometry={sparks.geo} frustumCulled={false}>
          <pointsMaterial size={0.05} map={sparkTex} vertexColors transparent blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} sizeAttenuation />
        </points>
      </group>
      <pointLight ref={light} position={[0, 1.2, 0.4]} intensity={6} distance={6} color={ORCHID} />
    </group>
  );
}

export default function Playground() {
  return (
    <group>
      <Hall from={-108} to={-162} accent={ORCHID} width={14} height={7.5} wall="#160f22" floor="#100b18" ribEvery={1.8} lightEvery={3} caps={[{ z: -108, r: 3.1 }, { z: -158, r: 3.4 }]} />
      <pointLight position={[2, 3, -118]} intensity={30} distance={16} color="#f3e8ff" />
      <pointLight position={[2, 3, -131]} intensity={24} distance={16} color="#f3e8ff" />
      <pointLight position={[2, 3, -143]} intensity={26} distance={16} color="#f3e8ff" />
      <pointLight position={[2, 3, -155]} intensity={28} distance={16} color="#f3e8ff" />
      <pointLight position={[-3, -0.5, -138]} intensity={14} distance={24} color="#36F3D6" />
      <ChessBoard />
      <Piano />
      <Repertoire />
      <Badminton />
    </group>
  );
}
