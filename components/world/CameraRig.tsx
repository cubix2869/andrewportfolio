'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { buildCameraPath, stationToT, FOCUS, STATION_IDS } from '@/lib/cameraPaths';
import { useChess, START_FEN } from '@/stores/chessStore';
const CHESS = STATION_IDS.indexOf('chess');
const BOARD = new THREE.Vector3(FOCUS.chess[0] - 0.05, FOCUS.chess[1] - 0.75, FOCUS.chess[2] - 0.4);
const PIANO = STATION_IDS.indexOf('piano');
const KEYS = new THREE.Vector3(FOCUS.piano[0] + 0.35, FOCUS.piano[1] - 0.7, FOCUS.piano[2]);
const BADMINTON = STATION_IDS.indexOf('badminton');
/** the court's own placement (matches Badminton's root group), so the rally view can line up with it */
const COURT_ORIGIN = new THREE.Vector3(FOCUS.badminton[0] + 0.5, FOCUS.badminton[1] - 0.85, FOCUS.badminton[2] - 0.3);
const COURT_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.24, -0.5, 0.06));
/** while rallying: behind your baseline, looking straight down the court at the opponent */
const COURT_EYE = new THREE.Vector3(0, 2.3, 4.6).multiplyScalar(0.95).applyQuaternion(COURT_Q);
const COURT_AIM = new THREE.Vector3(0, 0.1, -0.35).multiplyScalar(0.95).applyQuaternion(COURT_Q).add(COURT_ORIGIN);
const COURT_RIGHT = new THREE.Vector3(1, 0, 0).applyQuaternion(COURT_Q);
/** how long after the last key or hit the camera stays leaned in */
const LINGER = { piano: 5000, badminton: 7000, chess: 45000 };
import { live, useWorld } from '@/stores/worldStore';
import { useNarrow } from '@/hooks/useNarrow';
import { useReducedMotion } from '@/hooks/useReducedMotion';

const FOG_STOPS: [number, THREE.Color][] = [
  [8, new THREE.Color('#0b0f17')],
  [-40, new THREE.Color('#0c1018')],
  [-90, new THREE.Color('#0a1415')],
  [-150, new THREE.Color('#0e0d1c')],
  [-190, new THREE.Color('#150e0e')],
  [-235, new THREE.Color('#120d18')],
  [-280, new THREE.Color('#0d1016')],
  [-310, new THREE.Color('#0a0d13')],
];

