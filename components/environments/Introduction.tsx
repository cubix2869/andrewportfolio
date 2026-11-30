'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FOCUS, type StationId } from '@/lib/cameraPaths';
import { goTo } from '@/components/world/ScrollDirector';
import { mats, STICKER } from '@/lib/materials';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { useWorld } from '@/stores/worldStore';
import { enterCubeMode } from '@/components/interface/CubeHud';
import { pieceGeometries, shuttleGeometries } from '@/lib/pieces';
import { useExhibits, type Interest } from '@/stores/exhibitStore';
import { live } from '@/stores/worldStore';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { useNarrow } from '@/hooks/useNarrow';
import { playClick } from '@/lib/audio';
import Hall from '@/components/world/Hall';

const [, , Z] = FOCUS.about;

/** Each object has its own physical personality: mass, stiffness and how much it turns. */
/** Each object also links to its stop further along: clicking one flies the camera there. */
const OBJECTS: { id: Interest; mass: number; k: number; torque: number; to: StationId }[] = [
  { id: 'cube', mass: 1.2, k: 7, torque: 0.6, to: 'home' },
  { id: 'chess', mass: 2.2, k: 5, torque: 0.3, to: 'chess' },
  { id: 'piano', mass: 3, k: 4, torque: 0.2, to: 'piano' },
  { id: 'shuttle', mass: 0.4, k: 9, torque: 1.4, to: 'badminton' },
  { id: 'laptop', mass: 1.6, k: 6, torque: 0.4, to: 'work-lab' },
];

function roundedRect(size: number, r: number) {
  const s = new THREE.Shape();
  const h = size / 2;
  s.moveTo(-h + r, -h);
  s.lineTo(h - r, -h);
  s.quadraticCurveTo(h, -h, h, -h + r);
  s.lineTo(h, h - r);
  s.quadraticCurveTo(h, h, h - r, h);
  s.lineTo(-h + r, h);
  s.quadraticCurveTo(-h, h, -h, h - r);
  s.lineTo(-h, -h + r);
  s.quadraticCurveTo(-h, -h, -h + r, -h);
  return s;
}

let miniCubeAssets: { body: THREE.BufferGeometry; sticker: THREE.BufferGeometry; bodyMat: THREE.Material; stickers: Record<string, THREE.Material> } | null = null;
function miniAssets() {
  if (miniCubeAssets) return miniCubeAssets;
  const stickers: Record<string, THREE.Material> = {};
  // the six colours as dark, smoked shades so the cube sits quietly in the dark room
  const TECH: Record<string, string> = { U: '#4f5a68', D: '#6b5512', F: '#0a4530', B: '#132f5e', R: '#5e1420', L: '#6e320f' };
  for (const k of Object.keys(STICKER)) {
    const c = TECH[k] ?? STICKER[k as keyof typeof STICKER];
    stickers[k] = new THREE.MeshPhysicalMaterial({
      color: c,
      roughness: 0.22,
      metalness: 0.35,
      clearcoat: 0.7,
      clearcoatRoughness: 0.18,
      emissive: c,
      emissiveIntensity: 0.08,
      envMapIntensity: 0.6,
    });
  }
  miniCubeAssets = {
    body: new RoundedBoxGeometry(0.98, 0.98, 0.98, 3, 0.11),
    sticker: new THREE.ShapeGeometry(roundedRect(0.84, 0.12), 4),
    bodyMat: new THREE.MeshStandardMaterial({ color: '#06080d', metalness: 0.8, roughness: 0.3 }),
    stickers,
  };
  return miniCubeAssets;
}

/** A small copy of the hero cube: rounded cubies with the same glossy stickers. */
function MiniCube() {
  const a = miniAssets();
  const faces: [string, number, number, [number, number, number]][] = [
    // face, axis, sign, sticker rotation
    ['U', 1, 1, [-Math.PI / 2, 0, 0]],
    ['D', 1, -1, [Math.PI / 2, 0, 0]],
    ['F', 2, 1, [0, 0, 0]],
    ['B', 2, -1, [0, Math.PI, 0]],
    ['R', 0, 1, [0, Math.PI / 2, 0]],
    ['L', 0, -1, [0, -Math.PI / 2, 0]],
  ];
  const cubies: [number, number, number][] = [];
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) cubies.push([x, y, z]);
  return (
    <group scale={0.22} rotation={[0.5, -0.7, 0]}>
      {cubies.map((c) => (
        <group key={c.join()} position={[c[0] * 1.02, c[1] * 1.02, c[2] * 1.02]}>
          <mesh geometry={a.body} material={a.bodyMat} />
          {faces
            .filter(([, axis, sign]) => c[axis] === sign)
            .map(([f, axis, sign, r]) => {
              const p: [number, number, number] = [0, 0, 0];
              p[axis] = sign * 0.495;
              return <mesh key={f} geometry={a.sticker} material={a.stickers[f]} position={p} rotation={r} />;
            })}
        </group>
      ))}
    </group>
  );
}

