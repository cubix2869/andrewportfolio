'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import SoftShadow from '@/components/objects/SoftShadow';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { live } from '@/stores/worldStore';
import { RoundedBox } from '@react-three/drei';
import Hall from '@/components/world/Hall';
import { FOCUS } from '@/lib/cameraPaths';
import { mats } from '@/lib/materials';
import { padColor } from '@/lib/glucose';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { playClick } from '@/lib/audio';

const MINT = '#5CF2C0';
const CYAN = '#46E6FF';

/* ------------------------------ shared looks ------------------------------ */

let looks: ReturnType<typeof makeLooks> | null = null;
function makeLooks() {
  return {
    shell: new THREE.MeshPhysicalMaterial({ color: '#e9edf3', roughness: 0.32, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.18 }),
    joint: new THREE.MeshStandardMaterial({ color: '#1c222d', roughness: 0.45, metalness: 0.8 }),
    glow: new THREE.MeshBasicMaterial({ color: CYAN, toneMapped: false }),
    glowMint: new THREE.MeshBasicMaterial({ color: MINT, toneMapped: false }),
    glass: new THREE.MeshPhysicalMaterial({
      color: '#e8fbff',
      roughness: 0.04,
      // thin glass at low opacity: a clear coat gives the same glints without transmission,
      // which re-rendered the whole scene a second time every frame
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      transparent: true,
      opacity: 0.32,
      ior: 1.5,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    lens: new THREE.MeshPhysicalMaterial({
      color: '#9fd8ff',
      roughness: 0.05,
      metalness: 0.2,
      iridescence: 1,
      iridescenceIOR: 1.5,
      transparent: true,
      opacity: 0.55,
    }),
    strap: new THREE.MeshStandardMaterial({ color: '#20262f', roughness: 0.8, side: THREE.DoubleSide }),
  };
}
const L = () => (looks ??= makeLooks());

const lineMat = (color: string, opacity = 0.9) =>
  new THREE.LineBasicMaterial({ color, transparent: true, opacity, toneMapped: false, depthWrite: false });

/* ------------------------------ CIELAB space ------------------------------ */

/** CIELAB (D65) to linear sRGB; null when the colour is outside the sRGB gamut. */
function labToLinear(Ls: number, a: number, b: number): [number, number, number] | null {
  const e = 6 / 29;
  const f = (t: number) => (t > e ? t * t * t : 3 * e * e * (t - 4 / 29));
  const fy = (Ls + 16) / 116;
  const X = 0.95047 * f(fy + a / 500);
  const Y = f(fy);
  const Z = 1.08883 * f(fy - b / 200);
  const r = 3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z;
  const g = -0.969266 * X + 1.8760108 * Y + 0.041556 * Z;
  const bl = 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z;
  const ok = (v: number) => v >= -0.002 && v <= 1.002;
  if (!ok(r) || !ok(g) || !ok(bl)) return null;
  const c = (v: number) => Math.min(1, Math.max(0, v));
  return [c(r), c(g), c(bl)];
}

const LAB_R = 0.82; // radius for |a|,|b| = 100
const LAB_H = 1.35; // height for L 0..100

export function LabSpace({ reduced, dome = false }: { reduced: boolean; dome?: boolean }) {
  const spin = useRef<THREE.Group>(null);
  const scan = useRef<THREE.Mesh>(null);
  const dots = useRef<THREE.InstancedMesh>(null);

  // the stage shows the CIELAB colour space; the glucose detail shows the colour dome from Andrew's
  // image instead: hue runs around the ring, saturation outward and lightness upward
  const points = useMemo(() => {
    const out: { p: [number, number, number]; c: [number, number, number] }[] = [];
    if (!dome) {
      for (let l = 15; l <= 95; l += 10)
        for (let a = -112; a <= 112; a += 14)
          for (let b = -112; b <= 112; b += 14) {
            const c = labToLinear(l, a, b);
            if (c) out.push({ p: [(a / 100) * LAB_R, ((l - 50) / 100) * LAB_H, (-b / 100) * LAB_R], c });
          }
      return out;
    }
    const col = new THREE.Color();
    const base = -LAB_H * 0.12;
    const R = LAB_R * 1.12;
    const H = LAB_H * 0.62;
    for (const shell of [0.42, 0.7, 1]) {
      for (let e = 0; e <= 84; e += shell === 1 ? 8 : 10) {
        const er = (e * Math.PI) / 180;
        const ring = Math.cos(er) * shell;
        const n = Math.max(1, Math.round(ring * (shell === 1 ? 40 : 30)));
        for (let i = 0; i < n; i++) {
          const h = (i + (e / 8) * 0.5) / n;
          const a = h * Math.PI * 2;
          const light = 0.12 + 0.78 * Math.sin(er) * 0.9 + 0.1 * shell;
          col.setHSL(h, 0.35 + 0.65 * shell, Math.min(0.92, light * (0.55 + 0.45 * shell)), THREE.SRGBColorSpace);
          out.push({
            p: [Math.cos(a) * ring * R, base + Math.sin(er) * shell * H, -Math.sin(a) * ring * R],
            c: [col.r, col.g, col.b],
          });
        }
      }
    }
    // the neutral axis: black at the base to white at the crown
    for (let k = 0; k <= 10; k++) {
      col.setHSL(0, 0, 0.04 + k * 0.085, THREE.SRGBColorSpace);
      out.push({ p: [0, base + (k / 10) * H, 0], c: [col.r, col.g, col.b] });
    }
    return out;
  }, [dome]);

  const dotMat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0.05 });
    // let each sphere carry a little of its own colour as light, so the space reads in the dark hall
    m.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )\n totalEmissiveRadiance += vColor.rgb * 0.8;\n#endif',
      );
    };
    return m;
  }, []);

  useLayoutEffect(() => {
    const m = dots.current;
    if (!m) return;
    const o = new THREE.Object3D();
    const col = new THREE.Color();
    points.forEach(({ p, c }, i) => {
      o.position.set(...p);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, col.setRGB(c[0], c[1], c[2], THREE.LinearSRGBColorSpace));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [points]);

  // hue ring with ticks every 30 degrees, axes for a*, b* and L*
  const { ring, ticks, axes } = useMemo(() => {
    const ringR = LAB_R * 1.22;
    const pos: number[] = [];
    const col: number[] = [];
    const n = 120;
    const c = new THREE.Color();
    for (let i = 0; i <= n; i++) {
      const h = (i / n) * Math.PI * 2;
      pos.push(Math.cos(h) * ringR, 0, -Math.sin(h) * ringR);
      const lin = labToLinear(70, Math.cos(h) * 40, Math.sin(h) * 40) ?? [1, 1, 1];
      c.setRGB(lin[0], lin[1], lin[2], THREE.LinearSRGBColorSpace);
      col.push(c.r * 1.6, c.g * 1.6, c.b * 1.6);
    }
    const ring = new THREE.BufferGeometry();
    ring.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    ring.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));

    const tp: number[] = [];
    for (let d = 0; d < 360; d += 10) {
      const h = (d * Math.PI) / 180;
      const len = d % 30 === 0 ? 0.09 : 0.04;
      tp.push(Math.cos(h) * ringR, 0, -Math.sin(h) * ringR, Math.cos(h) * (ringR + len), 0, -Math.sin(h) * (ringR + len));
    }
    const ticks = new THREE.BufferGeometry();
    ticks.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));

    const r = LAB_R * 1.12;
    const ap: number[] = [-r, 0, 0, r, 0, 0, 0, 0, -r, 0, 0, r, 0, -LAB_H * 0.55, 0, 0, LAB_H * 0.6, 0];
    for (let k = -100; k <= 100; k += 20) {
      if (k === 0) continue;
      const t = (k / 100) * LAB_R;
      ap.push(t, -0.018, 0, t, 0.018, 0, 0, -0.018, t, 0, 0.018, t);
    }
    const axes = new THREE.BufferGeometry();
    axes.setAttribute('position', new THREE.Float32BufferAttribute(ap, 3));
    return { ring, ticks, axes };
  }, []);

  useFrame((state, dt) => {
    if (reduced) return;
    if (spin.current) spin.current.rotation.y += dt * 0.12;
    if (scan.current) {
      const t = (Math.sin(state.clock.elapsedTime * 0.5) + 1) / 2;
      scan.current.position.y = (t - 0.5) * LAB_H * 0.85;
      const k = 1 - Math.abs(t - 0.5) * 2;
      scan.current.scale.setScalar(0.45 + 0.75 * Math.sqrt(Math.max(0, k)));
    }
  });

  return (
    <group rotation={[0.18, 0, 0]}>
      <group ref={spin} rotation={[0, -0.5, 0]}>
        <instancedMesh ref={dots} args={[undefined, undefined, points.length]} material={dotMat}>
          <sphereGeometry args={[dome ? 0.04 : 0.034, 12, 8]} />
        </instancedMesh>
        <group position={[0, -LAB_H * 0.12, 0]}>
          <primitive object={useMemo(() => new THREE.Line(ring, new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false })), [ring])} />
        </group>
        <lineSegments geometry={axes} material={useMemo(() => lineMat('#ffffff', 0.5), [])} />
        <mesh position={[0, LAB_H * 0.6, 0]} material={L().glow}>
          <coneGeometry args={[0.022, 0.06, 10]} />
        </mesh>
        <mesh ref={scan} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[LAB_R * 0.98, LAB_R * 1.01, 96]} />
          <meshBasicMaterial color={CYAN} transparent opacity={0.45} toneMapped={false} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
}

