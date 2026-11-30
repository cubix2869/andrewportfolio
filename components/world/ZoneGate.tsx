'use client';

import { Suspense, useRef, useState, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import Skeleton3D from './Skeleton3D';

/**
 * Progressive loading: mounts a zone only when the camera is within range,
 * and unmounts it (disposing GPU resources) once it is far behind or ahead.
 * Exhibit state lives in stores, so revisiting restores it.
 */
export default function ZoneGate({
  center,
  range = 60,
  children,
  skeleton,
}: {
  center: number;
  range?: number;
  children: ReactNode;
  skeleton?: [number, number, number][];
}) {
  const [on, setOn] = useState(false);
  const acc = useRef(0);
  useFrame((state, dt) => {
    acc.current += dt;
    if (acc.current < 0.25) return;
    acc.current = 0;
    const d = Math.abs(state.camera.position.z - center);
    // hysteresis so we don't thrash at the boundary
    if (!on && d < range) setOn(true);
    else if (on && d > range + 25) setOn(false);
  });
  if (!on) return null;
  return <Suspense fallback={<Skeleton3D boxes={skeleton ?? [[0, 0, center]]} />}>{children}</Suspense>;
}
