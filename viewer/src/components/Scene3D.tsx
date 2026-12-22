import { memo, useMemo, useEffect } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, Stars } from '@react-three/drei';
import type {
  CameraMode,
  LightingTheme,
  PinPositions,
  TelemetryRefState,
  TrackData,
  ViewportBias,
} from '../types';
import { simToWorld } from '../types';
import { Track3D } from './Track3D';
import { Car3D } from './Car3D';
import { CameraRig } from './CameraRig';
import { PostProcessing } from './PostProcessing';

interface Scene3DProps {
  track: TrackData | null;
  telemetryRef: React.MutableRefObject<TelemetryRefState>;
  pinPositionsRef: React.MutableRefObject<PinPositions>;
  cameraMode: CameraMode;
  focusAgentId: 'gen_1' | 'gen_100' | 'gen_500';
  theme: LightingTheme;
  viewportBias: ViewportBias;
  ghostMode: boolean;
  showLidar: boolean;
  showTrail: boolean;
  bloomEnabled: boolean;
}

/** Projects 3D coordinates of Hero Car & Gen 100 Crash Site to 2D screen pixels at 60Hz (zero re-renders). */
function PinProjector({
  telemetryRef,
  pinPositionsRef,
  focusAgentId,
}: {
  telemetryRef: React.MutableRefObject<TelemetryRefState>;
  pinPositionsRef: React.MutableRefObject<PinPositions>;
  focusAgentId: 'gen_1' | 'gen_100' | 'gen_500';
}) {
  const { camera, size } = useThree();
  const vec = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const hero = telemetryRef.current.agents[focusAgentId];
    if (hero) {
      const [wx, wz] = simToWorld(hero.x, hero.y);
      vec.set(wx, 1.4, wz).project(camera);
      const visible = vec.z > -1 && vec.z < 1 && Math.abs(vec.x) < 1.05 && Math.abs(vec.y) < 1.05;
      pinPositionsRef.current.agent = {
        x: (vec.x * 0.5 + 0.5) * size.width,
        y: (-vec.y * 0.5 + 0.5) * size.height,
        visible,
      };
    } else {
      pinPositionsRef.current.agent.visible = false;
    }

    const g100 = telemetryRef.current.agents['gen_100'];
    if (g100?.last_crash_pos) {
      const [cx, cz] = simToWorld(g100.last_crash_pos[0], g100.last_crash_pos[1]);
      vec.set(cx, 0.9, cz).project(camera);
      const visible = vec.z > -1 && vec.z < 1 && Math.abs(vec.x) < 1.05 && Math.abs(vec.y) < 1.05;
      pinPositionsRef.current.impact = {
        x: (vec.x * 0.5 + 0.5) * size.width,
        y: (-vec.y * 0.5 + 0.5) * size.height,
        visible,
      };
    } else {
      pinPositionsRef.current.impact.visible = false;
    }
  });

  return null;
}

function GoldenSkyDome() {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          topColor: { value: new THREE.Color('#1d4f8c') },
          midColor: { value: new THREE.Color('#6b9ed4') },
          horizonColor: { value: new THREE.Color('#f4cda6') },
          sunDir: { value: new THREE.Vector3(0.65, 0.24, -0.72).normalize() },
        },
        vertexShader: `
          varying vec3 vWorldPos;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform vec3 topColor;
          uniform vec3 midColor;
          uniform vec3 horizonColor;
          uniform vec3 sunDir;
          varying vec3 vWorldPos;
          void main() {
            vec3 dir = normalize(vWorldPos);
            float h = clamp(dir.y, 0.0, 1.0);
            vec3 sky = mix(horizonColor, midColor, smoothstep(0.0, 0.24, h));
            sky = mix(sky, topColor, smoothstep(0.24, 0.85, h));
            float sunDot = max(dot(dir, sunDir), 0.0);
            sky += vec3(1.0, 0.82, 0.55) * pow(sunDot, 22.0) * 0.55;
            sky += vec3(1.0, 0.95, 0.85) * pow(sunDot, 240.0) * 1.1;
            gl_FragColor = vec4(sky, 1.0);
          }
        `,
      }),
    []
  );

  useEffect(() => () => mat.dispose(), [mat]);

  return (
    <mesh material={mat} frustumCulled={false}>
      <sphereGeometry args={[240, 24, 16]} />
    </mesh>
  );
}