/* ------------------------------- test tubes ------------------------------- */

const TUBES = [0.04, 0.28, 0.5, 0.72, 0.96];
const TUBE_H = 0.62;
const TUBE_R = 0.052;
const BUBBLES = 28;

/**
 * Liquid in one tube. Its surface follows the effective gravity the tube feels (real gravity
 * minus the tube's own acceleration), through an underdamped spring, so spinning or tipping
 * the rack makes it tilt, slosh and settle. The surface is tilted in the vertex shader.
 */
const LIQ_R = TUBE_R * 0.86;
function sloshMaterial(base: THREE.Material, slope: { value: THREE.Vector2 }) {
  base.onBeforeCompile = (sh) => {
    sh.uniforms.uSlope = slope;
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'uniform vec2 uSlope;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n if (position.y > 0.0) transformed.y += uSlope.x * position.x + uSlope.y * position.z;');
  };
  base.customProgramCacheKey = () => 'slosh';
  return base;
}
function Liquid({ color, fill, reduced }: { color: THREE.Color; fill: number; reduced: boolean }) {
  const g = useRef<THREE.Group>(null);
  const st = useMemo(
    () => ({
      slope: { value: new THREE.Vector2() },
      vel: new THREE.Vector2(),
      p: new THREE.Vector3(),
      prev: new THREE.Vector3(),
      v: new THREE.Vector3(),
      prevV: new THREE.Vector3(),
      a: new THREE.Vector3(),
      n: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      init: false,
    }),
    [],
  );
  const mats3 = useMemo(() => {
    const side = sloshMaterial(new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1, roughness: 0.2, transparent: true, opacity: 0.92, side: THREE.DoubleSide }), st.slope);
    const bottom = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1, roughness: 0.2, transparent: true, opacity: 0.92 });
    const top = sloshMaterial(new THREE.MeshBasicMaterial({ color: color.clone().lerp(new THREE.Color('#ffffff'), 0.45), toneMapped: false, transparent: true, opacity: 0.9, side: THREE.DoubleSide }), st.slope);
    return { side, bottom, top };
  }, [color, st]);
  // geometry centred on the surface height, so "y > 0" picks out the top ring
  const geos = useMemo(() => {
    const side = new THREE.CylinderGeometry(LIQ_R, LIQ_R, fill, 24, 1, true);
    const top = new THREE.CircleGeometry(LIQ_R, 24).rotateX(-Math.PI / 2).translate(0, 0.0001, 0);
    return { side, top };
  }, [fill]);
  useEffect(() => () => {
    Object.values(mats3).forEach((m) => m.dispose());
    geos.side.dispose();
    geos.top.dispose();
  }, [mats3, geos]);

  useFrame((_, rawDt) => {
    const grp = g.current;
    if (!grp || reduced) return;
    const dt = Math.min(rawDt, 1 / 30);
    grp.getWorldPosition(st.p);
    if (!st.init) {
      st.prev.copy(st.p);
      st.init = true;
    }
    st.v.subVectors(st.p, st.prev).divideScalar(Math.max(dt, 1e-3));
    st.a.subVectors(st.v, st.prevV).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 30);
    st.prev.copy(st.p);
    st.prevV.copy(st.v);
    // the surface lies perpendicular to (gravity - acceleration), seen in the tube's own frame
    st.n.set(0, 9.8, 0).add(st.a.multiplyScalar(0.7)).normalize();
    grp.getWorldQuaternion(st.q);
    st.n.applyQuaternion(st.q.invert());
    const ny = Math.max(0.35, st.n.y);
    const tx = -st.n.x / ny;
    const tz = -st.n.z / ny;
    // underdamped spring: overshoots, sloshes back, settles
    const s = st.slope.value;
    st.vel.x += ((tx - s.x) * 140 - st.vel.x * 5) * dt;
    st.vel.y += ((tz - s.y) * 140 - st.vel.y * 5) * dt;
    s.x += st.vel.x * dt;
    s.y += st.vel.y * dt;
    // never higher than the rim or lower than the bottom
    const lim = Math.min((TUBE_H - fill - 0.01) / LIQ_R, (fill - 0.02) / LIQ_R, 2.2);
    if (s.length() > lim) s.setLength(lim);
  });

  return (
    <group ref={g}>
      <mesh position={[0, fill / 2, 0]} geometry={geos.side} material={mats3.side} />
      <mesh rotation={[Math.PI, 0, 0]} material={mats3.bottom}>
        <sphereGeometry args={[LIQ_R, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      <mesh position={[0, fill, 0]} geometry={geos.top} material={mats3.top} />
    </group>
  );
}

function TestTubes({ reduced }: { reduced: boolean }) {
  const bubbles = useRef<THREE.InstancedMesh>(null);
  const seeds = useMemo(
    () => Array.from({ length: BUBBLES }, (_, i) => ({ tube: i % TUBES.length, x: (Math.random() - 0.5) * 0.05, z: (Math.random() - 0.5) * 0.05, speed: 0.06 + Math.random() * 0.08, off: Math.random() })),
    [],
  );
  const fills = [0.62, 0.74, 0.55, 0.8, 0.68];
  const o = useMemo(() => new THREE.Object3D(), []);

  useFrame((state) => {
    const m = bubbles.current;
    if (!m) return;
    const t = reduced ? 0 : state.clock.elapsedTime;
    seeds.forEach((s, i) => {
      const fill = fills[s.tube] * TUBE_H;
      const y = ((s.off + t * s.speed) % 1) * (fill - 0.06) + 0.04;
      o.position.set((s.tube - 2) * 0.17 + s.x * 0.6, y, s.z * 0.6);
      o.scale.setScalar(0.5 + (y / fill) * 0.6);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      {/* rack */}
      <RoundedBox args={[0.98, 0.05, 0.26]} radius={0.02} material={mats().darkMetal} position={[0, 0.025, 0]} />
      <RoundedBox args={[0.98, 0.035, 0.26]} radius={0.015} material={mats().darkMetal} position={[0, 0.36, 0]} />
      {[-0.47, 0.47].map((x) => (
        <mesh key={x} position={[x, 0.2, 0]} material={mats().titanium}>
          <boxGeometry args={[0.025, 0.34, 0.2]} />
        </mesh>
      ))}
      <mesh position={[0, 0.052, 0.131]} material={L().glowMint}>
        <boxGeometry args={[0.9, 0.006, 0.004]} />
      </mesh>
      {TUBES.map((level, i) => {
        const [r, g, b] = padColor(level);
        const c = new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
        const fill = fills[i] * TUBE_H;
        return (
          <group key={level} position={[(i - 2) * 0.17, 0.08, 0]}>
            {/* liquid that stays level and sloshes as the rack is spun or tipped */}
            <Liquid color={c} fill={fill} reduced={reduced} />
            {/* glass */}
            <mesh position={[0, TUBE_H / 2, 0]} material={L().glass}>
              <cylinderGeometry args={[TUBE_R, TUBE_R, TUBE_H, 28, 1, true]} />
            </mesh>
            <mesh rotation={[Math.PI, 0, 0]} material={L().glass}>
              <sphereGeometry args={[TUBE_R, 28, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
            </mesh>
            <mesh position={[0, TUBE_H, 0]} rotation={[Math.PI / 2, 0, 0]} material={mats().titanium}>
              <torusGeometry args={[TUBE_R * 1.08, 0.008, 8, 28]} />
            </mesh>
          </group>
        );
      })}
      <instancedMesh ref={bubbles} args={[undefined, undefined, BUBBLES]} position={[0, 0.08, 0]}>
        <sphereGeometry args={[0.007, 8, 6]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.75} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/* ----------------------------- prosthetic hand ----------------------------- */

const FINGERS: { x: number; y: number; lens: number[] }[] = [
  { x: -0.135, y: 0.0, lens: [0.17, 0.11, 0.09] },
  { x: -0.045, y: 0.02, lens: [0.2, 0.13, 0.1] },
  { x: 0.045, y: 0.015, lens: [0.19, 0.12, 0.095] },
  { x: 0.13, y: -0.015, lens: [0.15, 0.1, 0.08] },
];

function Phalanx({ lens, depth, register, width }: { lens: number[]; depth: number; register: (g: THREE.Group | null) => void; width: number }) {
  const len = lens[depth];
  if (len === undefined) return null;
  const w = width * (1 - depth * 0.08);
  return (
    <group ref={register}>
      <mesh rotation={[0, 0, Math.PI / 2]} material={L().joint}>
        <cylinderGeometry args={[w * 0.42, w * 0.42, w * 1.05, 18]} />
      </mesh>
      <mesh rotation={[0, 0, Math.PI / 2]} material={L().glow}>
        <cylinderGeometry args={[w * 0.2, w * 0.2, w * 1.08, 14]} />
      </mesh>
      <RoundedBox args={[w, len * 0.86, w * 1.02]} radius={w * 0.38} smoothness={3} position={[0, len * 0.5, 0]} material={L().shell} />
      {/* sensor strip on the palm side */}
      <mesh position={[0, len * 0.5, w * 0.52]} material={L().glow}>
        <boxGeometry args={[w * 0.18, len * 0.5, 0.004]} />
      </mesh>
      <group position={[0, len, 0]}>
        <Phalanx lens={lens} depth={depth + 1} register={register} width={width} />
      </group>
    </group>
  );
}

function ProstheticHand({ reduced }: { reduced: boolean }) {
  const joints = useRef<{ g: THREE.Group; finger: number; depth: number }[]>([]);
  joints.current = [];
  const reg = (finger: number) => {
    let depth = 0;
    return (g: THREE.Group | null) => {
      if (g) joints.current.push({ g, finger, depth: depth++ });
    };
  };
  const wrist = useRef<THREE.Group>(null);
  const palm = useRef<THREE.Group>(null);
  const hi = useRef({ start: -1, k: 0 });
  const button = useRef<THREE.MeshBasicMaterial | null>(null);

  // the palm button: the hand opens and waves hello
  const press = () => {
    hi.current.start = -2; // stamped with the clock on the next frame
    playClick(1.3, 0.12);
  };

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const h = hi.current;
    if (h.start === -2) h.start = t;
    const since = h.start < 0 ? 99 : t - h.start;
    const WAVE = 2.6;
    // ease into the open hand, hold it through the wave, ease back to the grasp
    const target = since < WAVE ? 1 : 0;
    h.k += (target - h.k) * (1 - Math.exp(-dt * (target ? 9 : 4)));
    for (const { g, finger, depth } of joints.current) {
      // a slow grasp that rolls from the little finger to the thumb
      const wave = reduced ? 0.25 : (Math.sin(t * 0.7 - finger * 0.45) + 1) / 2;
      const curl = 0.12 + wave * (finger === 4 ? 0.55 : 0.95);
      // waving: fingers straight, with a small loose flutter
      const open = 0.04 + (reduced ? 0 : Math.sin(t * 9 - finger * 0.6) * 0.05 * depth);
      g.rotation.x = (curl + (open - curl) * h.k) * (depth === 0 ? 0.9 : 1.15);
    }
    if (wrist.current) {
      const idle = reduced ? -0.45 : -0.45 + Math.sin(t * 0.25) * 0.18;
      // turn the palm to face the visitor while it waves
      wrist.current.rotation.y = idle + (-0.15 - idle) * h.k;
    }
    if (palm.current) {
      const swing = since < WAVE && !reduced ? Math.sin(since * 9) * 0.38 * Math.min(1, since * 4) * Math.min(1, (WAVE - since) * 3) : 0;
      palm.current.rotation.z = swing * h.k;
    }
    if (button.current) button.current.opacity = 0.75 + h.k * 0.25 + (reduced ? 0 : Math.sin(t * 2.2) * 0.12) * (1 - h.k);
  });

  return (
    <group>
      {/* stand */}
      <mesh position={[0, 0.2, 0]} material={mats().titanium}>
        <cylinderGeometry args={[0.03, 0.05, 0.4, 16]} />
      </mesh>
      <group ref={wrist} position={[0, 0.4, 0]} rotation={[0, -0.45, 0]}>
        {/* forearm socket */}
        <mesh position={[0, 0.17, 0]} material={L().shell}>
          <cylinderGeometry args={[0.13, 0.1, 0.34, 32]} />
        </mesh>
        {[0.1, 0.2].map((y) => (
          <mesh key={y} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]} material={L().glow}>
            <torusGeometry args={[0.122 - y * 0.06, 0.005, 8, 40]} />
          </mesh>
        ))}
        {/* wrist joint */}
        <mesh position={[0, 0.38, 0]} material={L().joint}>
          <cylinderGeometry args={[0.1, 0.12, 0.08, 28]} />
        </mesh>
        {/* palm: pivots at the wrist for the wave */}
        <group ref={palm} position={[0, 0.42, 0]}>
          <RoundedBox args={[0.36, 0.36, 0.12]} radius={0.05} smoothness={4} position={[0, 0.18, 0]} material={L().shell} />
          {/* the button in the middle of the palm: press it and the hand waves */}
          <mesh
            position={[0, 0.17, 0.061]}
            material={L().joint}
            userData={{ tap: press }}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'pointer';
            }}
            onPointerOut={() => (document.body.style.cursor = '')}
          >
            <circleGeometry args={[0.085, 40]} />
          </mesh>
          <mesh position={[0, 0.17, 0.062]}>
            <ringGeometry args={[0.07, 0.078, 48]} />
            <meshBasicMaterial ref={button} color="#5CF2C0" transparent toneMapped={false} />
          </mesh>
          <mesh position={[0, 0.36, 0]} rotation={[0, 0, Math.PI / 2]} material={L().joint}>
            <cylinderGeometry args={[0.035, 0.035, 0.36, 18]} />
          </mesh>
          {FINGERS.map((f, i) => (
            <group key={i} position={[f.x, 0.37 + f.y, 0]}>
              <Phalanx lens={f.lens} depth={0} register={reg(i)} width={0.074} />
            </group>
          ))}
          {/* thumb */}
          <group position={[-0.19, 0.08, 0.02]} rotation={[0.3, 0.5, 0.85]}>
            <Phalanx lens={[0.13, 0.1, 0.08]} depth={0} register={reg(4)} width={0.082} />
          </group>
        </group>
      </group>
    </group>
  );
}

/* -------------------------------- wearables -------------------------------- */

function useEcgTexture() {
  return useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 152;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return { c, tex };
  }, []);
}

