'use client';

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useWorld, glStats } from '@/stores/worldStore';

/** Hidden developer view (type "wire"): renders the world as normals-shaded wireframe. */
export default function GeometryInspector() {
  const on = useWorld((s) => s.inspector);
  const { scene, gl } = useThree();
  const mat = useMemo(() => new THREE.MeshNormalMaterial({ wireframe: true }), []);
  const acc = useRef({ t: 0, f: 0 });
  useEffect(() => {
    scene.overrideMaterial = on ? mat : null;
    return () => {
      scene.overrideMaterial = null;
    };
  }, [on, scene, mat]);
  useFrame((_, dt) => {
    if (!on) return;
    const a = acc.current;
    a.t += dt;
    a.f++;
    if (a.t > 0.5) {
      glStats.fps = Math.round(a.f / a.t);
      a.t = 0;
      a.f = 0;
      glStats.calls = gl.info.render.calls;
      glStats.triangles = gl.info.render.triangles;
      glStats.geometries = gl.info.memory.geometries;
      glStats.textures = gl.info.memory.textures;
    }
  });
  return null;
}