export const Scene3D = memo(function Scene3D({
  track,
  telemetryRef,
  pinPositionsRef,
  cameraMode,
  focusAgentId,
  theme,
  viewportBias,
  ghostMode,
  showLidar,
  showTrail,
  bloomEnabled,
}: Scene3DProps) {
  const isGolden = theme === 'golden';
  const trackKey = track
    ? `${track.name}-${track.centerline[0]?.[0] ?? 0}-${track.centerline[0]?.[1] ?? 0}`
    : 'empty';

  return (
    <Canvas
      dpr={1}
      camera={{ position: [0, 32, 46], fov: 50, near: 0.25, far: 360 }}
      gl={{
        antialias: true,
        powerPreference: 'high-performance',
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: isGolden ? 1.04 : 1.0,
      }}
      className="w-full h-full"
    >
      <color attach="background" args={[isGolden ? '#d9c5b2' : '#050810']} />
      <fogExp2 attach="fog" args={[isGolden ? '#d6c6b8' : '#050810', isGolden ? 0.0024 : 0.0042]} />

      {isGolden ? (
        <GoldenSkyDome />
      ) : (
        <Stars radius={130} depth={40} count={500} factor={2.0} saturation={0.2} fade speed={0.2} />
      )}

      <Environment key={theme} resolution={64} frames={1}>
        {isGolden ? (
          <>
            <Lightformer form="rect" intensity={2.0} color="#fde68a" position={[48, 16, -42]} scale={[36, 12, 1]} target={[0, 0, 0]} />
            <Lightformer form="rect" intensity={1.1} color="#93c5fd" position={[-42, 18, 28]} scale={[34, 12, 1]} target={[0, 0, 0]} />
          </>
        ) : (
          <>
            <Lightformer form="rect" intensity={1.4} color="#7dd3fc" position={[-42, 12, -26]} scale={[32, 8, 1]} target={[0, 0, 0]} />
            <Lightformer form="rect" intensity={1.2} color="#fda4af" position={[42, 10, 28]} scale={[28, 7, 1]} target={[0, 0, 0]} />
          </>
        )}
      </Environment>

      {isGolden ? (
        <>
          <hemisphereLight args={['#dbeafe', '#3b4a36', 0.95]} />
          <directionalLight position={[55, 28, -48]} intensity={1.95} color="#fff1d6" />
          <directionalLight position={[-35, 18, 35]} intensity={0.45} color="#93c5fd" />
        </>
      ) : (
        <>
          <hemisphereLight args={['#93c5fd', '#090d16', 0.72]} />
          <directionalLight position={[42, 34, 28]} intensity={1.15} color="#f0f9ff" />
        </>
      )}

      {track && <Track3D key={trackKey} track={track} theme={theme} />}

      <Car3D
        agentId="gen_1"
        color="#f43f5e"
        telemetryRef={telemetryRef}
        ghostMode={ghostMode}
        showLidar={showLidar && focusAgentId === 'gen_1'}
      />
      <Car3D
        agentId="gen_100"
        color="#f59e0b"
        telemetryRef={telemetryRef}
        ghostMode={ghostMode}
        showLidar={showLidar && focusAgentId === 'gen_100'}
      />
      <Car3D
        agentId="gen_500"
        color="#10b981"
        telemetryRef={telemetryRef}
        isHero
        showLidar={showLidar && focusAgentId === 'gen_500'}
        showTrail={showTrail}
        showHeadlights={!isGolden}
      />

      <CameraRig
        mode={cameraMode}
        focusAgentId={focusAgentId}
        telemetryRef={telemetryRef}
        track={track}
        viewportBias={viewportBias}
      />
      <PinProjector
        telemetryRef={telemetryRef}
        pinPositionsRef={pinPositionsRef}
        focusAgentId={focusAgentId}
      />
      {bloomEnabled && <PostProcessing />}
    </Canvas>
  );
});