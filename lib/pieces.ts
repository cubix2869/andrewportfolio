import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Procedural, modern chess pieces: lathe profiles for the symmetric pieces and an
 * extruded, faceted head for the knight. Unit: one board square = 1.
 */
type P = [number, number][];

const lathe = (pts: P, seg = 40) =>
  new THREE.LatheGeometry(
    pts.map(([x, y]) => new THREE.Vector2(x, y)),
    seg,
  );

const BASE: P = [
  [0, 0],
  [0.36, 0],
  [0.37, 0.05],
  [0.33, 0.09],
  [0.3, 0.11],
];

function profile(rest: P): P {
  return [...BASE, ...rest];
}

let cache: Record<string, THREE.BufferGeometry> | null = null;

export function pieceGeometries() {
  if (cache) return cache;
  const pawn = lathe(
    profile([
      [0.2, 0.16],
      [0.13, 0.32],
      [0.17, 0.36],
      [0.1, 0.4],
      [0.15, 0.47],
      [0.155, 0.53],
      [0.12, 0.6],
      [0.0, 0.63],
    ]),
  );
  const rook = lathe(
    profile([
      [0.24, 0.16],
      [0.2, 0.22],
      [0.19, 0.56],
      [0.26, 0.6],
      [0.26, 0.76],
      [0.18, 0.76],
      [0.18, 0.7],
      [0.0, 0.7],
    ]),
    8,
  );
  const bishop = lathe(
    profile([
      [0.22, 0.16],
      [0.13, 0.36],
      [0.2, 0.42],
      [0.11, 0.46],
      [0.17, 0.6],
      [0.15, 0.72],
      [0.07, 0.82],
      [0.05, 0.86],
      [0.0, 0.88],
    ]),
  );
  const queen = lathe(
    profile([
      [0.24, 0.16],
      [0.14, 0.4],
      [0.22, 0.46],
      [0.13, 0.5],
      [0.16, 0.72],
      [0.24, 0.88],
      [0.17, 0.9],
      [0.08, 0.95],
      [0.06, 1.0],
      [0.0, 1.02],
    ]),
    24,
  );
  const kingBody = lathe(
    profile([
      [0.25, 0.16],
      [0.15, 0.42],
      [0.23, 0.48],
      [0.14, 0.52],
      [0.17, 0.82],
      [0.21, 0.9],
      [0.12, 0.96],
      [0.0, 0.97],
    ]),
  );
  const crossV = new THREE.BoxGeometry(0.06, 0.22, 0.06);
  crossV.translate(0, 1.07, 0);
  const crossH = new THREE.BoxGeometry(0.16, 0.06, 0.06);
  crossH.translate(0, 1.1, 0);
  const king = mergeGeometries([kingBody.toNonIndexed(), crossV.toNonIndexed(), crossH.toNonIndexed()]);

  // knight: a Staunton-style horse head (smooth side profile, extruded and bevelled) on a collared base
  const V = (x: number, y: number) => new THREE.Vector2(x, y);
  const head = new THREE.Shape();
  head.moveTo(-0.2, 0.2);
  head.lineTo(0.2, 0.2);
  // chest sweeping into the throat, then out to the jaw
  head.splineThru([V(0.19, 0.3), V(0.13, 0.42), V(0.12, 0.5), V(0.2, 0.55), V(0.32, 0.58)]);
  // muzzle and nose
  head.quadraticCurveTo(0.42, 0.6, 0.41, 0.67);
  head.quadraticCurveTo(0.4, 0.72, 0.33, 0.74);
  // bridge of the nose up to the forehead
  head.splineThru([V(0.24, 0.79), V(0.16, 0.86), V(0.13, 0.93)]);
  // ear
  head.lineTo(0.08, 1.06);
  head.quadraticCurveTo(0.03, 1.0, 0.0, 0.95);
  // poll and mane down the back of the neck
  head.splineThru([V(-0.1, 0.92), V(-0.19, 0.83), V(-0.25, 0.68), V(-0.27, 0.5), V(-0.25, 0.32), V(-0.2, 0.2)]);
  const headGeo = new THREE.ExtrudeGeometry(head, {
    depth: 0.16,
    curveSegments: 14,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.035,
    bevelSegments: 5,
  });
  headGeo.translate(0, 0, -0.08);
  // eyes: small domes either side of the head
  const eyes = [0.125, -0.125].map((z) => {
    const e = new THREE.SphereGeometry(0.028, 10, 8);
    e.translate(0.16, 0.8, z);
    return e.toNonIndexed();
  });
  const kBase = lathe(profile([[0.25, 0.15], [0.27, 0.18], [0.23, 0.22], [0.0, 0.22]]));
  const merged = mergeGeometries([kBase.toNonIndexed(), headGeo.toNonIndexed(), ...eyes]);
  // weld so the bevels shade smoothly instead of as facets
  merged.deleteAttribute('normal');
  merged.deleteAttribute('uv');
  const knight = mergeVertices(merged, 1e-4);

  for (const g of [pawn, rook, bishop, queen, king, knight]) g.computeVertexNormals();
  cache = { p: pawn, r: rook, b: bishop, q: queen, k: king, n: knight };
  return cache;
}

