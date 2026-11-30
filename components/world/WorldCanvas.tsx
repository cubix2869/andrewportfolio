'use client';

import { Component, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import World from './World';
import { useWorld } from '@/stores/worldStore';

class CanvasBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    console.warn('[world] 3D scene failed, falling back to plain view', err);
    useWorld.getState().setWebgl('failed');
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

const DPR: Record<string, [number, number]> = { high: [1, 2], balanced: [1, 1.5], low: [0.75, 1] };

export default function WorldCanvas() {
  const [ok, setOk] = useState<boolean | null>(null);
  // always render at the highest quality
  const level = 'high' as 'high' | 'balanced' | 'low';

  useEffect(() => {
    const supported = hasWebGL();
    setOk(supported);
    useWorld.getState().setWebgl(supported ? 'ok' : 'failed');
  }, []);

  if (!ok) return null;

  return (
    <div className="world" aria-hidden="true">
      <CanvasBoundary>
        <Canvas
          dpr={DPR[level]}
          gl={{ antialias: level !== 'low', powerPreference: 'high-performance', alpha: false }}
          camera={{ fov: 40, near: 0.1, far: 90, position: [0.3, 0.35, 8.6] }}
          shadows={false}
          onCreated={({ gl, scene }) => {
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.05;
            scene.background = new THREE.Color('#0b0f17');
            scene.fog = new THREE.Fog('#0b0f17', 14, 48);
            useWorld.getState().setReady('canvas');
          }}
          onPointerMissed={() => undefined}
        >
          <Suspense fallback={null}>
            <World />
          </Suspense>
        </Canvas>
      </CanvasBoundary>
    </div>
  );
}
