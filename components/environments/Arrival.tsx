'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import RubiksCube from '@/components/objects/RubiksCube';
import { useCube } from '@/stores/cubeStore';
import { useWorld } from '@/stores/worldStore';
import { useDiscovery } from '@/stores/discoveryStore';
import { mats } from '@/lib/materials';
import { playChime } from '@/lib/audio';
import { useReducedMotion } from '@/hooks/useReducedMotion';

const FLOOR_Y = -1.9;

/**
 * Arrival chamber: a round, titanium-ribbed room around the cube. Solving the
 * cube opens a floor compartment with an alternate cube skin inside. A small
 * switch on the plinth changes the lighting mode.
 */
export default function Arrival() {
  const reduced = useReducedMotion();
  const justSolved = useCube((s) => s.justSolved);
  const lightsAlt = useWorld((s) => s.lightsAlt);
  const [altSkin, setAltSkin] = useState(false);
  const [open, setOpen] = useState(false);
  const fins = useRef<THREE.InstancedMesh>(null);
  const plateL = useRef<THREE.Mesh>(null);
  const plateR = useRef<THREE.Mesh>(null);
  const pedestal = useRef<THREE.Group>(null);
  const key = useRef<THREE.PointLight>(null);
  const rim = useRef<THREE.PointLight>(null);
  const ringLight = useRef<THREE.MeshBasicMaterial>(null);
  const openAmt = useRef(0);
  const pulse = useRef(0);

  // solved: the chamber reconfigures and the compartment opens
  useEffect(() => {
    if (!justSolved || Date.now() - justSolved > 4000) return;
    setOpen(true);
    pulse.current = 1;
    playChime(67);
    if (useDiscovery.getState().discover('cube')) {
      // toast is handled by the HUD listening to the store
    }
  }, [justSolved]);

  const FIN_COUNT = 28;
  const finMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#7f8a9b', metalness: 0.9, roughness: 0.32 }), []);
  const floorMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#0e121b', metalness: 0.6, roughness: 0.4 }), []);
  const grooveMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1b2332', metalness: 0.8, roughness: 0.3 }), []);

  useFrame((state, dt) => {
    dt = Math.min(dt, 1 / 20);
    const t = state.clock.elapsedTime;
    pulse.current = Math.max(0, pulse.current - dt * 0.35);
    // fins fan open briefly on solve, otherwise rest
    if (fins.current) {
      const d = new THREE.Object3D();
      for (let i = 0; i < FIN_COUNT; i++) {
        const a = (i / FIN_COUNT) * Math.PI * 2;
        const r = 13.5;
        d.position.set(Math.cos(a) * r, FLOOR_Y + 3.6, Math.sin(a) * r - 1);
        const twist = reduced ? 0 : pulse.current * Math.sin(i * 0.8 + t * 3) * 0.9;
        d.rotation.set(0, -a + Math.PI / 2 + twist, 0);
        // leave the tunnel mouth (straight ahead, −z) open
        const gap = Math.abs(((a - Math.PI * 1.5 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        if (gap < 0.5) d.scale.setScalar(0);
        else d.scale.set(1.9, 7.2, 0.08);
        d.updateMatrix();
        fins.current.setMatrixAt(i, d.matrix);
      }
      fins.current.instanceMatrix.needsUpdate = true;
    }
    openAmt.current += ((open ? 1 : 0) - openAmt.current) * (1 - Math.exp(-dt * 2));
    const o = openAmt.current;
    if (plateL.current) plateL.current.position.x = -o * 1.3;
    if (plateR.current) plateR.current.position.x = o * 1.3;
    if (pedestal.current) {
      pedestal.current.position.y = FLOOR_Y - 0.9 + o * 1.25;
      pedestal.current.rotation.y += dt * 0.6;
      pedestal.current.visible = o > 0.02;
    }
    const warm = lightsAlt;
    if (key.current) key.current.color.lerp(new THREE.Color(warm ? '#ffb48a' : '#bfefff'), 1 - Math.exp(-dt * 3));
    if (rim.current) {
      rim.current.color.lerp(new THREE.Color(warm ? '#FF6248' : '#36F3D6'), 1 - Math.exp(-dt * 3));
      rim.current.intensity = 26 + pulse.current * 60;
    }
    if (ringLight.current) ringLight.current.color.lerp(new THREE.Color(warm ? '#FF6248' : '#36F3D6'), 1 - Math.exp(-dt * 3));
  });

  return (
    <group>
      <RubiksCube altSkin={altSkin} floorY={FLOOR_Y} />
      <pointLight ref={key} position={[3, 4, 5]} intensity={40} distance={30} color="#bfefff" />
      <pointLight ref={rim} position={[-2, 1.5, -4]} intensity={26} distance={18} color="#36F3D6" />

      {/* floor: machined concentric rings */}
      <mesh position={[0, FLOOR_Y, -1]} rotation={[-Math.PI / 2, 0, 0]} material={floorMat}>
        <circleGeometry args={[14, 96]} />
      </mesh>
      {[2.2, 3.4, 5.2, 7.4].map((r) => (
        <mesh key={r} position={[0, FLOOR_Y + 0.004, -1]} rotation={[-Math.PI / 2, 0, 0]} material={grooveMat}>
          <ringGeometry args={[r, r + 0.035, 128]} />
        </mesh>
      ))}
      {/* ceiling light ring */}
      <mesh position={[0, FLOOR_Y + 7.2, -1]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[8.5, 0.04, 6, 128]} />
        <meshBasicMaterial ref={ringLight} color="#36F3D6" toneMapped={false} />
      </mesh>
      <instancedMesh ref={fins} args={[undefined, undefined, FIN_COUNT]} material={finMat}>
        <boxGeometry args={[1, 1, 1]} />
      </instancedMesh>

      {/* hidden compartment under the cube */}
      <group position={[0, FLOOR_Y + 0.02, 0]}>
        <mesh ref={plateL} material={mats().darkMetal} position={[0, 0, 0]}>
          <boxGeometry args={[1.3, 0.04, 1.6]} />
        </mesh>
        <mesh ref={plateR} material={mats().darkMetal} position={[0, 0, 0]}>
          <boxGeometry args={[1.3, 0.04, 1.6]} />
        </mesh>
      </group>
      <group ref={pedestal} position={[0, FLOOR_Y - 0.9, 0]} visible={false}>
        <mesh material={mats().titanium} position={[0, -0.3, 0]}>
          <cylinderGeometry args={[0.32, 0.4, 0.6, 32]} />
        </mesh>
        <mesh
          material={mats().iridescent}
          position={[0, 0.25, 0]}
          rotation={[0.6, 0.3, 0.6]}
          onClick={(e) => {
            e.stopPropagation();
            setAltSkin((v) => !v);
            playChime(74);
          }}
          onPointerOver={() => (document.body.style.cursor = 'pointer')}
          onPointerOut={() => (document.body.style.cursor = '')}
        >
          <boxGeometry args={[0.36, 0.36, 0.36]} />
        </mesh>
      </group>

    </group>
  );
}
