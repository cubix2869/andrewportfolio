'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';

/**
 * Keeps the number of active lights constant so three.js never recompiles every material when a
 * zone (and its lights) mounts or unmounts, which was a visible hitch on the way into each stop.
 * Each frame the point lights that can actually reach the area around the camera stay on, the
 * far-off ones are switched off, and idle placeholder lights (intensity 0) fill the remaining slots.
 * Shading cost also drops, since every lit pixel loops over a fixed, smaller set of lights.
 */
const POINT_SLOTS = 12;
const SPOT_SLOTS = 1;

function ancestorsVisible(o: THREE.Object3D, root: THREE.Object3D) {
  let p = o.parent;
  while (p && p !== root) {
    if (!p.visible) return false;
    p = p.parent;
  }
  return !!p;
}

export default function LightPool() {
  const scene = useThree((s) => s.scene);
  const pads = useMemo(() => {
    const point = Array.from({ length: POINT_SLOTS }, () => {
      const l = new THREE.PointLight('#000000', 0, 0.001);
      l.position.set(0, -500, 0);
      l.userData.poolPad = true;
      return l;
    });
    const spot = Array.from({ length: SPOT_SLOTS }, () => {
      const l = new THREE.SpotLight('#000000', 0, 0.001);
      l.position.set(0, -500, 0);
      l.userData.poolPad = true;
      return l;
    });
    return { point, spot };
  }, []);
  const lists = useRef<{ point: THREE.PointLight[]; spot: THREE.SpotLight[] }>({ point: [], spot: [] });
  const acc = useRef(1);
  const tmp = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    const g = new THREE.Group();
    [...pads.point, ...pads.spot].forEach((l) => g.add(l));
    pads.spot.forEach((l) => g.add(l.target));
    scene.add(g);
    return () => {
      scene.remove(g);
    };
  }, [scene, pads]);

  useFrame((state, dt) => {
    if ((window as unknown as { __noPool?: boolean }).__noPool) return;
    // rescan the scene for lights a few times a second (zones mount and unmount)
    acc.current += dt;
    if (acc.current > 0.3) {
      acc.current = 0;
      const point: THREE.PointLight[] = [];
      const spot: THREE.SpotLight[] = [];
      scene.traverse((o) => {
        if (o.userData.poolPad) return;
        if ((o as THREE.PointLight).isPointLight) point.push(o as THREE.PointLight);
        else if ((o as THREE.SpotLight).isSpotLight) spot.push(o as THREE.SpotLight);
      });
      lists.current = { point, spot };
    }
    const cam = state.camera.position;
    const pick = <T extends THREE.PointLight | THREE.SpotLight>(all: T[], padsOf: T[], slots: number) => {
      // how far each light's reach falls short of the camera: lower = more relevant
      const live = all.filter((l) => ancestorsVisible(l, scene));
      const scored = live.map((l) => {
        l.getWorldPosition(tmp);
        const reach = l.distance > 0 ? l.distance : 1e6;
        return { l, s: tmp.distanceTo(cam) - reach };
      });
      scored.sort((a, b) => a.s - b.s);
      const keep = new Set(scored.slice(0, slots).map((x) => x.l));
      for (const l of all) l.visible = keep.has(l);
      padsOf.forEach((p, i) => (p.visible = i < slots - keep.size));
    };
    pick(lists.current.point, pads.point, POINT_SLOTS);
    pick(lists.current.spot, pads.spot, SPOT_SLOTS);
  });

  return null;
}
