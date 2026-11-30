'use client';

import { useMemo } from 'react';
import * as THREE from 'three';

/** A soft round shadow texture, shared by every blob shadow in the world. */
let blobTex: THREE.CanvasTexture | null = null;
export function blobTexture() {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.35, 'rgba(0,0,0,0.75)');
  grad.addColorStop(0.7, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}

export function blobMaterial(opacity: number) {
  return new THREE.MeshBasicMaterial({ color: '#000', map: blobTexture(), transparent: true, depthWrite: false, opacity });
}

/**
 * A static contact shadow lying on a surface: `size` is [width, depth] in world units.
 * Cheap (one quad), so it never needs shadow maps.
 */
export default function SoftShadow({
  position,
  size,
  opacity = 0.6,
  rotation = 0,
}: {
  position: [number, number, number];
  size: [number, number];
  opacity?: number;
  rotation?: number;
}) {
  const mat = useMemo(() => blobMaterial(opacity), [opacity]);
  return (
    <mesh position={position} rotation={[-Math.PI / 2, 0, rotation]} scale={[size[0], size[1], 1]} material={mat} renderOrder={1} raycast={() => null}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  );
}
