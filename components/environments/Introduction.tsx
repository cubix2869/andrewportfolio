'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { addRim, addTileDome, flatStickerGeometry, studioEnv, SHAFT_FRAG, SHAFT_VERT } from '@/lib/studio';
import { FOCUS, type StationId } from '@/lib/cameraPaths';
import { goTo } from '@/components/world/ScrollDirector';
import { CUBE_BODY, mats, STICKER } from '@/lib/materials';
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
import { blobMaterial } from '@/components/objects/SoftShadow';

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

let miniCubeAssets: { body: THREE.BufferGeometry; sticker: THREE.BufferGeometry; bodyMat: THREE.Material; stickers: Record<string, THREE.Material> } | null = null;
function miniAssets() {
  if (miniCubeAssets) return miniCubeAssets;
  const stickers: Record<string, THREE.Material> = {};
  // the same polished-polymer tiles as the hero cube: dielectric, low roughness, controlled clear coat
  for (const k of Object.keys(STICKER)) {
    const c = STICKER[k as keyof typeof STICKER];
    stickers[k] = new THREE.MeshPhysicalMaterial({
      color: c,
      roughness: 0.28,
      clearcoat: 1,
      clearcoatRoughness: 0.2,
      emissive: c,
      emissiveIntensity: 0.06,
    });
    stickers[k].userData.env = 0.22;
  }
  // polished jet-black ABS, as on the hero cube
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: CUBE_BODY,
    metalness: 0,
    roughness: 0.3,
    clearcoat: 0.6,
    clearcoatRoughness: 0.16,
    ior: 1.5,
  });
  bodyMat.userData.env = 0.1;
  bodyMat.userData.noRim = true;
  miniCubeAssets = {
    body: new RoundedBoxGeometry(0.98, 0.98, 0.98, 3, 0.11),
    sticker: flatStickerGeometry(0.84, 0.12),
    bodyMat,
    stickers,
  };
  return miniCubeAssets;
}