function drawEcg(c: HTMLCanvasElement, t: number) {
  const x = c.getContext('2d');
  if (!x) return;
  x.fillStyle = '#04080c';
  x.fillRect(0, 0, c.width, c.height);
  // ring gauge
  x.lineWidth = 6;
  x.strokeStyle = 'rgba(70,230,255,0.15)';
  x.beginPath();
  x.arc(64, 50, 30, 0, Math.PI * 2);
  x.stroke();
  x.strokeStyle = CYAN;
  x.beginPath();
  x.arc(64, 50, 30, -Math.PI / 2, -Math.PI / 2 + Math.PI * 1.45);
  x.stroke();
  x.strokeStyle = MINT;
  x.beginPath();
  x.arc(64, 50, 21, -Math.PI / 2, -Math.PI / 2 + Math.PI * 0.9);
  x.stroke();
  // heartbeat trace
  x.lineWidth = 2.5;
  x.strokeStyle = '#ff5d7a';
  x.beginPath();
  for (let i = 0; i <= 128; i++) {
    const p = ((i / 128) * 2 + t * 0.9) % 1;
    let y = 0;
    if (p > 0.42 && p < 0.46) y = -(p - 0.42) * 700;
    else if (p >= 0.46 && p < 0.5) y = -28 + (p - 0.46) * 1100;
    else if (p >= 0.5 && p < 0.53) y = 16 - (p - 0.5) * 530;
    else if (p > 0.62 && p < 0.72) y = -Math.sin(((p - 0.62) / 0.1) * Math.PI) * 6;
    const yy = 118 + y;
    if (i === 0) x.moveTo(i, yy);
    else x.lineTo(i, yy);
  }
  x.stroke();
}

