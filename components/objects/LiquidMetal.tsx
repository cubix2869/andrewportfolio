'use client';

import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { simplex3 } from '@/components/shaders/noise';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { live } from '@/stores/worldStore';
import { liquidTone, softTouch } from '@/lib/audio';

/**
 * Liquid-metal sculpture. Vertex shader displaces a dense sphere with slow
 * simplex noise; the cursor sends travelling ripples across the surface.
 * Normals are rebuilt from the displacement so reflections stay correct.
 */
const PINK = new THREE.Color('#ff5fb8');
const GREEN = new THREE.Color('#36F3D6');
const BLUE = new THREE.Color('#5b5cff');

export default function LiquidMetal({ radius = 1, position }: { radius?: number; position: [number, number, number] }) {
  const reduced = useReducedMotion();
  const mesh = useRef<THREE.Mesh>(null);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPointer: { value: new THREE.Vector3(0, 0, 1) },
      uRipple: { value: 0 },
      uRippleT: { value: 0 },
      uEnergy: { value: 0 },
    }),
    [],
  );
  const lastPoint = useRef(new THREE.Vector3());

  // a wisp of fog stirred up where the cursor moves over the sculpture, swirling around it as it fades
  const FOG = 26;
  const fogMat = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    for (let k = 0; k < 6; k++) {
      const x = 44 + Math.random() * 40;
      const y = 44 + Math.random() * 40;
      const r = 22 + Math.random() * 22;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.35)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 128, 128);
    }
    const tex = new THREE.CanvasTexture(c);
    return Array.from({ length: FOG }, () => new THREE.SpriteMaterial({ map: tex, color: '#ffffff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  }, []);
  const fog = useRef<(THREE.Sprite | null)[]>([]);
  const puffs = useMemo(() => Array.from({ length: FOG }, () => ({ age: 99, life: 2.6, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0.4, spin: 1 })), []);
  const nextPuff = useRef(0);
  const lastSpawn = useRef(0);
  const prevWorld = useRef(new THREE.Vector3());
  const centre = useMemo(() => new THREE.Vector3(), []);
  const spawn = (world: THREE.Vector3) => {
    if (reduced || !mesh.current) return;
    const now = performance.now();
    if (now - lastSpawn.current < 70) return;
    lastSpawn.current = now;
    mesh.current.getWorldPosition(centre);
    const slot = nextPuff.current;
    const p = puffs[slot];
    nextPuff.current = (nextPuff.current + 1) % FOG;
    const out = world.clone().sub(centre);
    // tint the wisp with the colour lighting that part of the sculpture:
    // pink on top, green on the left, blue on the right
    const n = out.clone().normalize();
    const wp = Math.max(0, n.y) ** 1.5;
    const wg = Math.max(0, -n.x) ** 1.5;
    const wb = Math.max(0, n.x) ** 1.5;
    const sum = wp + wg + wb || 1;
    const [a, b, d] = [wp / sum, wg / sum, wb / sum];
    fogMat[slot].color.setRGB(PINK.r * a + GREEN.r * b + BLUE.r * d, PINK.g * a + GREEN.g * b + BLUE.g * d, PINK.b * a + GREEN.b * b + BLUE.b * d);
    // start just off the surface, drift with the cursor's motion and outward a little
    p.p.copy(out).multiplyScalar(1.05 * radius / Math.max(out.length(), 1e-3));
    p.v.copy(world).sub(prevWorld.current).clampLength(0, 0.25).multiplyScalar(2.5).addScaledVector(out.normalize(), 0.12);
    p.age = 0;
    p.life = 2.2 + Math.random() * 1.2;
    p.s = 0.55 + Math.random() * 0.4;
    p.spin = Math.random() < 0.5 ? -1 : 1;
  };

  const material = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color: '#cdd6e2', metalness: 1, roughness: 0.18 });
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uTime; uniform vec3 uPointer; uniform float uRipple; uniform float uRippleT; uniform float uEnergy;
${simplex3}
float disp(vec3 n){
  float d = snoise(n*1.4 + vec3(0.0, uTime*0.18, uTime*0.11))*0.16;
  d += snoise(n*3.1 - uTime*0.07)*0.04*(1.0+uEnergy*2.0);
  float dist = acos(clamp(dot(n, normalize(uPointer)), -1.0, 1.0));
  d += sin(dist*11.0 - uRippleT*7.0) * exp(-dist*2.2) * uRipple * 0.12;
  return d;
}`,
        )
        .replace(
          '#include <beginnormal_vertex>',
          `vec3 n0 = normalize(position);
vec3 t0 = normalize(cross(n0, abs(n0.y) < 0.99 ? vec3(0.0,1.0,0.0) : vec3(1.0,0.0,0.0)));
vec3 b0 = cross(n0, t0);
float e = 0.01;
vec3 pC = n0*(1.0+disp(n0));
vec3 nT = normalize(n0 + t0*e); vec3 pT = nT*(1.0+disp(nT));
vec3 nB = normalize(n0 + b0*e); vec3 pB = nB*(1.0+disp(nB));
vec3 objectNormal = normalize(cross(pT - pC, pB - pC));
#ifdef USE_TANGENT
vec3 objectTangent = vec3( tangent.xyz );
#endif`,
        )
        .replace('#include <begin_vertex>', `vec3 transformed = pC * ${radius.toFixed(3)};`);
    };
    return m;
  }, [uniforms, radius]);

  useFrame((state, dt) => {
    const u = uniforms;
    if (!reduced) u.uTime.value += dt * (1 + live.velocity * 3);
    u.uRippleT.value += dt;
    u.uRipple.value *= Math.exp(-dt * 0.9);
    u.uEnergy.value += (live.velocity - u.uEnergy.value) * (1 - Math.exp(-dt * 2));
    if (mesh.current && !reduced) mesh.current.rotation.y += dt * 0.08;
    const fdt = Math.min(dt, 1 / 30);
    puffs.forEach((p, i) => {
      const sp = fog.current[i];
      if (!sp) return;
      p.age += fdt;
      const k = p.age / p.life;
      if (k >= 1) {
        fogMat[i].opacity = 0;
        sp.visible = false;
        return;
      }
      sp.visible = true;
      // swirl around the sculpture's vertical axis, drifting outward and upward as it thins
      const ang = p.spin * fdt * 0.55;
      const c = Math.cos(ang);
      const sn = Math.sin(ang);
      const x = p.p.x * c - p.p.z * sn;
      p.p.z = p.p.x * sn + p.p.z * c;
      p.p.x = x;
      p.p.addScaledVector(p.v, fdt);
      p.v.multiplyScalar(Math.exp(-fdt * 1.6));
      p.p.y += fdt * 0.05;
      // keep it from sinking into the metal
      const r = p.p.length();
      if (r < radius * 1.02) p.p.multiplyScalar((radius * 1.02) / r);
      sp.position.copy(p.p);
      sp.scale.setScalar(p.s * (1 + k * 1.6));
      // a soft rise, then a long fade: barely there
      fogMat[i].opacity = 0.1 * Math.sin(Math.PI * Math.min(1, k * 1.25)) * (1 - k);
    });
  });

  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (!mesh.current) return;
    spawn(e.point);
    prevWorld.current.copy(e.point);
    const local = mesh.current.worldToLocal(e.point.clone()).normalize();
    const moved = local.distanceTo(lastPoint.current);
    lastPoint.current.copy(local);
    uniforms.uPointer.value.copy(local);
    // sound follows the touch: speed sets loudness, height sets pitch
    if (moved > 0.004) liquidTone(moved * 6, (local.y + 1) / 2);
    if (moved > 0.02) {
      uniforms.uRipple.value = Math.min(1.4, uniforms.uRipple.value + moved * 2);
      if (uniforms.uRipple.value < 0.3) uniforms.uRippleT.value = 0;
    }
  };

  return (
    <>
    <group position={position}>
      {fogMat.map((m, i) => (
        <sprite key={i} ref={(el) => void (fog.current[i] = el)} material={m} visible={false} raycast={() => null} />
      ))}
    </group>
    <mesh
      ref={mesh}
      position={position}
      material={material}
      onPointerMove={onMove}
      onPointerDown={(e) => {
        onMove(e);
        if (mesh.current) softTouch((mesh.current.worldToLocal(e.point.clone()).normalize().y + 1) / 2);
        uniforms.uRipple.value = 1.4;
        uniforms.uRippleT.value = 0;
      }}
      onPointerOver={() => (document.body.style.cursor = 'pointer')}
      onPointerOut={() => (document.body.style.cursor = '')}
    >
      <icosahedronGeometry args={[1, 48]} />
    </mesh>
    </>
  );
}
