'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { live } from '@/stores/worldStore';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { effectiveQuality } from '@/stores/preferencesStore';

interface Props {
  from: number;
  to: number;
  /** colour at the entrance and at the destination */
  colorA: string;
  colorB: string;
  sides?: number;
  spacing?: number;
  /** radius profile: 0..1 along the tunnel → radius */
  profile?: (u: number) => number;
  floaters?: number;
  /** the ground the tunnel stands on: its frames are squashed so they sit on it, never sink into it.
   * null keeps round frames (for a tunnel that flares out to meet the rooms on either side) */
  floorY?: number | null;
}

/**
 * Each frame is an ellipse that keeps its full height above the axis but whose bottom stops just
 * on the floor: y' = yc + y * sy for a circle of radius r.
 */
function fit(r: number, floorY: number) {
  const rb = Math.min(r, -floorY - 0.03);
  return { yc: (r - rb) / 2, sy: (r + rb) / (2 * r) };
}

/**
 * Architectural tunnel: repeating polygonal frames built from instanced beams,
 * acrylic fins between them and light rails whose colour shifts toward the destination.
 * Frames counter-rotate slightly; scroll speed adds energy that settles back to rest.
 */
export default function Tunnel({
  from,
  to,
  colorA,
  colorB,
  sides = 8,
  spacing = 1.7,
  profile = (u) => 2.6 + Math.sin(u * Math.PI) * 0.9,
  floaters = 36,
  greeble = true,
  floorY: floorProp = -1.6,
}: Props & { greeble?: boolean }) {
  const round = floorProp === null;
  const floorY = round ? -1e4 : floorProp;
  const reduced = useReducedMotion();
  const count = Math.max(2, Math.floor(Math.abs(to - from) / spacing));
  const beams = useRef<THREE.InstancedMesh>(null);
  const fins = useRef<THREE.InstancedMesh>(null);
  const lights = useRef<THREE.InstancedMesh>(null);
  const bits = useRef<THREE.InstancedMesh>(null);
  const panels = useRef<THREE.InstancedMesh>(null);
  const q = effectiveQuality();
  const floaterCount = q === 'low' ? Math.floor(floaters / 3) : q === 'balanced' ? Math.floor(floaters / 1.5) : floaters;

  const beamMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#7d8898', metalness: 0.85, roughness: 0.35 }), []);
  const finMat = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: '#9fdcd6',
        transparent: true,
        opacity: 0.07,
        roughness: 0.1,
        metalness: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    [],
  );
  const lightMat = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false }), []);
  const bitMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.45, roughness: 0.3 }), []);
  const panelMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.8, roughness: 0.38 }), []);
  const panelCount = greeble ? count * sides * 3 : 0;

  const frames = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const u = i / (count - 1);
        return { z: from + (to - from) * u, r: profile(u), u, phase: (i % 2 ? 1 : -1) * (0.6 + (i % 3) * 0.2) };
      }),
    [count, from, to, profile],
  );

  const floaterData = useMemo(
    () =>
      Array.from({ length: floaterCount }, (_, i) => {
        const u = (i + 0.5) / floaterCount;
        const a = i * 2.39996;
        const rr = 0.9 + ((i * 7919) % 100) / 100 * 1.1;
        return {
          home: new THREE.Vector3(Math.cos(a) * rr, Math.max(floorY + 0.25, Math.sin(a) * rr), from + (to - from) * u),
          pos: new THREE.Vector3(),
          vel: new THREE.Vector3(),
          mass: 0.6 + (i % 4) * 0.4,
          spin: new THREE.Vector3((i % 5) - 2, (i % 3) - 1, 1).multiplyScalar(0.2),
          rot: new THREE.Euler(i, i * 0.7, 0),
          /** seconds left of free flight after a throw or hard shove (weak spring home) */
          free: 0,
          size: 0.06 + (i % 3) * 0.035,
        };
      }),
    [floaterCount, from, to],
  );

  const cA = useMemo(() => new THREE.Color(colorA), [colorA]);
  const cB = useMemo(() => new THREE.Color(colorB), [colorB]);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const tmpC = useMemo(() => new THREE.Color(), []);
  const energy = useRef(0);

  useLayoutEffect(() => {
    // until the camera comes near, every instance is collapsed; otherwise unset instances would
    // sit as unit boxes at the world origin, right inside the hero cube
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const m of [beams.current, fins.current, lights.current, bits.current]) {
      if (!m) continue;
      for (let i = 0; i < m.count; i++) m.setMatrixAt(i, zero);
      m.instanceMatrix.needsUpdate = true;
    }
    // machined wall: tiles of different depths between the frames, so the walls have relief
    const pm = panels.current;
    if (pm) {
      const d = new THREE.Object3D();
      const col = new THREE.Color();
      let k = 0;
      frames.forEach((fr, i) => {
        const side = 2 * (fr.r + 0.35) * Math.tan(Math.PI / sides);
        for (let s = 0; s < sides; s++) {
          for (let j = 0; j < 3; j++) {
            const h = Math.sin(i * 12.9898 + s * 78.233 + j * 37.719) * 43758.5453;
            const rnd = h - Math.floor(h);
            const depth = 0.06 + rnd * 0.34;
            const a = (s + 0.5) * ((2 * Math.PI) / sides);
            const r = fr.r + 0.45 - depth / 2;
            const f = fit(fr.r, floorY);
            d.position.set(Math.cos(a) * r, f.yc + Math.sin(a) * r * f.sy, fr.z + (to < from ? -1 : 1) * (j + 0.5) * (spacing / 3));
            d.rotation.set(0, 0, Math.atan2(Math.cos(a) * f.sy, -Math.sin(a)));
            d.scale.set(side * (0.78 + 0.12 * ((j + s) % 2)), depth, spacing / 3 - 0.06);
            d.updateMatrix();
            pm.setMatrixAt(k, d.matrix);
            col.set('#2a3442').lerp(new THREE.Color('#5b6b7e'), rnd * 0.8);
            if (rnd > 0.93) col.set('#36F3D6').multiplyScalar(0.55);
            pm.setColorAt(k, col);
            k++;
          }
        }
      });
      pm.instanceMatrix.needsUpdate = true;
      if (pm.instanceColor) pm.instanceColor.needsUpdate = true;
    }
    // floating cubies in muted sticker colours
    if (bits.current) {
      const pal = ['#ffffff', '#ffd500', '#c41e3a', '#ff5800', '#0051ba', '#009e60'].map((c) => new THREE.Color(c).lerp(new THREE.Color('#8a96a8'), 0.45));
      floaterData.forEach((_, i) => bits.current!.setColorAt(i, pal[i % pal.length]));
      if (bits.current.instanceColor) bits.current.instanceColor.needsUpdate = true;
    }
    floaterData.forEach((f) => f.pos.copy(f.home));
    if (lights.current) {
      frames.forEach((fr, i) => {
        for (let s = 0; s < 2; s++) {
          tmpC.copy(cA).lerp(cB, fr.u).multiplyScalar(1.4);
          lights.current!.setColorAt(i * 2 + s, tmpC);
        }
      });
      if (lights.current.instanceColor) lights.current.instanceColor.needsUpdate = true;
    }
  }, [frames, floaterData, cA, cB, tmpC]);

  // cursor physics for the floating cubies: sweep to shove them, press to grab, release to throw
  const hand = useMemo(
    () => ({
      ray: new THREE.Raycaster(),
      ndc: new THREE.Vector2(),
      prevNdc: new THREE.Vector2(),
      grabbed: -1,
      depth: 0,
      want: false,
      release: false,
      target: new THREE.Vector3(),
      prevTarget: new THREE.Vector3(),
      throwVel: new THREE.Vector3(),
      p: new THREE.Vector3(),
      q: new THREE.Vector3(),
      sweep: new THREE.Vector3(),
    }),
    [],
  );
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'CANVAS') hand.want = true;
    };
    const up = () => {
      hand.want = false;
      if (hand.grabbed >= 0) hand.release = true;
    };
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [hand]);

  useFrame((state, dt) => {
    dt = Math.min(dt, 1 / 20);
    const cam = state.camera.position;
    // skip work when far away
    const near = cam.z < Math.max(from, to) + 30 && cam.z > Math.min(from, to) - 30;
    if (!near) return;
    energy.current += (live.velocity - energy.current) * (1 - Math.exp(-dt * 3));
    const e = reduced ? 0 : energy.current;
    const time = state.clock.elapsedTime;
    const segLen = (2 * Math.PI) / sides;

    if (beams.current && fins.current && lights.current) {
      frames.forEach((fr, i) => {
        const rot = reduced ? 0 : Math.sin(time * 0.15 + i * 0.4) * 0.05 + fr.phase * (time * 0.02 + e * 0.6);
        const f = fit(fr.r, floorY);
        // polygon corners on the (squashed) frame; each beam spans two neighbouring corners
        const R = fr.r / Math.cos(segLen / 2);
        for (let s = 0; s < sides; s++) {
          const a0 = rot + (s - 0.5) * segLen;
          const a1 = a0 + segLen;
          const x0 = Math.cos(a0) * R;
          const y0 = f.yc + Math.sin(a0) * R * f.sy;
          const x1 = Math.cos(a1) * R;
          const y1 = f.yc + Math.sin(a1) * R * f.sy;
          dummy.position.set((x0 + x1) / 2, (y0 + y1) / 2, fr.z);
          dummy.rotation.set(0, 0, Math.atan2(y1 - y0, x1 - x0));
          dummy.scale.set(Math.hypot(x1 - x0, y1 - y0) * 1.02, 0.12, 0.22 + e * 0.15);
          dummy.updateMatrix();
          beams.current!.setMatrixAt(i * sides + s, dummy.matrix);
        }
        // acrylic fin rotated half a segment
        // the fin follows the frame's squashed shape (it stays upright so the squash stays vertical)
        dummy.position.set(0, f.yc, fr.z + spacing / 2);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(fr.r * 2, fr.r * 2 * f.sy, 1);
        dummy.updateMatrix();
        fins.current!.setMatrixAt(i, dummy.matrix);
        // two light rails low on each side
        for (let s = 0; s < 2; s++) {
          const a = rot - Math.PI / 2 + (s ? 0.6 : -0.6);
          dummy.position.set(Math.cos(a) * (fr.r - 0.08), f.yc + Math.sin(a) * (fr.r - 0.08) * f.sy, fr.z);
          dummy.rotation.set(0, 0, a);
          dummy.scale.set(0.04, 0.04, spacing * (0.45 + e * 0.5));
          dummy.updateMatrix();
          lights.current!.setMatrixAt(i * 2 + s, dummy.matrix);
        }
      });
      beams.current.instanceMatrix.needsUpdate = true;
      fins.current.instanceMatrix.needsUpdate = true;
      lights.current.instanceMatrix.needsUpdate = true;
    }

    // floating cubies: shoved by the passing camera and the cursor, grabbable and throwable,
    // knocking into each other, then drifting back home
    if (bits.current) {
      const H = hand;
      H.ndc.set(live.pointer.x, live.pointer.y);
      H.ray.setFromCamera(H.ndc, state.camera);
      const ro = H.ray.ray.origin;
      const rd = H.ray.ray.direction;
      // pointer sweep speed in world units at a typical depth, for shoves
      const sweepScale = 1 / Math.max(dt, 1e-3);

      // pick up the cubie under the cursor
      if (H.want && H.grabbed < 0) {
        H.want = false;
        let best = -1;
        let bestD = Infinity;
        floaterData.forEach((f, i) => {
          H.p.copy(f.pos).sub(ro);
          const along = H.p.dot(rd);
          if (along < 0.3 || along > 14) return;
          const off = H.q.copy(ro).addScaledVector(rd, along).distanceTo(f.pos);
          const reach = f.size * 1.6 + along * 0.025;
          if (off < reach && along < bestD) {
            bestD = along;
            best = i;
          }
        });
        if (best >= 0) {
          H.grabbed = best;
          H.depth = bestD;
          H.target.copy(ro).addScaledVector(rd, bestD);
          H.prevTarget.copy(H.target);
          H.throwVel.set(0, 0, 0);
          live.dragging = true;
          document.body.style.cursor = 'grabbing';
        }
      }
      if (H.grabbed >= 0) {
        H.prevTarget.copy(H.target);
        H.target.copy(ro).addScaledVector(rd, H.depth);
        // smoothed hand velocity becomes the throw
        H.q.copy(H.target).sub(H.prevTarget).multiplyScalar(sweepScale);
        H.throwVel.lerp(H.q, 1 - Math.exp(-dt * 18));
      }
      if (H.release && H.grabbed >= 0) {
        const f = floaterData[H.grabbed];
        f.vel.copy(H.throwVel).clampLength(0, 14);
        f.free = 4;
        H.grabbed = -1;
        H.release = false;
        live.dragging = false;
        document.body.style.cursor = '';
      }

      floaterData.forEach((f, i) => {
        if (i === H.grabbed) {
          // held: follow the cursor tightly, spinning with the hand's motion
          f.vel.copy(H.target).sub(f.pos).multiplyScalar(Math.min(1, dt * 22) / Math.max(dt, 1e-3));
          f.pos.addScaledVector(f.vel, dt);
        } else {
          const dx = f.pos.x - cam.x;
          const dy = f.pos.y - cam.y;
          const dz = f.pos.z - cam.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < 9) {
            const d = Math.sqrt(d2) + 0.001;
            const push = ((3 - d) / 3) * (4 + e * 10);
            f.vel.x += (dx / d) * push * dt / f.mass;
            f.vel.y += (dy / d) * push * dt / f.mass;
          }
          // cursor shove: cubies near the pointer ray get pushed aside and carried by the sweep
          if (!reduced) {
            H.p.copy(f.pos).sub(ro);
            const along = H.p.dot(rd);
            if (along > 0.3 && along < 12) {
              H.q.copy(ro).addScaledVector(rd, along);
              const off = H.q.distanceTo(f.pos);
              const R = 0.35 + along * 0.03;
              if (off < R) {
                const k = (1 - off / R) * (1 - off / R);
                H.p.copy(f.pos).sub(H.q).normalize();
                f.vel.addScaledVector(H.p, (k * 26 * dt) / f.mass);
                // carry along the pointer's sweep at this depth
                H.sweep.set((live.pointer.x - H.prevNdc.x) * along * 0.55, (live.pointer.y - H.prevNdc.y) * along * 0.35, 0)
                  .applyQuaternion(state.camera.quaternion)
                  .multiplyScalar(sweepScale);
                f.vel.addScaledVector(H.sweep, (k * 6 * dt) / f.mass);
                if (H.sweep.lengthSq() > 4) f.free = Math.max(f.free, 1.5);
              }
            }
          }
          // spring home: weak while in free flight, so a throw carries
          const spring = (f.free > 0 ? 0.25 : 3) / f.mass;
          f.vel.x += (f.home.x - f.pos.x) * spring * dt;
          f.vel.y += (f.home.y - f.pos.y) * spring * dt;
          f.vel.z += (f.home.z - f.pos.z) * spring * dt;
          f.vel.multiplyScalar(Math.exp(-dt * (f.free > 0 ? 0.7 : 2.2)));
          f.free = Math.max(0, f.free - dt);
          f.pos.addScaledVector(f.vel, dt);
          // bounce off the tunnel wall
          const rr = Math.hypot(f.pos.x, f.pos.y);
          const wall = 2.55;
          if (rr > wall) {
            const nx = f.pos.x / rr;
            const ny = f.pos.y / rr;
            f.pos.x = nx * wall;
            f.pos.y = ny * wall;
            const vn = f.vel.x * nx + f.vel.y * ny;
            if (vn > 0) {
              f.vel.x -= 1.6 * vn * nx;
              f.vel.y -= 1.6 * vn * ny;
            }
          }
        }
      });
      // cubies knock into one another
      for (let a = 0; a < floaterData.length; a++) {
        const A = floaterData[a];
        for (let b = a + 1; b < floaterData.length; b++) {
          const B = floaterData[b];
          const min = (A.size + B.size) * 0.85;
          H.p.copy(B.pos).sub(A.pos);
          const d = H.p.length();
          if (d >= min || d < 1e-5) continue;
          H.p.divideScalar(d);
          const overlap = min - d;
          const wa = a === H.grabbed ? 0 : 1 / A.mass;
          const wb = b === H.grabbed ? 0 : 1 / B.mass;
          if (wa + wb === 0) continue;
          A.pos.addScaledVector(H.p, (-overlap * wa) / (wa + wb));
          B.pos.addScaledVector(H.p, (overlap * wb) / (wa + wb));
          const rel = H.q.copy(B.vel).sub(A.vel).dot(H.p);
          if (rel < 0) {
            const j = (-1.5 * rel) / (wa + wb);
            A.vel.addScaledVector(H.p, -j * wa);
            B.vel.addScaledVector(H.p, j * wb);
            A.free = Math.max(A.free, 1);
            B.free = Math.max(B.free, 1);
          }
        }
      }
      H.prevNdc.copy(H.ndc);

      floaterData.forEach((f, i) => {
        // tumble with speed, settle to a slow idle spin
        const sp = f.vel.length();
        f.rot.x += (f.spin.x * 0.3 + f.vel.y * 1.6) * dt;
        f.rot.y += (f.spin.y * 0.3 + f.vel.x * 1.6) * dt;
        f.rot.z += (f.spin.z * 0.1 + sp * 0.4) * dt;
        dummy.position.copy(f.pos);
        if (!reduced && i !== hand.grabbed) dummy.position.y += Math.sin(time * 0.7 + i) * 0.05;
        dummy.rotation.copy(f.rot);
        dummy.scale.setScalar(f.size * (i === hand.grabbed ? 1.15 : 1));
        dummy.updateMatrix();
        bits.current!.setMatrixAt(i, dummy.matrix);
      });
      bits.current.instanceMatrix.needsUpdate = true;
    }
  });

  // the tunnel's own deck: a machined floor slab with cross slats under every frame, so there is
  // never open void below it where it crosses a gap between rooms
  const deck = useMemo(() => {
    const rMax = Math.max(...frames.map((f) => f.r));
    const len = Math.abs(to - from) + 9; // reaches into the halls on both sides: no gap of open floor
    return { w: rMax * 2 + 3, len, zc: (from + to) / 2 };
  }, [frames, from, to]);
  const deckMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#141a23', metalness: 0.6, roughness: 0.5 }), []);
  const slats = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = slats.current;
    if (!m) return;
    const d = new THREE.Object3D();
    frames.forEach((fr, i) => {
      d.position.set(0, floorY + 0.025, fr.z);
      d.scale.set(fr.r * 2 * 0.92, 0.05, 0.18);
      d.updateMatrix();
      m.setMatrixAt(i, d.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [frames, floorY]);

  return (
    <group>
      {!round && (
        <>
          {/* a solid slab, not a sheet, bridging the halls: no open air shows beneath the tunnel */}
          <mesh position={[0, floorY - 0.02 - 0.15, deck.zc]} material={deckMat}>
            <boxGeometry args={[deck.w, 0.3, deck.len]} />
          </mesh>
          <instancedMesh ref={slats} args={[undefined, undefined, frames.length]} material={beamMat} frustumCulled={false}>
            <boxGeometry args={[1, 1, 1]} />
          </instancedMesh>
        </>
      )}
      <instancedMesh ref={beams} args={[undefined, undefined, count * sides]} material={beamMat} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
      </instancedMesh>
      <instancedMesh ref={fins} args={[undefined, undefined, count]} material={finMat} frustumCulled={false}>
        <ringGeometry args={[0.36, 0.5, sides, 1]} />
      </instancedMesh>
      <instancedMesh ref={lights} args={[undefined, undefined, count * 2]} material={lightMat} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
      </instancedMesh>
      {panelCount > 0 && (
        <instancedMesh ref={panels} args={[undefined, undefined, panelCount]} material={panelMat} frustumCulled={false}>
          <boxGeometry args={[1, 1, 1]} />
        </instancedMesh>
      )}
      {floaterCount > 0 && (
        <instancedMesh ref={bits} args={[undefined, undefined, floaterCount]} material={bitMat} frustumCulled={false}>
          <boxGeometry args={[1, 1, 1]} />
        </instancedMesh>
      )}
    </group>
  );
}