/** A small copy of the hero cube: the same tight cubies, raised tiles and materials. */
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
  // a hollow case: the rim is the outline with an inset hole, so the soundboard, iron frame
  // and strings inside are visible under the open lid
  const c = new THREE.Vector2(0, 0.62);
  const inset = (k: number) => outline.getPoints(40).map((p) => p.clone().sub(c).multiplyScalar(k).add(c));
  const rimShape = new THREE.Shape(outline.getPoints(40));
  rimShape.holes.push(new THREE.Path(inset(0.93).reverse()));
  const body = new THREE.ExtrudeGeometry(rimShape, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.008, bevelSegments: 3, curveSegments: 40 });
  const bottom = new THREE.ShapeGeometry(new THREE.Shape(outline.getPoints(40)), 40);
  const board = new THREE.ShapeGeometry(new THREE.Shape(inset(0.93)), 40);
  // the cast-iron frame, with open "windows" so the soundboard shows through
  const plateShape = new THREE.Shape(inset(0.86));
  plateShape.holes.push(new THREE.Path(inset(0.55).map((p) => new THREE.Vector2(p.x - 0.06, p.y + 0.1)).reverse()));
  const plate = new THREE.ShapeGeometry(plateShape, 40);
  // the inner edge of the case at height y, for keeping the strings inside it
  const hole = inset(0.88);
  const rightAt = (y: number) => {
    let best = -0.5;
    for (let i = 0; i < hole.length; i++) {
      const a = hole[i];
      const b = hole[(i + 1) % hole.length];
      if ((a.y - y) * (b.y - y) > 0 || a.y === b.y) continue;
      best = Math.max(best, a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    return best;
  };
  const topAt = (x: number) => {
    let best = 0;
    for (let i = 0; i < hole.length; i++) {
      const a = hole[i];
      const b = hole[(i + 1) % hole.length];
      if ((a.x - x) * (b.x - x) > 0 || a.x === b.x) continue;
      best = Math.max(best, a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y));
    }
    return best;
  };
  void rightAt;
  // the lid hinges on the long straight (bass) side, so put that edge on x = 0
  const lidShape = new THREE.Shape(outline.getPoints(40).map((p) => new THREE.Vector2(p.x + 0.5, p.y)));
  const lid = new THREE.ExtrudeGeometry(lidShape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2, curveSegments: 40 });
  // polished ebony lacquer: near-black with crisp, mirror-like reflections
  const lacquer = new THREE.MeshPhysicalMaterial({ color: '#030304', roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02 });
  lacquer.userData.env = 0.5;
  lacquer.userData.noRim = true;
  // the case floor is seen from below as the piano floats
  const lacquerBoth = lacquer.clone();
  lacquerBoth.side = THREE.DoubleSide;
  lacquerBoth.userData = { ...lacquer.userData };
  const gold = new THREE.MeshStandardMaterial({ color: '#a9782f', metalness: 1, roughness: 0.3 });
  gold.userData.env = 0.9;
  const spruce = new THREE.MeshStandardMaterial({ color: '#c99d64', roughness: 0.55 });
  spruce.userData.env = 0.3;
  spruce.userData.noRim = true;
  const ivory = new THREE.MeshPhysicalMaterial({ color: '#efe9dc', roughness: 0.28, clearcoat: 0.5, clearcoatRoughness: 0.15 });
  ivory.userData.env = 0.4;
  ivory.userData.noRim = true;
  const ebony = new THREE.MeshPhysicalMaterial({ color: '#08080a', roughness: 0.3, clearcoat: 0.6 });
  ebony.userData.noRim = true;
  const string = new THREE.MeshStandardMaterial({ color: '#8d8a84', metalness: 1, roughness: 0.35 });
  string.userData.env = 0.5;
  string.userData.noRim = true;
  const felt = new THREE.MeshStandardMaterial({ color: '#5a1f2a', roughness: 0.95 });
  felt.userData.noRim = true;
  // strings fan from the keyboard end toward the tail, each ending at the case's inner edge
  const strings = Array.from({ length: 20 }, (_, i) => {
    const x = -0.4 + i * 0.042;
    const y0 = 0.16;
    const y1 = topAt(x) - 0.03;
    return { x, y0, len: Math.max(0.05, y1 - y0) };
  });
  return { body, bottom, board, plate, lid, lacquer, lacquerBoth, gold, spruce, ivory, ebony, string, felt, strings };
}

function GrandPiano() {
  const a = useMemo(() => (grand ??= makeGrand()), []);
  const H = 0.2;
  const whites = 21;
  const KW = 0.88 / whites;
  return (
    <group rotation={[0.38, -0.65, 0.05]} scale={0.82} position={[0, -0.1, 0.25]}>
      {/* case, with its tail running away from the keyboard */}
      <group rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.25, 0]}>
        <mesh geometry={a.body} material={a.lacquer} position={[0, 0, -H]} />
        <mesh geometry={a.bottom} material={a.lacquerBoth} position={[0, 0, -H]} />
        <mesh geometry={a.board} material={a.spruce} position={[0, 0, -0.15]} />
        <mesh geometry={a.plate} material={a.gold} position={[0, 0, -0.12]} />
        {a.strings.map((st, i) => (
          <mesh key={i} position={[st.x, st.y0 + st.len / 2, -0.1]} material={a.string}>
            <boxGeometry args={[0.006, st.len, 0.004]} />
          </mesh>
        ))}
        {/* damper felts across the strings, just behind the keys */}
        <mesh position={[-0.0, 0.2, -0.085]} material={a.felt}>
          <boxGeometry args={[0.84, 0.03, 0.02]} />
        </mesh>
        {/* open lid on its prop stick */}
        <group position={[-0.5, 0, 0.012]} rotation={[0, -0.62, 0]}>
          <mesh geometry={a.lid} material={a.lacquer} />
        </group>
        <mesh position={[0.3, 0.5, 0.23]} rotation={[Math.PI / 2, 0, 0]} material={a.lacquer}>
          <cylinderGeometry args={[0.008, 0.008, 0.46, 8]} />
        </mesh>
      </group>
      {/* music desk */}
      <mesh position={[0, 0.31, -0.06]} rotation={[-0.3, 0, 0]} material={a.lacquer}>
        <boxGeometry args={[0.5, 0.1, 0.01]} />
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
  const N = 105;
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