/** Deep-space purple: dark nebula clouds, drawn once. */
let galaxyTex: THREE.CanvasTexture | null = null;
let starTex: THREE.CanvasTexture | null = null;
function galaxyTexture() {
  if (galaxyTex) return galaxyTex;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#140a28';
  g.fillRect(0, 0, 512, 512);
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const clouds = ['rgba(70,30,120,0.35)', 'rgba(40,24,96,0.35)', 'rgba(110,40,140,0.22)', 'rgba(25,40,110,0.3)'];
  for (let i = 0; i < 26; i++) {
    const x = rnd() * 512;
    const y = rnd() * 512;
    const r = 40 + rnd() * 140;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, clouds[i % clouds.length]);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 512, 512);
  }
  galaxyTex = new THREE.CanvasTexture(c);
  galaxyTex.colorSpace = THREE.SRGBColorSpace;
  galaxyTex.wrapS = galaxyTex.wrapT = THREE.RepeatWrapping;
  galaxyTex.repeat.set(3, 3);
  return galaxyTex;
}
/** Tiny stars that glow faintly through the lacquer. */
function galaxyStars() {
  if (starTex) return starTex;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 512, 512);
  let seed = 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 420; i++) {
    const a = rnd();
    g.fillStyle = `rgba(${200 + rnd() * 55},${200 + rnd() * 55},255,${0.15 + a * a * 0.85})`;
    const r = a > 0.97 ? 1.6 : 0.7;
    g.beginPath();
    g.arc(rnd() * 512, rnd() * 512, r, 0, Math.PI * 2);
    g.fill();
  }
  starTex = new THREE.CanvasTexture(c);
  starTex.colorSpace = THREE.SRGBColorSpace;
  starTex.wrapS = starTex.wrapT = THREE.RepeatWrapping;
  starTex.repeat.set(5, 5);
  return starTex;
}

/** A Staunton knight in a very dark galaxy-purple lacquer, on a dark felt pad. */
function Knight() {
  const g = pieceGeometries();
  const wood = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: '#ffffff',
        map: galaxyTexture(),
        emissive: '#ffffff',
        emissiveMap: galaxyStars(),
        emissiveIntensity: 1.6,
        metalness: 0.35,
        roughness: 0.22,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
        sheen: 0.6,
        sheenColor: new THREE.Color('#5b3a9a'),
        sheenRoughness: 0.4,
      }),
    [],
  );
  return (
    <group position={[0, -0.5, 0]} rotation={[0, -0.25, 0]} scale={1.1}>
      <mesh geometry={g.n} material={wood} />
      <mesh position={[0, 0.004, 0]}>
        <cylinderGeometry args={[0.2, 0.2, 0.008, 40]} />
        <meshStandardMaterial color="#120e1c" roughness={1} />
      </mesh>
    </group>
  );
}

