import * as THREE from 'three';

/**
 * World layout. Everything is placed along −z, so the camera path reads like
 * a building plan: arrival → tunnel → introduction → labs → playground → archive → contact.
 */
import { STATION_IDS, type StationId } from './stations';
export { STATION_IDS, type StationId };

/** Exhibit focus points in world space. */
export const FOCUS: Record<StationId, [number, number, number]> = {
  home: [0, 0, 0],
  about: [0, 0, -48],
  'work-lab': [0, 0, -84],
  chess: [0, 0, -120],
  piano: [0, 0, -132],
  badminton: [0, 0, -148],
  'awards-hall': [0, 0, -188],
  'experience-archive': [0, 0, -202],
  contact: [0, 0, -232],
};

/** Portal (mechanical aperture) positions between zones. */
export const PORTALS: { z: number; accent: string; label: string; target: StationId }[] = [
  { z: -60, accent: '#5CF2C0', label: 'Technical work', target: 'work-lab' },
  { z: -104, accent: '#CA7CFF', label: 'Playground', target: 'chess' },
  { z: -174, accent: '#D9FA63', label: 'Awards', target: 'awards-hall' },
  { z: -217, accent: '#36F3D6', label: 'Contact', target: 'contact' },
];

interface Node {
  cam: THREE.Vector3;
  look: THREE.Vector3;
  station?: number;
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export interface CameraPath {
  cam: THREE.CatmullRomCurve3;
  look: THREE.CatmullRomCurve3;
  /** curve parameter for each station */
  stationT: number[];
}

/**
 * Builds the camera spline. `narrow` recomposes framing for portrait screens:
 * exhibits sit in the upper half with text below, instead of text-left/exhibit-right.
 */
export function buildCameraPath(narrow: boolean): CameraPath {
  const nodes: Node[] = [];
  const stationAt = (id: StationId) => STATION_IDS.indexOf(id);
  const exhibit = (id: StationId, dist = 6.2) => {
    const [x, y, z] = FOCUS[id];
    if (narrow) return { cam: v(x, y + 1.2, z + dist + 2.4), look: v(x, y - 0.9, z), station: stationAt(id) };
    return { cam: v(x - 1.5, y + 0.9, z + dist), look: v(x - 1.4, y + 0.05, z), station: stationAt(id) };
  };

  // Arrival chamber
  nodes.push(narrow ? { cam: v(0, 0.6, 11.5), look: v(0, -0.9, 0), station: 0 } : { cam: v(0.3, 0.35, 9.6), look: v(-1.75, 0, 0), station: 0 });
  // through the cube and into the tunnel
  nodes.push({ cam: v(0, 0.05, 2.4), look: v(0, 0, -8) });
  nodes.push({ cam: v(0, 0, -8), look: v(0, 0, -20) });
  nodes.push({ cam: v(0.6, 0.2, -20), look: v(0, 0, -32) });
  nodes.push({ cam: v(-0.4, 0, -31), look: v(0, 0, -44) });
  // introduction
  nodes.push(narrow ? { cam: v(0, 0.8, -38.5), look: v(0, -0.7, -48), station: 1 } : { cam: v(-0.2, 0.6, -40.5), look: v(-1.6, 0, -48), station: 1 });
  // portal to the lab
  nodes.push({ cam: v(0, 0.4, -55), look: v(0, 0.2, -66) });
  nodes.push({ cam: v(0, 0.5, -67), look: v(0, 0, -80) });
  nodes.push(exhibit('work-lab'));
  // portal to the playground
  nodes.push({ cam: v(0, 0.4, -98), look: v(0, 0.2, -110) });
  nodes.push({ cam: v(0, 0.6, -108), look: v(0, 0, -118) });
  nodes.push(exhibit('chess', 5.2));
  nodes.push(exhibit('piano', 6));
  nodes.push(exhibit('badminton', 7));
  // portal to the awards and archive hall
  nodes.push({ cam: v(0, 0.4, -168), look: v(0, 0.2, -180) });
  nodes.push(exhibit('awards-hall', 6.2));
  nodes.push(exhibit('experience-archive', 7));
  // contact chamber
  nodes.push({ cam: v(0, 0.4, -212), look: v(0, 0.2, -224) });
  nodes.push(narrow ? { cam: v(0, 0.6, -220.5), look: v(0, -0.6, -232), station: STATION_IDS.length - 1 } : { cam: v(0, 0.3, -224.8), look: v(-1.1, 0.05, -232), station: STATION_IDS.length - 1 });

  const cam = new THREE.CatmullRomCurve3(nodes.map((n) => n.cam), false, 'centripetal');
  const look = new THREE.CatmullRomCurve3(nodes.map((n) => n.look), false, 'centripetal');
  const stationT: number[] = [];
  nodes.forEach((n, i) => {
    if (n.station !== undefined) stationT[n.station] = i / (nodes.length - 1);
  });
  return { cam, look, stationT };
}

/** Convert a continuous station value (e.g. 2.35) to a curve parameter. */
export function stationToT(path: CameraPath, station: number): number {
  const n = path.stationT.length;
  const s = Math.max(0, Math.min(n - 1, station));
  const i = Math.min(n - 2, Math.floor(s));
  const f = s - i;
  return path.stationT[i] + (path.stationT[i + 1] - path.stationT[i]) * f;
}