/**
 * Shuttlecock: rounded cork with a leather band, a skirt of 16 overlapping feathers on
 * shafts, and two thread rings. Cork at the origin, skirt along +y.
 * Returns { cork, skirt (feather vanes), rim (shafts and threads) }.
 */
export function shuttleGeometries() {
  // a full cork head: rounded leather-wrapped base below the feathers, a straight band,
  // and a ribbon of tape where the feathers are glued in
  const corkDome = new THREE.SphereGeometry(0.135, 36, 18, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  corkDome.scale(1, 1.15, 1);
  const corkBand = new THREE.CylinderGeometry(0.128, 0.135, 0.075, 36, 1, true);
  corkBand.translate(0, 0.0375, 0);
  const corkTop = new THREE.CircleGeometry(0.128, 36);
  corkTop.rotateX(-Math.PI / 2);
  corkTop.translate(0, 0.075, 0);
  const cork = mergeGeometries([corkDome.toNonIndexed(), corkBand.toNonIndexed(), corkTop.toNonIndexed()]);

  const N = 16;
  const baseR = 0.11;
  const topR = 0.34;
  const y0 = 0.06;
  const y1 = 0.7;
  const slant = Math.atan2(topR - baseR, y1 - y0);
  const len = Math.hypot(topR - baseR, y1 - y0);
  // one feather vane: narrow at the quill, widening to a rounded tip
  const vane = new THREE.Shape();
  vane.moveTo(-0.012, 0.18);
  vane.quadraticCurveTo(-0.06, 0.42, -0.07, len - 0.06);
  vane.quadraticCurveTo(-0.06, len + 0.01, 0, len + 0.005);
  vane.quadraticCurveTo(0.06, len + 0.01, 0.07, len - 0.06);
  vane.quadraticCurveTo(0.06, 0.42, 0.012, 0.18);
  vane.closePath();
  const vanes: THREE.BufferGeometry[] = [];
  const shafts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const m = new THREE.Matrix4()
      .makeRotationY(-a)
      .multiply(new THREE.Matrix4().makeTranslation(0, y0, baseR))
      .multiply(new THREE.Matrix4().makeRotationX(slant))
      .multiply(new THREE.Matrix4().makeRotationY(0.22)); // overlap like real feathers
    const v = new THREE.ShapeGeometry(vane, 6);
    v.applyMatrix4(m);
    vanes.push(v.toNonIndexed());
    const sh = new THREE.CylinderGeometry(0.004, 0.006, len, 4, 1, true);
    sh.translate(0, len / 2, 0.002);
    sh.applyMatrix4(
      new THREE.Matrix4()
        .makeRotationY(-a)
        .multiply(new THREE.Matrix4().makeTranslation(0, y0, baseR))
        .multiply(new THREE.Matrix4().makeRotationX(slant)),
    );
    shafts.push(sh.toNonIndexed());
  }
  const skirt = mergeGeometries(vanes);
  const ring = (y: number, w: number) => {
    const r = baseR + ((y - y0) / (y1 - y0)) * (topR - baseR) + 0.004;
    const t = new THREE.TorusGeometry(r, w, 5, 48);
    t.rotateX(Math.PI / 2);
    t.translate(0, y, 0);
    return t.toNonIndexed();
  };
  const rim = mergeGeometries([...shafts, ring(0.22, 0.006), ring(0.32, 0.006)]);
  const tape = new THREE.CylinderGeometry(0.131, 0.131, 0.022, 36, 1, true).translate(0, 0.062, 0);
  return { cork, skirt, rim, tape };
}