/** A miniature grand piano: lacquered case with an open lid, gold plate and strings, keys and pedals. */
let grand: ReturnType<typeof makeGrand> | null = null;
function makeGrand() {
  const outline = new THREE.Shape();
  outline.moveTo(-0.5, 0);
  outline.lineTo(0.5, 0);
  outline.lineTo(0.5, 0.32);
  outline.bezierCurveTo(0.5, 0.78, 0.06, 0.72, 0.0, 1.12);
  outline.quadraticCurveTo(-0.05, 1.46, -0.33, 1.46);
  outline.quadraticCurveTo(-0.5, 1.46, -0.5, 1.28);
  outline.lineTo(-0.5, 0);
  const scaled = (k: number, dx = 0) => {
    const pts = outline.getPoints(40).map((p) => new THREE.Vector2(p.x * k + dx, 0.02 + p.y * k));
    return new THREE.Shape(pts);
  };
  const body = new THREE.ExtrudeGeometry(outline, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 3, curveSegments: 40 });
  const board = new THREE.ShapeGeometry(scaled(0.95), 40);
  const plate = new THREE.ShapeGeometry(scaled(0.82, -0.01), 40);
  // the lid hinges on the long straight (bass) side, so put that edge on x = 0
  const lidShape = new THREE.Shape(outline.getPoints(40).map((p) => new THREE.Vector2(p.x + 0.5, p.y)));
  const lid = new THREE.ExtrudeGeometry(lidShape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2, curveSegments: 40 });
  const lacquer = new THREE.MeshPhysicalMaterial({ color: '#07080b', roughness: 0.12, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.04 });
  const gold = new THREE.MeshStandardMaterial({ color: '#c39a45', metalness: 1, roughness: 0.32 });
  const spruce = new THREE.MeshStandardMaterial({ color: '#c8a273', roughness: 0.6 });
  const ivory = new THREE.MeshPhysicalMaterial({ color: '#f4f1ea', roughness: 0.3, clearcoat: 0.6 });
  const ebony = new THREE.MeshPhysicalMaterial({ color: '#0b0b0d', roughness: 0.35, clearcoat: 0.5 });
  const string = new THREE.MeshStandardMaterial({ color: '#d9d4c8', metalness: 1, roughness: 0.25 });
  return { body, board, plate, lid, lacquer, gold, spruce, ivory, ebony, string };
}

function GrandPiano() {
  const a = useMemo(() => (grand ??= makeGrand()), []);
  const H = 0.2;
  const whites = 21;
  const KW = 0.88 / whites;
  const strings = useMemo(() => Array.from({ length: 26 }, (_, i) => -0.4 + i * 0.033), []);
  return (
    <group rotation={[0.38, -0.65, 0.05]} scale={0.82} position={[0, -0.1, 0.25]}>
      {/* case, with its tail running away from the keyboard */}
      <group rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.25, 0]}>
        <mesh geometry={a.body} material={a.lacquer} position={[0, 0, -H]} />
        <mesh geometry={a.board} material={a.spruce} position={[0, 0, -0.07]} />
        <mesh geometry={a.plate} material={a.gold} position={[0, 0, -0.05]} />
        {strings.map((x, i) => (
          <mesh key={i} position={[x, 0.15 + (i / strings.length) * 0.55, -0.04]} material={a.string}>
            <boxGeometry args={[0.004, 0.32 + (1 - i / strings.length) * 0.75, 0.004]} />
          </mesh>
        ))}
        {/* open lid on its prop stick */}
        <group position={[-0.5, 0, 0.012]} rotation={[0, -0.62, 0]}>
          <mesh geometry={a.lid} material={a.lacquer} />
        </group>
        <mesh position={[0.3, 0.5, 0.23]} rotation={[Math.PI / 2, 0, 0]} material={a.lacquer}>
          <cylinderGeometry args={[0.008, 0.008, 0.46, 8]} />
        </mesh>
      </group>
      {/* music desk */}
      <mesh position={[0, 0.36, -0.18]} rotation={[-0.25, 0, 0]} material={a.lacquer}>
        <boxGeometry args={[0.62, 0.17, 0.012]} />
      </mesh>
      {/* keybed, keys and cheek blocks */}
      <mesh position={[0, 0.07, 0.09]} material={a.lacquer}>
        <boxGeometry args={[1.0, 0.05, 0.2]} />
      </mesh>
      {Array.from({ length: whites }, (_, i) => (
        <mesh key={i} position={[-0.44 + KW * (i + 0.5), 0.105, 0.1]} material={a.ivory}>
          <boxGeometry args={[KW * 0.92, 0.022, 0.15]} />
        </mesh>
      ))}
      {Array.from({ length: whites - 1 }, (_, i) => i)
        .filter((i) => [0, 1, 3, 4, 5].includes(i % 7))
        .map((i) => (
          <mesh key={i} position={[-0.44 + KW * (i + 1), 0.123, 0.065]} material={a.ebony}>
            <boxGeometry args={[KW * 0.55, 0.022, 0.09]} />
          </mesh>
        ))}
      {[-0.47, 0.47].map((x) => (
        <mesh key={x} position={[x, 0.11, 0.09]} material={a.lacquer}>
          <boxGeometry args={[0.055, 0.07, 0.2]} />
        </mesh>
      ))}
      {/* legs with brass casters, and the pedal lyre */}
      {(
        [
          [-0.43, -0.08],
          [0.43, -0.08],
          [-0.28, -1.28],
        ] as const
      ).map(([x, z]) => (
        <group key={`${x}${z}`} position={[x, -0.2, z]}>
          <mesh material={a.lacquer}>
            <cylinderGeometry args={[0.045, 0.03, 0.42, 16]} />
          </mesh>
          <mesh position={[0, -0.225, 0]} material={a.gold}>
            <sphereGeometry args={[0.028, 12, 10]} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, -0.16, -0.12]} material={a.lacquer}>
        <boxGeometry args={[0.1, 0.36, 0.03]} />
      </mesh>
      {[-0.035, 0, 0.035].map((x) => (
        <mesh key={x} position={[x, -0.36, -0.08]} material={a.gold}>
          <boxGeometry args={[0.018, 0.008, 0.07]} />
        </mesh>
      ))}
    </group>
  );
}

