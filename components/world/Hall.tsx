'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

/**
 * Shared architecture for a chamber: floor slab with machined seams, ribbed side
 * walls, and ceiling light bars in the zone's accent. Each zone passes its own
 * materials/colours so the spaces feel related but distinct.
 */
export default function Hall({
  from,
  to,
  width = 13,
  height = 7,
  accent,
  wall = '#121826',
  floor = '#0d1119',
  ribEvery = 2,
  lightEvery = 4,
}: {
  from: number;
  to: number;
  width?: number;
  height?: number;
  accent: string;
  wall?: string;
  floor?: string;
  ribEvery?: number;
  lightEvery?: number;
}) {
  const len = Math.abs(to - from);
  const zc = (from + to) / 2;
  const ribs = Math.floor(len / ribEvery);
  const lights = Math.floor(len / lightEvery);
  const ribRef = useRef<THREE.InstancedMesh>(null);
  const lightRef = useRef<THREE.InstancedMesh>(null);
  const seamRef = useRef<THREE.InstancedMesh>(null);
  const y0 = -1.6;

  const wallMat = useMemo(() => new THREE.MeshStandardMaterial({ color: wall, metalness: 0.3, roughness: 0.7 }), [wall]);
  const floorMat = useMemo(() => new THREE.MeshStandardMaterial({ color: floor, metalness: 0.5, roughness: 0.45 }), [floor]);
  const ribMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#59647a', metalness: 0.85, roughness: 0.35 }), []);
  const lightMat = useMemo(() => new THREE.MeshBasicMaterial({ color: accent, toneMapped: false }), [accent]);
  const seamMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#1e2636' }), []);

  useLayoutEffect(() => {
    const d = new THREE.Object3D();
    for (let i = 0; i < ribs; i++) {
      const z = Math.max(from, to) - (i + 0.5) * ribEvery;
      for (let s = 0; s < 2; s++) {
        d.position.set((s ? 1 : -1) * (width / 2 - 0.15), y0 + height / 2, z);
        d.scale.set(0.3, height, 0.18);
        d.updateMatrix();
        ribRef.current?.setMatrixAt(i * 2 + s, d.matrix);
      }
    }
    for (let i = 0; i < lights; i++) {
      const z = Math.max(from, to) - (i + 0.5) * lightEvery;
      d.position.set(0, y0 + height - 0.05, z);
      d.scale.set(width * 0.55, 0.04, 0.08);
      d.updateMatrix();
      lightRef.current?.setMatrixAt(i, d.matrix);
    }
    const seams = Math.floor(len / 1.5);
    for (let i = 0; i < seams; i++) {
      const z = Math.max(from, to) - i * 1.5;
      d.position.set(0, y0 + 0.002, z);
      d.scale.set(width, 1, 0.02);
      d.updateMatrix();
      seamRef.current?.setMatrixAt(i, d.matrix);
    }
    for (const r of [ribRef, lightRef, seamRef]) if (r.current) r.current.instanceMatrix.needsUpdate = true;
  }, [from, to, width, height, ribs, lights, ribEvery, lightEvery, len, y0]);

  return (
    <group>
      <mesh position={[0, y0, zc]} rotation={[-Math.PI / 2, 0, 0]} material={floorMat}>
        <planeGeometry args={[width, len]} />
      </mesh>
      <mesh position={[0, y0 + height, zc]} rotation={[Math.PI / 2, 0, 0]} material={wallMat}>
        <planeGeometry args={[width, len]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(s * width) / 2, y0 + height / 2, zc]} rotation={[0, -s * (Math.PI / 2), 0]} material={wallMat}>
          <planeGeometry args={[len, height]} />
        </mesh>
      ))}
      <instancedMesh ref={ribRef} args={[undefined, undefined, ribs * 2]} material={ribMat}>
        <boxGeometry args={[1, 1, 1]} />
      </instancedMesh>
      <instancedMesh ref={lightRef} args={[undefined, undefined, lights]} material={lightMat}>
        <boxGeometry args={[1, 1, 1]} />
      </instancedMesh>
      <instancedMesh ref={seamRef} args={[undefined, undefined, Math.floor(len / 1.5)]} material={seamMat}>
        <boxGeometry args={[1, 0.001, 1]} />
      </instancedMesh>
    </group>
  );
}
