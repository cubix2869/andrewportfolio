'use client';

import { lazy, useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import CameraRig from './CameraRig';
import Tunnel from './Tunnel';
import Portal from './Portal';
import ZoneGate from './ZoneGate';
import Arrival from '@/components/environments/Arrival';
import { PORTALS, FOCUS } from '@/lib/cameraPaths';
import { useWorld } from '@/stores/worldStore';
import { goTo } from './ScrollDirector';
import GeometryInspector from './GeometryInspector';

// Each zone is its own chunk, fetched when the camera gets close.
const Introduction = lazy(() => import('@/components/environments/Introduction'));
const Lab = lazy(() => import('@/components/environments/BiomedicalLab'));
const Playground = lazy(() => import('@/components/environments/Playground'));
const ArchiveAndContact = lazy(() => import('@/components/environments/ArchiveAndContact'));

function ReadySignals() {
  const { gl, scene, camera, raycaster } = useThree();
  const frames = useRef(0);
  useEffect(() => {
    // compile shaders up front so the first scroll doesn't hitch
    try {
      gl.compile(scene, camera);
    } catch {
      /* non-fatal */
    }
    useWorld.getState().setReady('scene');
    if (location.search.includes('debug')) Object.assign(window, { __scene: scene, __camera: camera, __ray: raycaster });
  }, [gl, scene, camera]);
  useFrame(() => {
    frames.current++;
    if (frames.current === 2) useWorld.getState().setReady('frame');
  });
  return null;
}

export default function World() {
  return (
    <>
      <CameraRig />
      <ambientLight intensity={0.25} />
      <hemisphereLight args={['#c8d6ea', '#0b0e15', 0.35]} />
      {/* procedural reflection environment: no downloaded HDRs */}
      <Environment resolution={128} frames={1}>
        <color attach="background" args={['#1b2230']} />
        <Lightformer form="rect" intensity={2.2} color="#e8edf5" position={[0, 5, 2]} scale={[10, 2, 1]} rotation={[Math.PI / 2, 0, 0]} />
        <Lightformer form="rect" intensity={1.4} color="#36F3D6" position={[-6, 1, 0]} scale={[3, 6, 1]} rotation={[0, Math.PI / 2, 0]} />
        <Lightformer form="rect" intensity={1.0} color="#706BFF" position={[6, 0, -2]} scale={[3, 5, 1]} rotation={[0, -Math.PI / 2, 0]} />
        <Lightformer form="ring" intensity={1.2} color="#ffffff" position={[0, 0, -8]} scale={4} />
      </Environment>

      <ZoneGate center={0} range={45}>
        <Arrival />
      </ZoneGate>
      <Tunnel from={-5} to={-37} colorA="#36F3D6" colorB="#8E9AAA" />
      <ZoneGate center={FOCUS.about[2]} range={45}>
        <Introduction />
      </ZoneGate>

      {PORTALS.map((p) => (
        <Portal key={p.z} z={p.z} accent={p.accent} label={p.label} onEnter={() => goTo(p.target)} />
      ))}

      <Tunnel from={-62} to={-70} colorA="#8E9AAA" colorB="#5CF2C0" sides={6} spacing={1.4} profile={() => 3.1} floaters={16} />
      {/* flares out at both ends so it meets the halls with no dark gap around it */}
      <Tunnel from={-99} to={-109} colorA="#5CF2C0" colorB="#CA7CFF" sides={8} spacing={1.0} profile={(u) => 3.1 + Math.pow(Math.abs(u - 0.5) * 2, 2.2) * 3.4} floaters={24} />
      <ZoneGate center={-84} range={45} skeleton={[[0, -0.5, -84]]}>
        <Lab />
      </ZoneGate>

      <ZoneGate center={-138} range={55} skeleton={[[0, -0.5, -120], [0, -0.5, -132], [0, -0.5, -144], [0, -0.5, -156]]}>
        <Playground />
      </ZoneGate>

      {/* playground → awards: a twisting passage that narrows, then opens, full of drifting gold */}
      <Tunnel from={-158} to={-173} colorA="#CA7CFF" colorB="#E3BD5C" sides={8} spacing={1.0} profile={(u) => 3.4 - Math.sin(u * Math.PI) * 1.1} floaters={20} />
      <Tunnel from={-212} to={-222} colorA="#8E9AAA" colorB="#36F3D6" sides={8} spacing={1.4} profile={() => 3.1} floaters={10} />
      <ZoneGate center={-205} range={50} skeleton={[[0, 0, -188], [0, 0, -202], [0, 0, -232]]}>
        <ArchiveAndContact />
      </ZoneGate>

      <GeometryInspector />
      <ReadySignals />
    </>
  );
}