function Smartwatch({ reduced }: { reduced: boolean }) {
  const { c, tex } = useEcgTexture();
  const frame = useRef(0);
  useFrame((state) => {
    if (frame.current++ % 3 !== 0 && frame.current > 3) return;
    drawEcg(c, reduced ? 0.3 : state.clock.elapsedTime);
    tex.needsUpdate = true;
  });
  return (
    <group>
      <RoundedBox args={[0.26, 0.31, 0.07]} radius={0.05} smoothness={4} material={mats().darkMetal} />
      <mesh position={[0, 0, 0.0365]}>
        <planeGeometry args={[0.215, 0.255]} />
        <meshBasicMaterial map={tex} toneMapped={false} />
      </mesh>
      <mesh position={[0.135, 0.05, 0]} rotation={[0, 0, Math.PI / 2]} material={mats().titanium}>
        <cylinderGeometry args={[0.022, 0.022, 0.025, 20]} />
      </mesh>
      {/* the strap: only the back half of a loop, so it leaves the top and bottom edges of the case
          and wraps round behind it (where the wrist would be); nothing passes in front of the screen */}
      <group position={[0, 0, -0.02]} scale={[1, 0.158, 0.26]}>
        <mesh rotation={[0, 0, Math.PI / 2]} material={L().strap}>
          <cylinderGeometry args={[1, 1, 0.2, 64, 1, true, Math.PI / 2, Math.PI]} />
        </mesh>
      </group>
    </group>
  );
}