function Shuttle() {
  const g = useMemo(() => shuttleGeometries(), []);
  return (
    <group rotation={[0.4, 0, -0.9]} position={[0, -0.2, 0]}>
      <mesh geometry={g.cork}>
        <meshPhysicalMaterial color="#1c2230" roughness={0.35} metalness={0.4} clearcoat={1} clearcoatRoughness={0.1} />
      </mesh>
      <mesh geometry={g.tape}>
        <meshBasicMaterial color="#36F3D6" toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={g.skirt}>
        <meshPhysicalMaterial
          color="#9fe9ff"
          transparent
          opacity={0.55}
          roughness={0.2}
          metalness={0.1}
          iridescence={0.8}
          emissive="#36F3D6"
          emissiveIntensity={0.08}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh geometry={g.rim} material={mats().darkMetal} />
    </group>
  );
}

/** Code on the laptop screen: a few lines of syntax-coloured text, drawn once. */
let screenTex: THREE.CanvasTexture | null = null;
function laptopScreen() {
  if (screenTex) return screenTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 330;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 0, 330);
  bg.addColorStop(0, '#0d1220');
  bg.addColorStop(1, '#090c15');
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 330);
  // window chrome
  g.fillStyle = '#151b2b';
  g.fillRect(0, 0, 512, 26);
  ['#ff5f57', '#febc2e', '#28c840'].forEach((col, i) => {
    g.fillStyle = col;
    g.beginPath();
    g.arc(18 + i * 18, 13, 5, 0, Math.PI * 2);
    g.fill();
  });
  const palette = ['#CA7CFF', '#36F3D6', '#e8edf5', '#D9FA63', '#7fb2ff', '#9eacbe'];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let line = 0; line < 13; line++) {
    const y = 48 + line * 21;
    g.fillStyle = '#3a4458';
    g.fillRect(14, y - 7, 14, 7);
    let x = 40 + (line % 4 === 0 ? 0 : (1 + (line % 3)) * 18);
    const tokens = 2 + Math.floor(rnd() * 4);
    for (let t = 0; t < tokens && x < 480; t++) {
      const w = 20 + rnd() * 70;
      g.fillStyle = palette[Math.floor(rnd() * palette.length)];
      g.globalAlpha = 0.85;
      g.fillRect(x, y - 8, w, 8);
      x += w + 8;
    }
    g.globalAlpha = 1;
  }
  // cursor
  g.fillStyle = '#36F3D6';
  g.fillRect(40, 48 + 13 * 21 - 10, 3, 12);
  screenTex = new THREE.CanvasTexture(c);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  return screenTex;
}

let laptopGeo: { base: THREE.BufferGeometry; lid: THREE.BufferGeometry; key: THREE.BufferGeometry } | null = null;
let spaceGrey: THREE.MeshPhysicalMaterial | null = null;
const aluminium = () =>
  (spaceGrey ??= new THREE.MeshPhysicalMaterial({ color: '#2a3140', metalness: 0.85, roughness: 0.32, clearcoat: 0.4, clearcoatRoughness: 0.3 }));

