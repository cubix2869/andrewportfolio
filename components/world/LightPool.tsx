'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';

/**
 * Keeps the number of active lights steady so three.js doesn't recompile every material each time a
 * zone (and its lights) mounts or unmounts, which was a visible hitch on the way into each stop.
 * The lights that actually reach what's on screen stay on and far-off ones switch off. The count
 * only moves between two sizes: a small set for quiet stops like the home screen (each extra light
 * costs every lit pixel) and a larger set for the busy rooms, with idle placeholder lights
 * (intensity 0) filling any spare slots. Shrinking waits a moment so passing through doesn't flip it.
 */
const SIZES = { small: { point: 3, spot: 0 }, big: { point: 7, spot: 1 } };
const POINT_SLOTS = SIZES.big.point;
const SPOT_SLOTS = SIZES.big.spot;
const RELEVANT = 8; // a light counts as needed when its reach comes within 8 m of the view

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
  const focus = useMemo(() => new THREE.Vector3(), []);
  const size = useRef<'small' | 'big'>('big');
  const quietFor = useRef(0);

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
    // also measure from a point a few metres ahead, where the stop's objects sit
    state.camera.getWorldDirection(focus);
    focus.multiplyScalar(6).add(cam);
    const rank = <T extends THREE.PointLight | THREE.SpotLight>(all: T[]) =>
      all
        .filter((l) => ancestorsVisible(l, scene))
        .map((l) => {
          l.getWorldPosition(tmp);
          const reach = l.distance > 0 ? l.distance : 1e6;
          // how far the light's reach falls short of the camera or the view ahead: lower = more relevant
          return { l, s: Math.min(tmp.distanceTo(cam), tmp.distanceTo(focus)) - reach };
        })
        .sort((x, y) => x.s - y.s);
    const points = rank(lists.current.point);
    const spots = rank(lists.current.spot);
    const needBig = points.filter((x) => x.s < RELEVANT).length > SIZES.small.point || spots.some((x) => x.s < RELEVANT);
    if (needBig) {
      size.current = 'big';
      quietFor.current = 0;
    } else if (size.current === 'big') {
      quietFor.current += dt;
      if (quietFor.current > 1.5) size.current = 'small';
    }
    const slots = SIZES[size.current];
    const apply = <T extends THREE.PointLight | THREE.SpotLight>(all: T[], ranked: { l: T }[], padsOf: T[], n: number) => {
      const keep = new Set(ranked.slice(0, n).map((x) => x.l));
      for (const l of all) l.visible = keep.has(l);
      padsOf.forEach((p, i) => (p.visible = i < n - keep.size));
    };
    apply(lists.current.point, points, pads.point, slots.point);
    apply(lists.current.spot, spots, pads.spot, slots.spot);
  });

  return null;
}
