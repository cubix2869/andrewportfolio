'use client';

import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useCube } from '@/stores/cubeStore';
import { useWorld, live } from '@/stores/worldStore';

/** floor area the shadow texture covers, in world units */
const SIZE = 7;
const RES = 256;
/** the light the shadow falls away from: mostly overhead, a little from the front right */
const LIGHT_DIR = new THREE.Vector3(-0.22, -1, -0.28).normalize();
const HALF = 0.49;
const CORNERS = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => new THREE.Vector3(x * HALF, y * HALF, z * HALF))));

/** Monotone-chain convex hull of 2D points (in place sort). */
function hull(pts: [number, number][]) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [];
  for (const p of pts) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
    lo.push(p);
  }
  const up: [number, number][] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop();
    up.push(p);
  }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/**
 * A soft shadow under the hero cube, cast from the cubies' real positions so it follows every
 * layer turn and tilt. Drawn into a small canvas instead of a shadow map, so no other material
 * in the scene has to change. Deepens while a solve plays.
 */
export default function CubeShadow({ cubies, floorY }: { cubies: MutableRefObject<(THREE.Group | null)[]>; floorY: number }) {
  const mesh = useRef<THREE.Mesh>(null);
  const { ctx, tex } = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = RES;
    const ctx = canvas.getContext('2d')!;
    const tex = new THREE.CanvasTexture(canvas);
    return { ctx, tex };
  }, []);
  const mat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: '#000', map: tex, transparent: true, depthWrite: false, opacity: 0.6 }),
    [tex],
  );
  useEffect(() => () => {
    tex.dispose();
    mat.dispose();
  }, [tex, mat]);
  const tmp = useMemo(() => ({ inv: new THREE.Matrix4(), m: new THREE.Matrix4(), p: new THREE.Vector3(), pts: [] as [number, number][], last: '' }), []);
  const strength = useRef(0.85);

  useFrame((_, dt) => {
    const m = mesh.current;
    const parent = m?.parent;
    if (!m || !parent) return;
    const visible = useWorld.getState().mode === 'cube' || live.station < 0.6;
    m.visible = visible;
    if (!visible) return;

    // stronger while Andrew (or the assisted solve) is turning the cube
    const s = useCube.getState();
    const solving = s.solveStart > 0 || s.queue.some((q) => q.record === 'auto' || !!q.stage);
    strength.current += ((solving ? 1 : 0.85) - strength.current) * (1 - Math.exp(-dt * 3));
    mat.opacity = strength.current;

    tmp.inv.copy(parent.matrixWorld).invert();
    const pts = tmp.pts;
    pts.length = 0;
    for (const g of cubies.current) {
      if (!g) continue;
      tmp.m.multiplyMatrices(tmp.inv, g.matrixWorld);
      for (const c of CORNERS) {
        const p = tmp.p.copy(c).applyMatrix4(tmp.m);
        const t = (p.y - floorY) / -LIGHT_DIR.y;
        pts.push([p.x + LIGHT_DIR.x * t, p.z + LIGHT_DIR.z * t]);
      }
    }
    if (pts.length < 3) return;
    const poly = hull(pts);
    const key = poly.map(([x, z]) => `${x.toFixed(3)},${z.toFixed(3)}`).join(';');
    if (key === tmp.last) return;
    tmp.last = key;

    // soft edge grows with the gap between cube and floor
    let minY = Infinity;
    for (const g of cubies.current) if (g) minY = Math.min(minY, tmp.p.setFromMatrixPosition(tmp.m.multiplyMatrices(tmp.inv, g.matrixWorld)).y);
    const gap = Math.max(0.05, minY - HALF - floorY);
    const px = RES / SIZE;
    const toPx = ([x, z]: [number, number]): [number, number] => [(x / SIZE + 0.5) * RES, (z / SIZE + 0.5) * RES];

    ctx.clearRect(0, 0, RES, RES);
    // shadowBlur works in every browser (ctx.filter doesn't): draw the shape off-canvas, keep its blurred shadow
    const pass = (blur: number, alpha: number, shrink: number) => {
      ctx.save();
      ctx.shadowColor = `rgba(255,255,255,${alpha})`;
      ctx.shadowBlur = blur;
      ctx.shadowOffsetX = RES * 2;
      ctx.beginPath();
      const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length;
      const cz = poly.reduce((a, p) => a + p[1], 0) / poly.length;
      poly.forEach(([x, z], i) => {
        const [u, v] = toPx([cx + (x - cx) * shrink, cz + (z - cz) * shrink]);
        if (i) ctx.lineTo(u - RES * 2, v);
        else ctx.moveTo(u - RES * 2, v);
      });
      ctx.closePath();
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.restore();
    };
    pass(gap * px * 1.4 + 10, 0.75, 1.04); // wide penumbra
    pass(gap * px * 0.45 + 3, 0.95, 0.88); // darker core where the cube is closest
    tex.needsUpdate = true;
  });

  return (
    <mesh ref={mesh} position={[0, floorY + 0.045, 0]} rotation={[-Math.PI / 2, 0, 0]} material={mat} renderOrder={1}>
      <planeGeometry args={[SIZE, SIZE]} />
    </mesh>
  );
}