/** A space-grey laptop, lid open, code on the screen. */
function Laptop() {
  const geo = useMemo(() => {
    if (!laptopGeo)
      laptopGeo = {
        base: new RoundedBoxGeometry(1.1, 0.06, 0.76, 4, 0.028),
        lid: new RoundedBoxGeometry(1.1, 0.72, 0.03, 4, 0.014),
        key: new RoundedBoxGeometry(0.062, 0.012, 0.062, 1, 0.008),
      };
    return laptopGeo;
  }, []);
  const keyRef = useRef<THREE.InstancedMesh>(null);
  const keyMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#15181e', roughness: 0.55, metalness: 0.1 }), []);
  const screenMat = useMemo(() => new THREE.MeshBasicMaterial({ map: laptopScreen(), toneMapped: false }), []);
  const COLS = 13;
  const ROWS = 5;
  useEffect(() => {
    const m = keyRef.current;
    if (!m) return;
    const d = new THREE.Object3D();
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        d.position.set((c - (COLS - 1) / 2) * 0.072, 0.034, -0.3 + r * 0.072);
        // wide space bar on the last row
        d.scale.set(r === ROWS - 1 && c > 3 && c < 9 ? (c === 6 ? 5.6 : 0) : 1, 1, 1);
        d.updateMatrix();
        m.setMatrixAt(r * COLS + c, d.matrix);
      }
    m.instanceMatrix.needsUpdate = true;
  }, []);
  return (
    <group rotation={[0.5, -0.95, 0.06]} position={[0, -0.25, 0]} scale={0.82}>
      <mesh geometry={geo.base} material={aluminium()} />
      {/* keyboard backlight glow and a cyan status light on the front edge */}
      <mesh position={[0, 0.031, -0.156]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.95, 0.36]} />
        <meshBasicMaterial color="#36F3D6" transparent opacity={0.16} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.0, 0.381]} material={mats().graphite}>
        <boxGeometry args={[0.16, 0.012, 0.004]} />
      </mesh>
      <mesh position={[0.45, 0.0, 0.381]}>
        <boxGeometry args={[0.03, 0.006, 0.003]} />
        <meshBasicMaterial color="#36F3D6" toneMapped={false} />
      </mesh>
      {[-0.556, 0.556].map((x) => (
        <group key={x}>
          {[-0.12, -0.04].map((z) => (
            <mesh key={z} position={[x, 0, z]} material={mats().graphite}>
              <boxGeometry args={[0.004, 0.016, 0.05]} />
            </mesh>
          ))}
        </group>
      ))}
      <instancedMesh ref={keyRef} args={[geo.key, keyMat, COLS * ROWS]} />
      {/* trackpad */}
      <mesh position={[0, 0.0305, 0.21]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.38, 0.22]} />
        <meshStandardMaterial color="#3a4252" metalness={0.8} roughness={0.22} />
      </mesh>
      {/* lid on its hinge, opened a little past upright */}
      <group position={[0, 0.03, -0.37]} rotation={[-0.32, 0, 0]}>
        <mesh geometry={geo.lid} material={aluminium()} position={[0, 0.36, -0.016]} />
        {/* glowing logo on the back of the lid */}
        <mesh position={[0, 0.38, -0.0325]} rotation={[0, Math.PI, 0]}>
          <circleGeometry args={[0.05, 32]} />
          <meshBasicMaterial color="#CA7CFF" transparent opacity={0.85} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0.36, 0.0005]}>
          <planeGeometry args={[1.06, 0.68]} />
          <meshStandardMaterial color="#05070b" roughness={0.2} metalness={0.3} />
        </mesh>
        <mesh position={[0, 0.375, 0.001]} material={screenMat}>
          <planeGeometry args={[1.0, 0.62]} />
        </mesh>
      </group>
    </group>
  );
}

const SHAPES: Record<Interest, () => React.ReactElement> = {
  cube: MiniCube,
  chess: Knight,
  piano: GrandPiano,
  shuttle: Shuttle,
  laptop: Laptop,
};

/** Wait for the camera to reach the hero, then enter puzzle mode. */
function openHeroCube() {
  const t0 = performance.now();
  const wait = () => {
    if (useWorld.getState().mode === 'cube') return;
    if (live.station < 0.04 || performance.now() - t0 > 3500) enterCubeMode();
    else requestAnimationFrame(wait);
  };
  requestAnimationFrame(wait);
}

/** Spatial introduction: six objects that stand for parts of my background. */

