'use client';

import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { playClick } from '@/lib/audio';

const BLADES = 9;

/**
 * Segmented mechanical aperture between zones. It irises open as the camera
 * approaches, so the next environment is visible through it before you cross.
 * Clicking it travels to the destination.
 */
export default function Portal({ z, accent, onEnter, label }: { z: number; accent: string; onEnter?: () => void; label: string }) {
  const reduced = useReducedMotion();
  const blades = useRef<THREE.Group[]>([]);
  const ringRef = useRef<THREE.Mesh>(null);
  const glow = useRef<THREE.MeshBasicMaterial>(null);
  const openness = useRef(0);
  const R = 3.3;

  const bladeGeo = useMemo(() => {
    // curved blade, pivoting at its outer end
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.quadraticCurveTo(-1.2, -1.4, -0.4, -3.4);
    s.lineTo(0.55, -3.1);
    s.quadraticCurveTo(-0.2, -1.4, 0.75, 0.1);
    s.lineTo(0, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 });
    return g;
  }, []);
  const bladeMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2a3344', metalness: 0.85, roughness: 0.35 }), []);
  const ringMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#8E9AAA', metalness: 0.9, roughness: 0.3 }), []);

  useFrame((state, dt) => {
    const cz = state.camera.position.z;
    const d = cz - z; // positive while approaching
    if (Math.abs(d) > 40) return;
    // open while the camera is within ~12 units on either side
    const target = THREE.MathUtils.clamp(1 - (Math.abs(d) - 3) / 11, 0, 1);
    openness.current += (target - openness.current) * (1 - Math.exp(-dt * (reduced ? 20 : 4)));
    const o = openness.current;
    blades.current.forEach((b, i) => {
      if (!b) return;
      const a = (i / BLADES) * Math.PI * 2;
      b.rotation.set(0, 0, a + o * 1.05);
    });
    if (ringRef.current && !reduced) ringRef.current.rotation.z += dt * 0.05;
    if (glow.current) glow.current.opacity = 0.25 + o * 0.6;
  });

  return (
    <group position={[0, 0, z]}>
      <mesh ref={ringRef} material={ringMat}>
        <torusGeometry args={[R + 0.15, 0.16, 12, 72]} />
      </mesh>
      <mesh>
        <torusGeometry args={[R + 0.42, 0.025, 6, 96]} />
        <meshBasicMaterial ref={glow} color={accent} transparent opacity={0.4} toneMapped={false} />
      </mesh>
      {Array.from({ length: BLADES }, (_, i) => {
        const a = (i / BLADES) * Math.PI * 2;
        return (
          <group key={i} position={[Math.cos(a) * R, Math.sin(a) * R, (i % 2) * 0.06]}>
            <group ref={(el) => void (el && (blades.current[i] = el))}>
              <mesh geometry={bladeGeo} material={bladeMat} />
            </group>
          </group>
        );
      })}
      {/* invisible hit disc for click-to-travel */}
      <mesh
        onClick={(e) => {
          e.stopPropagation();
          playClick(0.8, 0.12);
          onEnter?.();
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => (document.body.style.cursor = '')}
        userData={{ label }}
      >
        <ringGeometry args={[R - 0.2, R + 0.6, 48]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}