function SmartRing() {
  return (
    <group rotation={[0.35, 0, 0.2]}>
      <mesh material={mats().titanium}>
        <torusGeometry args={[0.075, 0.019, 20, 64]} />
      </mesh>
      <mesh material={L().joint}>
        <torusGeometry args={[0.064, 0.008, 12, 64]} />
      </mesh>
      {[-0.35, 0, 0.35].map((a) => (
        <mesh key={a} position={[Math.sin(a) * 0.064, -Math.cos(a) * 0.064, 0]} material={L().glow}>
          <sphereGeometry args={[0.006, 10, 8]} />
        </mesh>
      ))}
    </group>
  );
}

function SmartGlasses() {
  return (
    <group>
      {[-0.11, 0.11].map((x) => (
        <group key={x} position={[x, 0, 0]}>
          <RoundedBox args={[0.19, 0.1, 0.022]} radius={0.01} smoothness={3} material={L().joint} />
          <mesh position={[0, 0, 0.012]} material={L().lens}>
            <planeGeometry args={[0.165, 0.078]} />
          </mesh>
        </group>
      ))}
      {/* waveguide display glowing in the right lens */}
      <mesh position={[0.15, 0.012, 0.014]} material={L().glow}>
        <planeGeometry args={[0.05, 0.022]} />
      </mesh>
      <mesh material={L().joint}>
        <boxGeometry args={[0.05, 0.018, 0.02]} />
      </mesh>
      {[-0.205, 0.205].map((x) => (
        <group key={x} position={[x, 0.02, -0.15]}>
          <RoundedBox args={[0.018, 0.026, 0.3]} radius={0.008} material={L().joint} />
          <mesh position={[x > 0 ? 0.0095 : -0.0095, 0, 0.06]} rotation={[0, Math.PI / 2, 0]} material={L().glowMint}>
            <planeGeometry args={[0.09, 0.004]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Floating({ children, position, phase, reduced, spin = 0.3, pad = 0.15 }: { children: React.ReactNode; position: [number, number, number]; phase: number; reduced: boolean; spin?: number; pad?: number }) {
  const g = useRef<THREE.Group>(null);
  useFrame((state) => {
    if (!g.current || reduced) return;
    const t = state.clock.elapsedTime + phase;
    g.current.position.y = position[1] + Math.sin(t * 0.9) * 0.025;
    g.current.rotation.y = Math.sin(t * 0.35) * spin;
  });
  return (
    <group>
      <group ref={g} position={position}>
        {children}
      </group>
      {/* emitter pad under each gadget */}
      <group position={[position[0], 0.012, position[2]]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} material={mats().darkMetal}>
          <circleGeometry args={[pad, 40]} />
        </mesh>
        <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} material={L().glow}>
          <ringGeometry args={[pad * 0.87, pad * 0.92, 48]} />
        </mesh>
        {/* the gadget's shadow on its pad */}
        <SoftShadow position={[0, 0.004, 0]} size={[pad * 1.75, pad * 1.75]} opacity={0.7} />
        <mesh position={[0, (position[1] - 0.15) / 2, 0]}>
          <cylinderGeometry args={[pad * 0.27, pad * 0.87, position[1] - 0.15, 32, 1, true]} />
          <meshBasicMaterial color={CYAN} transparent opacity={0.05} toneMapped={false} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
}

/* ------------------------------ drag to rotate ------------------------------ */

/**
 * Lets the visitor grab an exhibit and turn it: horizontal drags spin it with momentum,
 * vertical drags tilt it a little and it settles back upright on release.
 */
export function Spinnable({ children, hit }: { children: React.ReactNode; hit?: [number, number, number, number] }) {
  const g = useRef<THREE.Group>(null);
  const st = useRef({ drag: false, x: 0, y: 0, t: 0, ry: 0, rx: 0, vy: 0 });
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const s = st.current;
      if (!s.drag) return;
      const now = performance.now();
      const dt = Math.max(1, now - s.t) / 1000;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      s.ry += dx * 0.012;
      s.rx = THREE.MathUtils.clamp(s.rx + dy * 0.006, -0.6, 0.6);
      // velocity seeded from the last moves, for a natural release
      s.vy = s.vy * 0.4 + ((dx * 0.012) / dt) * 0.6;
      s.x = e.clientX;
      s.y = e.clientY;
      s.t = now;
    };
    const up = () => {
      const s = st.current;
      if (!s.drag) return;
      s.drag = false;
      if (performance.now() - s.t > 80) s.vy = 0;
      live.dragging = false;
      document.body.style.cursor = '';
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
    const s = st.current;
    if (!g.current) return;
    if (!s.drag) {
      s.ry += s.vy * dt;
      s.vy *= Math.exp(-dt * 2.2);
      s.rx += (0 - s.rx) * (1 - Math.exp(-dt * 3));
    }
    g.current.rotation.set(s.rx, s.ry, 0);
  });
  const down = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    // a button on the exhibit (like the hand's palm) takes the press instead of starting a spin
    const tap = e.intersections.find((i) => typeof i.object.userData.tap === 'function');
    if (tap) {
      (tap.object.userData.tap as () => void)();
      return;
    }
    const s = st.current;
    s.drag = true;
    s.x = e.clientX;
    s.y = e.clientY;
    s.t = performance.now();
    s.vy = 0;
    live.dragging = true;
    document.body.style.cursor = 'grabbing';
  };
  return (
    <group
      ref={g}
      onPointerDown={down}
      onPointerOver={(e) => {
        e.stopPropagation();
        if (!st.current.drag) document.body.style.cursor = 'grab';
      }}
      onPointerOut={() => {
        if (!st.current.drag) document.body.style.cursor = '';
      }}
    >
      {children}
      {hit && (
        <mesh position={[hit[0], hit[1], hit[2]]}>
          <sphereGeometry args={[hit[3], 12, 8]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

/* --------------------------------- stage --------------------------------- */

function Stage() {
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.CylinderGeometry(2.05, 2.15, 0.1, 6)), []);
  const rings = useMemo(() => {
    const p: number[] = [];
    for (const r of [0.6, 1.1, 1.6]) {
      for (let i = 0; i < 96; i++) {
        const a0 = (i / 96) * Math.PI * 2;
        const a1 = ((i + 1) / 96) * Math.PI * 2;
        if (i % 4 === 3) continue; // dashed
        p.push(Math.cos(a0) * r, 0, Math.sin(a0) * r, Math.cos(a1) * r, 0, Math.sin(a1) * r);
      }
    }
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
      p.push(Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6, Math.cos(a) * 1.9, 0, Math.sin(a) * 1.9);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    return g;
  }, []);
  return (
    <group>
      <mesh position={[0, -0.05, 0]} rotation={[0, Math.PI / 6, 0]} material={mats().obsidian}>
        <cylinderGeometry args={[2.05, 2.15, 0.1, 6]} />
      </mesh>
      <lineSegments position={[0, -0.05, 0]} rotation={[0, Math.PI / 6, 0]} geometry={edges} material={useMemo(() => lineMat(MINT, 0.95), [])} />
      <lineSegments position={[0, 0.003, 0]} geometry={rings} material={useMemo(() => lineMat(CYAN, 0.4), [])} />
      <mesh position={[0, -0.2, 0]} rotation={[0, Math.PI / 6, 0]} material={mats().darkMetal}>
        <cylinderGeometry args={[1.7, 1.5, 0.2, 6]} />
      </mesh>
    </group>
  );
}

function TechExhibit() {
  const [x, y, z] = FOCUS['work-lab'];
  const reduced = useReducedMotion();
  return (
    <group position={[x + 0.55, y - 0.95, z]}>
      <Stage />
      {/* soft contact shadows on the stage, from the hall lights above */}
      <SoftShadow position={[0.05, 0.006, -0.45]} size={[2.1, 2.1]} opacity={0.35} />
      <SoftShadow position={[1.35, 0.008, -0.05]} size={[0.8, 0.8]} opacity={0.75} />
      <group position={[0.05, 1.2, -0.45]}>
        <Spinnable hit={[0, 0, 0, 0.95]}>
          <LabSpace reduced={reduced} />
        </Spinnable>
      </group>
      {/* the rack rides a levitating platform over its own emitter pad, like the gadgets */}
      <Floating position={[-1.3, 0.3, 0.3]} phase={2.4} reduced={reduced} spin={0.12} pad={0.42}>
        <group rotation={[0, 0.35, 0]}>
          <Spinnable hit={[0, 0.3, 0, 0.5]}>
            <TestTubes reduced={reduced} />
          </Spinnable>
          <mesh position={[0, -0.025, 0]} material={mats().darkMetal}>
            <cylinderGeometry args={[0.46, 0.44, 0.04, 48]} />
          </mesh>
          <mesh position={[0, -0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} material={L().glow}>
            <ringGeometry args={[0.415, 0.43, 64]} />
          </mesh>
        </group>
      </Floating>
      <group position={[1.35, 0, -0.05]}>
        <Spinnable hit={[0, 0.8, 0, 0.42]}>
          <ProstheticHand reduced={reduced} />
        </Spinnable>
      </group>
      <Floating position={[-0.55, 0.48, 0.95]} phase={0} reduced={reduced}>
        <Spinnable hit={[0, 0, -0.08, 0.24]}>
          <Smartwatch reduced={reduced} />
        </Spinnable>
      </Floating>
      <Floating position={[0.12, 0.36, 1.15]} phase={1.7} reduced={reduced} spin={1.2}>
        <Spinnable hit={[0, 0, 0, 0.14]}>
          <SmartRing />
        </Spinnable>
      </Floating>
      <Floating position={[0.78, 0.46, 0.9]} phase={3.1} reduced={reduced}>
        <Spinnable hit={[0, 0, -0.08, 0.24]}>
          <SmartGlasses />
        </Spinnable>
      </Floating>
    </group>
  );
}

export default function BiomedicalLab() {
  return (
    <group>
      <Hall from={-70} to={-100} accent={MINT} width={13} height={7} wall="#0b1216" floor="#081014" lightEvery={3} caps={[{ z: -70, r: 3.1 }, { z: -100, r: 3.1 }]} />
      <pointLight position={[2, 3, -80]} intensity={26} distance={16} color="#e6f7ff" />
      <pointLight position={[2, 3, -90]} intensity={22} distance={16} color="#e6f7ff" />
      <pointLight position={[-3, 0, -86]} intensity={12} distance={20} color={MINT} />
      <pointLight position={[0.6, 1.4, -81.5]} intensity={10} distance={6} color={CYAN} />
      {/* a warm magenta counter-light so the exhibits read in more than one colour */}
      <pointLight position={[3.2, 1.2, -82]} intensity={9} distance={7} color="#ff4fd8" />
      <pointLight position={[-2.2, 1.6, -82.5]} intensity={8} distance={7} color="#7a6bff" />
      <TechExhibit />
    </group>
  );
}
