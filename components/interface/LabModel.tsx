'use client';

import { Canvas } from '@react-three/fiber';
import { LabSpace, Spinnable } from '@/components/environments/BiomedicalLab';

/** The CIELAB colour space from the Technical work stop, on its own small stage. Drag to turn it. */
export default function LabModel() {
  return (
    <div className="lab-model" aria-label="Interactive CIELAB colour space">
      <Canvas camera={{ position: [0, 0.35, 2.7], fov: 38 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
        <ambientLight intensity={0.7} />
        <directionalLight position={[2, 3, 2]} intensity={2.2} />
        <directionalLight position={[-3, 1, -2]} intensity={0.8} color="#bfe8ff" />
        <group position={[0, -0.05, 0]}>
          <Spinnable hit={[0, 0, 0, 0.95]}>
            <LabSpace reduced={false} />
          </Spinnable>
        </group>
      </Canvas>
    </div>
  );
}
