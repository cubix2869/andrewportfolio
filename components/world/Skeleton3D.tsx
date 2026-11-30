'use client';

import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';

/** Structural placeholder shown while a zone's module loads: bounding volumes drawn as moving dashed outlines. */
export default function Skeleton3D({ boxes, size = [2.4, 1.6, 2.4] }: { boxes: [number, number, number][]; size?: [number, number, number] }) {
  const geo = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(...size)), [size]);
  const mat = useMemo(
    () => new THREE.LineDashedMaterial({ color: '#8E9AAA', dashSize: 0.18, gapSize: 0.12, transparent: true, opacity: 0.6 }),
    [],
  );
  const refs = useRef<THREE.LineSegments[]>([]);
  useFrame((state) => {
    mat.opacity = 0.35 + Math.sin(state.clock.elapsedTime * 3) * 0.2;
  });
  return (
    <group>
      {boxes.map((p, i) => (
        <lineSegments
          key={i}
          ref={(el) => {
            if (el) {
              el.computeLineDistances();
              refs.current[i] = el;
            }
          }}
          geometry={geo}
          material={mat}
          position={p}
        />
      ))}
    </group>
  );
}
