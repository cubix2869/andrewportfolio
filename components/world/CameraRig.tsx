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
const COURT = new THREE.Vector3(FOCUS.badminton[0] + 0.5, FOCUS.badminton[1] - 1.1, FOCUS.badminton[2] - 0.3);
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
  const tmp = useMemo(() => ({ pos: new THREE.Vector3(), tgt: new THREE.Vector3(), right: new THREE.Vector3(), c: new THREE.Color() }), []);

  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.fov = narrow ? 52 : 40;
    cam.updateProjectionMatrix();
  }, [narrow, camera, size]);

  useFrame((_, dt) => {
    dt = Math.min(dt, 1 / 20);
    const mode = useWorld.getState().mode;
    if (mode === 'cube') {
      tmp.pos.set(0, 0.3, narrow ? 12 : 9.8);
      tmp.tgt.set(0, narrow ? -0.9 : -0.55, 0);
    } else {
      const t = stationToT(path, live.station);
      path.cam.getPoint(t, tmp.pos);
      path.look.getPoint(t, tmp.tgt);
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
        tmp.tgt.lerp(COURT, cz * 0.5);
        tmp.pos.lerp(tmp.tgt, cz * 0.42);
        tmp.pos.y += cz * 0.5;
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
