'use client';

import { Component, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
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

/**
 * Pixel ratio is the biggest cost on retina screens. Start sharp (up to 1.5x) and let the
 * performance monitor step it down a little while frames drop, then back up when they recover:
 * every effect stays, only the resolution breathes.
 */
const DPR_MAX = 1.5;
const DPR_MIN = 1;

export default function WorldCanvas() {
  const [ok, setOk] = useState<boolean | null>(null);
  // always render at the highest quality
  const [dpr, setDpr] = useState(DPR_MAX);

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
          dpr={[DPR_MIN, Math.min(dpr, typeof window === 'undefined' ? 1 : Math.max(1, window.devicePixelRatio))]}
          gl={{ antialias: true, powerPreference: 'high-performance', alpha: false, stencil: false }}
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
          <PerformanceMonitor
            bounds={() => [50, 58]}
            flipflops={6}
            onDecline={() => setDpr((d) => Math.max(DPR_MIN, +(d - 0.25).toFixed(2)))}
            onIncline={() => setDpr((d) => Math.min(DPR_MAX, +(d + 0.25).toFixed(2)))}
          />
          <Suspense fallback={null}>
            <World />
          </Suspense>
        </Canvas>
      </CanvasBoundary>
    </div>
  );
}
