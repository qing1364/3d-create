"use client";

import { Canvas } from "@react-three/fiber";
import { Bounds, ContactShadows, Environment, OrbitControls, useGLTF } from "@react-three/drei";
import { Suspense, useEffect, useRef } from "react";

type ModelViewerProps = {
  autoRotate?: boolean;
  modelUrl?: string;
  resetKey?: number;
  showGrid?: boolean;
  showShadows?: boolean;
};

function LoadedModel({ url }: { url: string }) {
  const gltf = useGLTF(url);
  return <primitive object={gltf.scene} />;
}

function Placeholder() {
  return (
    <group>
      <mesh position={[0, 0.18, 0]}>
        <boxGeometry args={[1.4, 0.36, 1.0]} />
        <meshStandardMaterial color="#272a33" roughness={0.7} metalness={0.08} />
      </mesh>
      <mesh position={[0, 0.62, 0]}>
        <torusGeometry args={[0.46, 0.018, 12, 80]} />
        <meshStandardMaterial color="#f97316" roughness={0.38} metalness={0.25} />
      </mesh>
      <mesh position={[0, 0.62, 0]}>
        <sphereGeometry args={[0.055, 24, 24]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.32} />
      </mesh>
    </group>
  );
}

export function ModelViewer({ autoRotate = false, modelUrl, resetKey = 0, showGrid = false, showShadows = true }: ModelViewerProps) {
  const controlsRef = useRef<any>(null);

  useEffect(() => {
    controlsRef.current?.reset?.();
  }, [resetKey]);

  return (
    <div className="viewer">
      <Canvas camera={{ position: [2.6, 1.9, 3.2], fov: 42 }} dpr={[1, 1.8]} gl={{ alpha: true }}>
        <ambientLight intensity={0.62} />
        <directionalLight position={[3, 5, 4]} intensity={1.45} />
        {showGrid && <gridHelper args={[6, 24, "#334155", "#1f2937"]} position={[0, -0.79, 0]} />}
        <Suspense fallback={<Placeholder />}>
          <Bounds fit clip observe margin={1.2}>
            {modelUrl ? <LoadedModel url={modelUrl} /> : <Placeholder />}
          </Bounds>
        </Suspense>
        {showShadows && <ContactShadows position={[0, -0.8, 0]} opacity={0.42} scale={6} blur={2.8} color="#000000" />}
        <Environment preset="studio" />
        <OrbitControls
          ref={controlsRef}
          autoRotate={autoRotate}
          autoRotateSpeed={1.25}
          dampingFactor={0.08}
          enableDamping
          makeDefault
          minDistance={0.8}
          maxDistance={8}
        />
      </Canvas>
      <div className="viewer-help">{modelUrl ? "拖拽旋转 · 滚轮缩放 · 右键平移" : "生成完成后将在这里预览 GLB 模型"}</div>
    </div>
  );
}