/**
 * A light portal hanging over the About objects: a machined metal collar with glowing seams,
 * a volumetric cone of light (bright at its edges and top, shot through with slow rays) with dust
 * drifting in it, a pool of light on the plinth, and a real spotlight that lights every object.
 */
const SHAFT_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const SHAFT_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uStrength;
  uniform vec3 uCore;
  uniform vec3 uEdge;
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    // a cone of lit air looks brightest where you look through the most of it: its silhouette edges
    float facing = abs(dot(normalize(vN), normalize(vV)));
    float edge = pow(1.0 - facing, 1.6);
    float body = 0.18 + edge * 0.9;
    // fades as it falls from the portal, with a little lift where it meets the plinth
    float fall = pow(vUv.y, 1.35) + smoothstep(0.08, 0.0, vUv.y) * 0.25;
    // slow god-rays sweeping around the cone
    float a = vUv.x * 6.2831853;
    float rays = 0.55 + 0.25 * sin(a * 9.0 + uTime * 0.35) + 0.2 * sin(a * 23.0 - uTime * 0.6);
    vec3 col = mix(uEdge, uCore, clamp(fall * 0.9 + (1.0 - edge) * 0.25, 0.0, 1.0));
    gl_FragColor = vec4(col, body * fall * rays * uStrength);
  }