/** Follows the authored spline using the scroll station; adds damping and pointer parallax. */
export default function CameraRig() {
  const narrow = useNarrow();
  const reduced = useReducedMotion();
  const path = useMemo(() => buildCameraPath(narrow), [narrow]);
  const { camera, scene, size } = useThree();
  const look = useRef(new THREE.Vector3());
  const first = useRef(true);
  const chessZoom = useRef(0);
  const pianoZoom = useRef(0);
  const courtZoom = useRef(0);
  const tmp = useMemo(() => ({ pos: new THREE.Vector3(), tgt: new THREE.Vector3(), right: new THREE.Vector3(), c: new THREE.Color(), v: new THREE.Vector3() }), []);
  // how far back the camera must be for an object of this half-width to fit across the screen
  const fitDist = (halfW: number) => {
    const cam = camera as THREE.PerspectiveCamera;
    const hHalf = Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect);
    return halfW / Math.tan(hHalf);
  };

  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.fov = narrow ? 52 : 40;
    cam.updateProjectionMatrix();
  }, [narrow, camera, size]);

  useFrame((_, dt) => {
    dt = Math.min(dt, 1 / 20);
    const mode = useWorld.getState().mode;
    if (mode === 'cube') {
      // on a tall phone screen, back off until the whole cube fits across
      tmp.pos.set(0, 0.3, Math.max(narrow ? 12 : 9.8, fitDist(3.1)));
      tmp.tgt.set(0, narrow ? -0.9 : -0.55, 0);
    } else {
      const t = stationToT(path, live.station);
      path.cam.getPoint(t, tmp.pos);
      path.look.getPoint(t, tmp.tgt);
      // the opening cube is wider than a portrait screen at the authored distance: back off to fit
      const atHome = 1 - THREE.MathUtils.clamp(live.station / 0.6, 0, 1);
      if (atHome > 0) {
        const d = tmp.pos.distanceTo(tmp.tgt);
        const need = fitDist(3.1);
        if (need > d) tmp.pos.sub(tmp.tgt).multiplyScalar(1 + (need / d - 1) * atHome).add(tmp.tgt);
      }
      // pointer parallax, relaxed while dragging objects
      if (!live.dragging && !reduced) {
        tmp.right.set(1, 0, 0).applyQuaternion(camera.quaternion);
        tmp.pos.addScaledVector(tmp.right, live.pointer.x * 0.18);
        tmp.pos.y += live.pointer.y * 0.1;
      }
      // once a game is under way (or a piece is picked up) the camera leans in over the board
      const ch = useChess.getState();
      // leaving the chess stop ends the "in a game" state: coming back shows the board and stats
      // from the normal view until a piece is touched again (the position itself is kept)
      if (Math.abs(live.station - CHESS) > 0.6) {
        if (live.playedAt.chess) live.playedAt.chess = 0;
        if (ch.selected) useChess.setState({ selected: null, targets: [] });
      }
      // (a game saved from an earlier visit doesn't count until you touch a piece again)
      const playing =
        Math.abs(live.station - CHESS) < 0.35 &&
        (!!ch.selected || (ch.fen !== START_FEN && performance.now() - live.playedAt.chess < LINGER.chess));
      chessZoom.current += ((playing ? 1 : 0) - chessZoom.current) * (1 - Math.exp(-dt * 2.5));
      const z = chessZoom.current;
      live.chessZoom = z;
      if (z > 0.001) {
        tmp.tgt.lerp(BOARD, z * 0.55);
        tmp.pos.lerp(tmp.tgt, z * 0.38);
        tmp.pos.y += z * 0.45;
      }
      // the same lean-in while the visitor plays the piano or a rally
      const now = performance.now();
      const ease = 1 - Math.exp(-dt * 2.2);
      const atPiano = Math.abs(live.station - PIANO) < 0.35 && now - live.playedAt.piano < LINGER.piano;
      pianoZoom.current += ((atPiano ? 1 : 0) - pianoZoom.current) * ease;
      const pz = pianoZoom.current;
      live.pianoZoom = pz;
      if (pz > 0.001) {
        tmp.tgt.lerp(KEYS, pz * 0.65);
        // close enough that the keyboard fills more of the view while playing
        tmp.pos.lerp(tmp.tgt, pz * 0.54);
        tmp.pos.y += pz * 0.35;
      }
      const atCourt = Math.abs(live.station - BADMINTON) < 0.35 && now - live.playedAt.badminton < LINGER.badminton;
      courtZoom.current += ((atCourt ? 1 : 0) - courtZoom.current) * ease;
      const cz = courtZoom.current;
      if (cz > 0.001) {
        // head-on from behind your own baseline, backed off until both sidelines and the far
        // baseline fit; on wide screens the whole view slides left so the court sits clear of the text
        const vHalf = THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov / 2);
        const len = COURT_EYE.length();
        const back = Math.max(1, fitDist(narrow ? 2.2 : 1.6) / len, 2.45 / Math.tan(vHalf) / len);
        tmp.v.copy(COURT_AIM);
        if (!narrow) tmp.v.addScaledVector(COURT_RIGHT, -0.85);
        // on a phone the text sits along the bottom: aim a little lower so the court rides higher
        else tmp.v.y -= 0.9;
        tmp.tgt.lerp(tmp.v, cz);
        tmp.v.addScaledVector(COURT_EYE, back);
        tmp.pos.lerp(tmp.v, cz);
      }
    }
    const k = first.current ? 1 : 1 - Math.exp(-dt * (mode === 'cube' ? 3.5 : reduced ? 12 : 5));
    camera.position.lerp(tmp.pos, k);
    look.current.lerp(tmp.tgt, k);
    camera.lookAt(look.current);
    first.current = false;

    // fog tint follows the zone the camera is in
    const z = camera.position.z;
    let i = 0;
    while (i < FOG_STOPS.length - 2 && z < FOG_STOPS[i + 1][0]) i++;
    const [z0, c0] = FOG_STOPS[i];
    const [z1, c1] = FOG_STOPS[i + 1];
    const f = THREE.MathUtils.clamp((z - z0) / (z1 - z0), 0, 1);
    tmp.c.copy(c0).lerp(c1, f);
    if (scene.fog) (scene.fog as THREE.Fog).color.copy(tmp.c);
    if (scene.background instanceof THREE.Color) scene.background.copy(tmp.c);
  });

  return null;
}
