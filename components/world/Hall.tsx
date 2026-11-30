'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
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
  caps = [],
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
  /** end walls where a tunnel meets the hall: z of the wall and the tunnel's radius there */
  caps?: { z: number; r: number }[];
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
  const wallMatBoth = useMemo(() => new THREE.MeshStandardMaterial({ color: wall, metalness: 0.3, roughness: 0.7, side: THREE.DoubleSide }), [wall]);
  const floorMat = useMemo(() => new THREE.MeshStandardMaterial({ color: floor, metalness: 0.5, roughness: 0.45 }), [floor]);
  const ribMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#59647a', metalness: 0.85, roughness: 0.35 }), []);
  const lightMat = useMemo(() => new THREE.MeshBasicMaterial({ color: accent, toneMapped: false }), [accent]);
  const seamMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#1e2636' }), []);

  // end walls: a solid bulkhead with an opening just inside the tunnel's frames, ribbed like the side
  // walls, so nothing shows past the tunnel mouth
  const capData = useMemo(() => {
    const capRibEvery = 0.9;
    const geos: THREE.ShapeGeometry[] = [];
    const ribs: { x: number; y: number; h: number; z: number }[] = [];
    for (const c of caps) {
      const r = c.r * 0.84;
      // same squash the tunnel uses so its frames sit on the floor
      const rb = Math.min(c.r, -y0 - 0.03);
      const yc = (c.r - rb) / 2;
      const sy = (c.r + rb) / (2 * c.r);
      const holeTop = (x: number) => (Math.abs(x) >= r ? y0 : yc + Math.sqrt(r * r - x * x) * sy);
      const outer = new THREE.Shape();
      outer.moveTo(-width / 2, y0);
      outer.lineTo(width / 2, y0);
      outer.lineTo(width / 2, y0 + height);
      outer.lineTo(-width / 2, y0 + height);
      outer.lineTo(-width / 2, y0);
      const hole = new THREE.Path();
      const n = 40;
      let started = false;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const x = Math.cos(a) * r;
        const y = Math.max(y0 + 0.02, yc + Math.sin(a) * r * sy);
        if (!started) hole.moveTo(x, y);
        else hole.lineTo(x, y);
        started = true;
      }
      outer.holes.push(hole);
      const g = new THREE.ShapeGeometry(outer, 1);
      g.translate(0, 0, c.z);
      geos.push(g);
      const count = Math.floor(width / capRibEvery);
      for (let i = 0; i < count; i++) {
        const x = -width / 2 + (i + 0.5) * (width / count);
        const bottom = Math.abs(x) < r + 0.2 ? holeTop(Math.abs(x) < r ? x : Math.sign(x) * (r - 0.001)) + 0.15 : y0;
        const h = y0 + height - bottom;
        if (h > 0.2) ribs.push({ x, y: bottom + h / 2, h, z: c.z });
      }
    }
    return { geos, ribs };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(caps), width, height, y0]);
  useEffect(() => () => capData.geos.forEach((g) => g.dispose()), [capData]);
  const capRibRef = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const d = new THREE.Object3D();
    capData.ribs.forEach((rb, i) => {
      // ribs face into the hall they belong to
      const inward = rb.z === Math.max(from, to) ? -1 : 1;
      d.position.set(rb.x, rb.y, rb.z + inward * 0.09);
      d.scale.set(0.3, rb.h, 0.18);
      d.updateMatrix();
      capRibRef.current?.setMatrixAt(i, d.matrix);
    });
    if (capRibRef.current) capRibRef.current.instanceMatrix.needsUpdate = true;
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
  }, [from, to, width, height, ribs, lights, ribEvery, lightEvery, len, y0, capData]);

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
      {capData.geos.map((g, i) => (
        <mesh key={i} geometry={g} material={wallMatBoth} />
      ))}
      {capData.ribs.length > 0 && (
        <instancedMesh ref={capRibRef} args={[undefined, undefined, capData.ribs.length]} material={ribMat}>
          <boxGeometry args={[1, 1, 1]} />
        </instancedMesh>
      )}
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