/** plinth top, and the portal light the shadows fall away from */
const PLINTH_TOP = -1.4;
const PORTAL_TOP = 2.15;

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
  const shadows = useRef<(THREE.Mesh | null)[]>([]);
  const shadowMats = useMemo(
    () =>
      OBJECTS.map(
        () => blobMaterial(0),
      ),
    [],
  );
  useEffect(() => () => shadowMats.forEach((m) => m.dispose()), [shadowMats]);
  const plinthX = narrow ? 0 : 0.55;

  // studio reflections for these five objects only (the rest of the world keeps its own lighting):
  // each material is cloned once and given a soft room environment map
  const { gl } = useThree();
  const env = useMemo(() => studioEnv(gl), [gl]);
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
          // upgrade to a physical material: a clear lacquer coat on the non-metals, fuller studio
          // reflections, and a cool rim light that rounds off every silhouette
          let cm: THREE.MeshPhysicalMaterial;
          if ((mat as THREE.Material).type === 'MeshPhysicalMaterial') cm = (mat as THREE.MeshPhysicalMaterial).clone();
          else {
            cm = new THREE.MeshPhysicalMaterial();
            THREE.MeshStandardMaterial.prototype.copy.call(cm, mat);
            const metal = mat.metalness > 0.5;
            cm.clearcoat = metal ? 0.25 : 0.7;
            cm.clearcoatRoughness = metal ? 0.2 : 0.1;
          }
          cm.envMap = env;
          cm.envMapIntensity = (mat.userData.env as number | undefined) ?? 0.8;
          // cube tiles keep their domed shading (clone() drops the shader hook); the rest get the rim
          if (mat.userData.dome) addTileDome(cm);
          else addRim(cm, '#8feaff', 0.3, 3);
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

      // its shadow on the plinth, cast from the light portal straight above:
      // closer objects leave a smaller, darker shadow; higher ones a wide, faint one
      const sh = shadows.current[i];
      if (sh) {
        const lz = Z - 0.3;
        // the portal is a broad light, so shadows spread out less than a point light's would
        const k = 1 + ((PORTAL_TOP - PLINTH_TOP) / Math.max(0.3, PORTAL_TOP - g.position.y) - 1) * 0.3;
        const sx = plinthX + (g.position.x - plinthX) * k;
        const sz = lz + (g.position.z - lz) * k;
        const gap = Math.max(0, g.position.y - PLINTH_TOP);
        // keep it on the plinth; fade it out toward the rim
        const r = Math.hypot(sx - plinthX, sz - lz);
        const edge = THREE.MathUtils.clamp((1.55 - r) / 0.35, 0, 1);
        sh.position.set(sx, PLINTH_TOP + 0.004 + i * 0.0005, sz);
        sh.scale.setScalar((0.55 + gap * 0.28) * g.scale.x);
        shadowMats[i].opacity = THREE.MathUtils.clamp(0.8 - gap * 0.15, 0.35, 0.75) * edge;
      }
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
      {OBJECTS.map((o, i) => (
        <mesh
          key={`${o.id}-shadow`}
          ref={(el) => void (shadows.current[i] = el)}
          rotation={[-Math.PI / 2, 0, 0]}
          material={shadowMats[i]}
          renderOrder={1}
          raycast={() => null}
        >
          <planeGeometry args={[1, 1]} />
        </mesh>
      ))}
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