`;

function LightPortal({ x, reduced }: { x: number; reduced: boolean }) {
  const top = 2.15;
  const floor = -1.4;
  const zc = Z - 0.3;
  const h = top - floor;
  const rings = useRef<THREE.Group>(null);
  const dust = useRef<THREE.Points>(null);

  const shaft = useMemo(
    () =>
      [0, 1].map(
        (k) =>
          new THREE.ShaderMaterial({
            vertexShader: SHAFT_VERT,
            fragmentShader: SHAFT_FRAG,
            uniforms: {
              uTime: { value: 0 },
              uStrength: { value: k ? 0.5 : 0.32 },
              uCore: { value: new THREE.Color(k ? '#ffffff' : '#e6fffb') },
              uEdge: { value: new THREE.Color(k ? '#7ff9e4' : '#36F3D6') },
            },
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: k ? THREE.FrontSide : THREE.DoubleSide,
            toneMapped: false,
          }),
      ),
    [],
  );
  const metal = useMemo(() => new THREE.MeshStandardMaterial({ color: '#202835', metalness: 0.95, roughness: 0.22 }), []);
  const bright = useMemo(() => new THREE.MeshStandardMaterial({ color: '#0b1a1c', emissive: '#36F3D6', emissiveIntensity: 2.6, metalness: 0.3, roughness: 0.4, toneMapped: false }), []);
  const white = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#e8fffb', emissiveIntensity: 3.2, toneMapped: false }), []);
  const lens = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(200,255,246,0.75)');
    grad.addColorStop(0.75, 'rgba(54,243,214,0.35)');
    grad.addColorStop(1, 'rgba(54,243,214,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  }, []);
  const pool = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, 'rgba(220,255,250,0.55)');
    grad.addColorStop(0.55, 'rgba(54,243,214,0.22)');
    grad.addColorStop(0.8, 'rgba(54,243,214,0.4)');
    grad.addColorStop(0.86, 'rgba(54,243,214,0.05)');
    grad.addColorStop(1, 'rgba(54,243,214,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  }, []);

  // motes of dust caught in the beam
  const N = 140;
  const dustGeo = useMemo(() => {
    const p = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const r = Math.sqrt(Math.random()) * 1.35;
      const a = Math.random() * Math.PI * 2;
      p.set([Math.cos(a) * r, Math.random() * h, Math.sin(a) * r], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    return g;
  }, [h]);
  const dustMat = useMemo(() => new THREE.PointsMaterial({ color: '#d8fff8', size: 0.022, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), []);

  const target = useMemo(() => {
    const o = new THREE.Object3D();
    o.position.set(x, floor, zc);
    return o;
  }, [x, zc]);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    shaft.forEach((m) => (m.uniforms.uTime.value = reduced ? 0 : t));
    if (reduced) return;
    if (rings.current) {
      rings.current.children[0].rotation.z = t * 0.18;
      rings.current.children[1].rotation.z = -t * 0.32;
    }
    const pos = dustGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < N; i++) {
      let y = pos.getY(i) - dt * (0.05 + (i % 7) * 0.01);
      if (y < 0) y += h;
      pos.setY(i, y);
      pos.setX(i, pos.getX(i) + Math.sin(t * 0.4 + i) * dt * 0.02);
    }
    pos.needsUpdate = true;
  });

  return (
    <group>
      <group ref={rings} position={[x, top, zc]} rotation={[Math.PI / 2, 0, 0]}>
        {/* outer collar: machined segments with a glowing seam between each */}
        <group>
          {Array.from({ length: 12 }, (_, i) => (
            <group key={i} rotation={[0, 0, (i / 12) * Math.PI * 2]}>
              <mesh material={metal}>
                <torusGeometry args={[1.5, 0.07, 14, 24, (Math.PI * 2) / 12 - 0.05]} />
              </mesh>
              <mesh position={[1.5, 0, 0.0]} material={bright}>
                <boxGeometry args={[0.16, 0.03, 0.16]} />
              </mesh>
            </group>
          ))}
        </group>
        {/* inner ring: a bright emissive band with three white nodes */}
        <group>
          <mesh material={bright}>
            <torusGeometry args={[1.28, 0.022, 12, 128]} />
          </mesh>
          {[0, 1, 2].map((i) => (
            <mesh key={i} position={[Math.cos((i / 3) * Math.PI * 2) * 1.28, Math.sin((i / 3) * Math.PI * 2) * 1.28, 0]} material={white}>
              <sphereGeometry args={[0.05, 20, 14]} />
            </mesh>
          ))}
        </group>
        {/* a white-hot lip on the underside, where the light leaves the portal */}
        <mesh position={[0, 0, 0.06]} material={white}>
          <torusGeometry args={[1.38, 0.01, 8, 128]} />
        </mesh>
        <mesh position={[0, 0, 0.05]} material={lens}>
          <circleGeometry args={[1.42, 64]} />
        </mesh>
      </group>
      {/* the cone of light: a wide outer veil and a brighter inner core */}
      <mesh position={[x, floor + h / 2, zc]} material={shaft[0]} raycast={() => null}>
        <cylinderGeometry args={[1.4, 1.75, h, 96, 1, true]} />
      </mesh>
      <mesh position={[x, floor + h / 2, zc]} material={shaft[1]} raycast={() => null}>
        <cylinderGeometry args={[0.9, 1.15, h, 96, 1, true]} />
      </mesh>
      <points ref={dust} geometry={dustGeo} material={dustMat} position={[x, floor, zc]} raycast={() => null} />
      {/* where it lands: a bright pool with a crisp cyan rim on the plinth */}
      <mesh position={[x, floor + 0.012, zc]} rotation={[-Math.PI / 2, 0, 0]} material={pool} raycast={() => null}>
        <circleGeometry args={[1.9, 64]} />
      </mesh>
      <primitive object={target} />
      <spotLight position={[x, top + 0.2, zc]} target={target} angle={0.6} penumbra={0.55} intensity={95} distance={9} decay={1.6} color="#e6fffb" />
      <pointLight position={[x, top - 0.4, zc]} intensity={6} distance={4} color="#36F3D6" />
    </group>
  );
}

export default function Introduction() {
  const reduced = useReducedMotion();
  const narrow = useNarrow();
  const interest = useExhibits((s) => s.interest);
  const groups = useRef<(THREE.Group | null)[]>([]);
  const sim = useRef(
    OBJECTS.map(() => ({ off: new THREE.Vector3(), vel: new THREE.Vector3(), spin: 0, spinV: 0 })),
  );

  const homes = useMemo(
    () =>
      OBJECTS.map((_, i) => {
        // a full ring, evenly spaced, starting at the top; on wide screens it sits in the right half
        const a = Math.PI / 2 + (i / OBJECTS.length) * Math.PI * 2;
        const [cx, cy, r] = narrow ? [0, 0.35, 1.15] : [0.55, 0.1, 1.02];
        return new THREE.Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, Z + Math.sin(a) * 0.25);
      }),
    [narrow],
  );

  const tmp = useMemo(() => new THREE.Vector3(), []);
  const tmp2 = useMemo(() => new THREE.Vector3(), []);

  // studio reflections for these five objects only (the rest of the world keeps its own lighting):
  // each material is cloned once and given a soft room environment map
  const { gl } = useThree();
  const env = useMemo(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const tex = pm.fromScene(room, 0.04).texture;
    pm.dispose();
    return tex;
  }, [gl]);
  useEffect(() => {
    const clones = new Map<THREE.Material, THREE.Material>();
    groups.current.forEach((g) =>
      g?.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.material || Array.isArray(m.material)) return;
        const mat = m.material as THREE.MeshStandardMaterial;
        if (!('envMap' in mat) || (mat as THREE.Material).type === 'MeshBasicMaterial') return;
        let c = clones.get(mat);
        if (!c) {
          const cm = mat.clone();
          cm.envMap = env;
          cm.envMapIntensity = 0.55;
          clones.set(mat, cm);
          c = cm;
        }
        m.material = c;
      }),
    );
    return () => clones.forEach((c) => c.dispose());
  }, [env, narrow]);

  useFrame((state, dt) => {
    dt = Math.min(dt, 1 / 30);
    const t = state.clock.elapsedTime;
    const near = Math.abs(state.camera.position.z - Z) < 20;
    if (!near) return;
    OBJECTS.forEach((o, i) => {
      const g = groups.current[i];
      if (!g) return;
      const s = sim.current[i];
      const home = homes[i];
      const selected = interest === o.id;
      // pointer proximity in screen space → repulsion force
      tmp.copy(home).add(s.off).project(state.camera);
      const dx = tmp.x - live.pointer.x;
      const dy = tmp.y - live.pointer.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.22 && !reduced) {
        const f = ((0.22 - d) / 0.22) * 6;
        s.vel.x += (dx / (d + 1e-3)) * f * dt / o.mass;
        s.vel.y += (dy / (d + 1e-3)) * f * dt / o.mass;
        s.spinV += f * o.torque * dt * Math.sign(dx || 1);
      }
      const target = selected ? tmp2.set(0, 0, 0.7) : tmp2.set(0, 0, 0);
      // spring toward rest (or toward the viewer when selected), with damping
      s.vel.addScaledVector(target.sub(s.off), (o.k / o.mass) * dt);
      s.vel.multiplyScalar(Math.exp(-dt * 3));
      s.off.addScaledVector(s.vel, dt);
      s.spinV += -s.spin * 2 * dt;
      s.spinV *= Math.exp(-dt * 1.5);
      s.spin += s.spinV * dt;
      g.position.copy(home).add(s.off);
      if (!reduced) g.position.y += Math.sin(t * (0.5 + i * 0.07) + i) * 0.05;
      g.rotation.y = s.spin + (selected && !reduced ? t * 0.8 : 0);
      const sc = selected ? 1.35 : interest ? 0.85 : 1;
      g.scale.lerp(tmp.setScalar(sc), 1 - Math.exp(-dt * 8));
    });
  });

  return (
    <group>
      <Hall from={-36} to={-58} accent="#8E9AAA" width={12} height={6.5} wall="#111723" />
      <pointLight position={[2, 2.5, Z + 4]} intensity={30} distance={14} color="#e8edf5" />
      <pointLight position={[-3, -1, Z - 2]} intensity={10} distance={10} color="#36F3D6" />
      <LightPortal x={narrow ? 0 : 0.55} reduced={reduced} />
      {/* a low plinth the objects hover above */}
      <mesh position={[narrow ? 0 : 0.55, -1.45, Z - 0.3]} material={mats().obsidian}>
        <cylinderGeometry args={[1.6, 1.7, 0.1, 64]} />
      </mesh>
      {OBJECTS.map((o, i) => {
        const Shape = SHAPES[o.id];
        return (
          <group
            key={o.id}
            ref={(el) => void (groups.current[i] = el)}
            position={homes[i]}
            onClick={(e) => {
              e.stopPropagation();
              playClick(1 + i * 0.1, 0.1);
              // a quick pop toward the viewer, then travel to that object's stop
              useExhibits.getState().set({ interest: o.id });
              document.body.style.cursor = '';
              setTimeout(() => {
                goTo(o.to);
                // the about cube is a doorway: fly back to the hero cube and pick it up
                if (o.id === 'cube') openHeroCube();
              }, reduced ? 0 : 220);
              setTimeout(() => useExhibits.getState().set({ interest: null }), 1400);
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'pointer';
            }}
            onPointerOut={() => (document.body.style.cursor = '')}
          >
            <Shape />
            {/* generous invisible hit volume */}
            <mesh>
              <sphereGeometry args={[0.42, 12, 8]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}
