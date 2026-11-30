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
  });

  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (!mesh.current) return;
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
  );
}
