import { useMemo, useRef, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { TelemetryRefState } from '../types';
import { simToWorld } from '../types';

interface Car3DProps {
  agentId: 'gen_1' | 'gen_100' | 'gen_500';
  color: string;
  telemetryRef: React.MutableRefObject<TelemetryRefState>;
  isHero?: boolean;
  ghostMode?: boolean;
  showLidar?: boolean;
  showTrail?: boolean;
  showHeadlights?: boolean;
}

const MAX_TRAIL_POINTS = 220;
const SMOKE_COUNT = 40;
const RIBBON_HALF_W = 0.26;
const LIDAR_COUNT = 9;

interface SmokeParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  active: boolean;
}

function createF1MonocoqueGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-1.42, 0.15);
  shape.lineTo(1.82, 0.15);
  shape.quadraticCurveTo(1.96, 0.17, 1.9, 0.24);
  shape.lineTo(1.08, 0.37);
  shape.lineTo(0.55, 0.43);
  shape.lineTo(0.42, 0.35);
  shape.lineTo(-0.08, 0.37);
  shape.lineTo(-0.22, 0.74);
  shape.quadraticCurveTo(-0.58, 0.72, -1.02, 0.6);
  shape.lineTo(-1.42, 0.42);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.56,
    bevelEnabled: true,
    bevelThickness: 0.065,
    bevelSize: 0.055,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.translate(0, 0, -0.28);
  geo.computeVertexNormals();
  return geo;
}

function createCarFxTextures() {
  // 1. Soft Billowing Smoke Sprite Texture
  const sCanvas = document.createElement('canvas');
  sCanvas.width = 128;
  sCanvas.height = 128;
  const sCtx = sCanvas.getContext('2d')!;
  const sGrad = sCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  sGrad.addColorStop(0, 'rgba(226, 232, 240, 0.45)');
  sGrad.addColorStop(0.45, 'rgba(203, 213, 225, 0.2)');
  sGrad.addColorStop(1, 'rgba(203, 213, 225, 0.0)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 128, 128);
  const smokeTex = new THREE.CanvasTexture(sCanvas);
  smokeTex.colorSpace = THREE.SRGBColorSpace;

  // 2. Ground Contact Ambient-Occlusion Shadow
  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = 128;
  aoCanvas.height = 128;
  const aoCtx = aoCanvas.getContext('2d')!;
  const aoGrad = aoCtx.createRadialGradient(64, 64, 18, 64, 64, 62);
  aoGrad.addColorStop(0, 'rgba(0, 0, 0, 0.92)');
  aoGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0.55)');
  aoGrad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  aoCtx.fillStyle = aoGrad;
  aoCtx.fillRect(0, 0, 128, 128);
  const contactShadowTex = new THREE.CanvasTexture(aoCanvas);

  // 3. Feathered Telemetry Ribbon Alpha Map
  const rCanvas = document.createElement('canvas');
  rCanvas.width = 64;
  rCanvas.height = 16;
  const rCtx = rCanvas.getContext('2d')!;
  const rGrad = rCtx.createLinearGradient(0, 0, 64, 0);
  rGrad.addColorStop(0, 'rgba(255,255,255,0.0)');
  rGrad.addColorStop(0.22, 'rgba(255,255,255,0.92)');
  rGrad.addColorStop(0.5, 'rgba(255,255,255,1.0)');
  rGrad.addColorStop(0.78, 'rgba(255,255,255,0.92)');
  rGrad.addColorStop(1, 'rgba(255,255,255,0.0)');
  rCtx.fillStyle = rGrad;
  rCtx.fillRect(0, 0, 64, 16);
  const ribbonTex = new THREE.CanvasTexture(rCanvas);

  // 4. Night-Only Projected Twin Headlight Beams
  const hCanvas = document.createElement('canvas');
  hCanvas.width = 256;
  hCanvas.height = 128;
  const hCtx = hCanvas.getContext('2d')!;
  hCtx.clearRect(0, 0, 256, 128);
  for (const yOrigin of [46, 82]) {
    const beam = hCtx.createLinearGradient(0, yOrigin, 250, yOrigin);
    beam.addColorStop(0, 'rgba(224, 242, 254, 0.34)');
    beam.addColorStop(0.45, 'rgba(224, 242, 254, 0.14)');
    beam.addColorStop(1, 'rgba(224, 242, 254, 0.0)');
    hCtx.fillStyle = beam;
    hCtx.beginPath();
    hCtx.moveTo(0, yOrigin - 6);
    hCtx.lineTo(252, yOrigin - 34);
    hCtx.lineTo(252, yOrigin + 34);
    hCtx.lineTo(0, yOrigin + 6);
    hCtx.closePath();
    hCtx.fill();
  }
  const headlightTex = new THREE.CanvasTexture(hCanvas);
  headlightTex.colorSpace = THREE.SRGBColorSpace;

  return { smokeTex, contactShadowTex, ribbonTex, headlightTex };
}

export function Car3D({
  agentId,
  color,
  telemetryRef,
  isHero = false,
  ghostMode = false,
  showLidar = false,
  showTrail = false,
  showHeadlights = false,
}: Car3DProps) {
  const rootRef = useRef<THREE.Group>(null);
  const bodyTiltRef = useRef<THREE.Group>(null);

  const flSteerRef = useRef<THREE.Group>(null);
  const frSteerRef = useRef<THREE.Group>(null);
  const wheelSpinRefs = useRef<(THREE.Group | null)[]>([]);
  const brakeLightMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const rayBeamMeshRef = useRef<THREE.InstancedMesh>(null);
  const rayDotMeshRef = useRef<THREE.InstancedMesh>(null);

  const monocoqueGeo = useMemo(() => createF1MonocoqueGeometry(), []);
  const { smokeTex, contactShadowTex, ribbonTex, headlightTex } = useMemo(() => createCarFxTextures(), []);

  const trailGeo = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(MAX_TRAIL_POINTS * 2 * 3);
    const col = new Float32Array(MAX_TRAIL_POINTS * 2 * 3);
    const uvs = new Float32Array(MAX_TRAIL_POINTS * 2 * 2);
    const idx: number[] = [];
    for (let i = 0; i < MAX_TRAIL_POINTS; i++) {
      uvs[i * 4] = 0;
      uvs[i * 4 + 1] = i / MAX_TRAIL_POINTS;
      uvs[i * 4 + 2] = 1;
      uvs[i * 4 + 3] = i / MAX_TRAIL_POINTS;
    }
    for (let i = 0; i < MAX_TRAIL_POINTS - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    return geo;
  }, []);

  const trailMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: ribbonTex,
        vertexColors: true,
        toneMapped: false,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [ribbonTex]
  );

  const trailPts = useRef<{ x: number; z: number; nx: number; nz: number; r: number; g: number; b: number }[]>([]);
  const lastTrailPos = useRef<[number, number]>([9999, 9999]);

  const smokeMeshRef = useRef<THREE.InstancedMesh>(null);
  const smokePool = useRef<SmokeParticle[]>(
    Array.from({ length: SMOKE_COUNT }, () => ({
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 1,
      maxAge: 0.65,
      active: false,
    }))
  );
  const smokeCursor = useRef(0);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const tmpColor = useMemo(() => new THREE.Color(), []);

  useEffect(() => {
    if (!showLidar) return;
    const initDummy = new THREE.Object3D();
    initDummy.scale.set(0, 0, 0);
    initDummy.updateMatrix();
    const initCol = new THREE.Color('#34d399');

    for (let i = 0; i < LIDAR_COUNT; i++) {
      if (rayBeamMeshRef.current) {
        rayBeamMeshRef.current.setMatrixAt(i, initDummy.matrix);
        rayBeamMeshRef.current.setColorAt(i, initCol);
      }
      if (rayDotMeshRef.current) {
        rayDotMeshRef.current.setMatrixAt(i, initDummy.matrix);
        rayDotMeshRef.current.setColorAt(i, initCol);
      }
    }
    if (rayBeamMeshRef.current) {
      rayBeamMeshRef.current.instanceMatrix.needsUpdate = true;
      if (rayBeamMeshRef.current.instanceColor) rayBeamMeshRef.current.instanceColor.needsUpdate = true;
    }
    if (rayDotMeshRef.current) {
      rayDotMeshRef.current.instanceMatrix.needsUpdate = true;
      if (rayDotMeshRef.current.instanceColor) rayDotMeshRef.current.instanceColor.needsUpdate = true;
    }
  }, [showLidar]);

  useEffect(() => {
    return () => {
      monocoqueGeo.dispose();
      smokeTex.dispose();
      contactShadowTex.dispose();
      ribbonTex.dispose();
      headlightTex.dispose();
      trailGeo.dispose();
      trailMat.dispose();
    };
  }, [monocoqueGeo, smokeTex, contactShadowTex, ribbonTex, headlightTex, trailGeo, trailMat]);

  useFrame((threeState, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const state = telemetryRef.current.agents[agentId];
    if (!state || !rootRef.current) return;

    const [wx, wz] = simToWorld(state.x, state.y);
    const rotY = -state.angle;

    rootRef.current.position.set(wx, 0.03, wz);
    rootRef.current.rotation.y = rotY;

    if (bodyTiltRef.current) {
      const targetRoll = THREE.MathUtils.clamp(-state.v_lateral * 0.002, -0.1, 0.1);
      const targetPitch = THREE.MathUtils.clamp(state.throttle * -0.035, -0.04, 0.05);
      bodyTiltRef.current.rotation.x = THREE.MathUtils.lerp(bodyTiltRef.current.rotation.x, targetRoll, 12 * dt);
      bodyTiltRef.current.rotation.z = THREE.MathUtils.lerp(bodyTiltRef.current.rotation.z, targetPitch, 10 * dt);
    }

    const targetSteer = -THREE.MathUtils.clamp(state.steer, -1, 1) * 0.36;
    if (flSteerRef.current) {
      flSteerRef.current.rotation.y = THREE.MathUtils.lerp(flSteerRef.current.rotation.y, targetSteer, 18 * dt);
    }
    if (frSteerRef.current) {
      frSteerRef.current.rotation.y = THREE.MathUtils.lerp(frSteerRef.current.rotation.y, targetSteer, 18 * dt);
    }

    if (!telemetryRef.current.paused) {
      const spinDelta = (state.v_forward * 0.1 * dt) / 0.28;
      for (const spinGroup of wheelSpinRefs.current) {
        if (spinGroup) spinGroup.rotation.z -= spinDelta;
      }
    }

    if (brakeLightMatRef.current) {
      const braking = state.throttle < -0.05 || state.drifting;
      brakeLightMatRef.current.emissiveIntensity = braking ? 4.0 : 1.0;
    }

    if (showLidar && state.ray_endpoints?.length === LIDAR_COUNT && rayBeamMeshRef.current && rayDotMeshRef.current) {
      const cosA = Math.cos(state.angle);
      const sinA = Math.sin(state.angle);
      const noseX = wx + cosA * 1.48;
      const noseZ = wz + sinA * 1.48;

      for (let i = 0; i < LIDAR_COUNT; i++) {
        const [ex, ez] = simToWorld(state.ray_endpoints[i][0], state.ray_endpoints[i][1]);
        const dx = ex - noseX;
        const dz = ez - noseZ;
        const len = Math.max(0.05, Math.hypot(dx, dz));
        const ratio = THREE.MathUtils.clamp(state.ray_dists[i] / 260, 0, 1);

        tmpColor.setRGB(
          ratio < 0.45 ? 1.0 : (1 - ratio) * 1.8,
          ratio < 0.45 ? ratio * 1.8 : 0.9,
          ratio > 0.55 ? ratio * 0.85 : 0.15
        );

        dummy.position.set((noseX + ex) * 0.5, 0.34, (noseZ + ez) * 0.5);
        dummy.rotation.set(0, -Math.atan2(dz, dx), 0);
        dummy.scale.set(len, 1, 1);
        dummy.updateMatrix();
        rayBeamMeshRef.current.setMatrixAt(i, dummy.matrix);
        rayBeamMeshRef.current.setColorAt(i, tmpColor);

        dummy.position.set(ex, 0.34, ez);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        rayDotMeshRef.current.setMatrixAt(i, dummy.matrix);
        rayDotMeshRef.current.setColorAt(i, tmpColor);
      }
      rayBeamMeshRef.current.instanceMatrix.needsUpdate = true;
      rayDotMeshRef.current.instanceMatrix.needsUpdate = true;
      if (rayBeamMeshRef.current.instanceColor) rayBeamMeshRef.current.instanceColor.needsUpdate = true;
      if (rayDotMeshRef.current.instanceColor) rayDotMeshRef.current.instanceColor.needsUpdate = true;
    }

    if (showTrail) {
      if (state.crashed_now) {
        trailPts.current = [];
        lastTrailPos.current = [9999, 9999];
        trailGeo.setDrawRange(0, 0);
      }
      const distMoved = Math.hypot(wx - lastTrailPos.current[0], wz - lastTrailPos.current[1]);
      if (distMoved > 0.55) {
        if (distMoved > 10) {
          trailPts.current = [];
        }
        lastTrailPos.current = [wx, wz];

        const nx = -Math.sin(state.angle);
        const nz = Math.cos(state.angle);
        const speedRatio = THREE.MathUtils.clamp(state.speed_kmh / 235, 0, 1);
        const r = speedRatio < 0.55 ? 0.96 : (1 - speedRatio) * 1.9;
        const g = speedRatio < 0.45 ? speedRatio * 1.7 : 0.9;
        const b = speedRatio > 0.68 ? (speedRatio - 0.68) * 2.6 : 0.16;

        trailPts.current.push({ x: wx, z: wz, nx, nz, r, g, b });
        if (trailPts.current.length > MAX_TRAIL_POINTS) {
          trailPts.current.shift();
        }

        const pts = trailPts.current;
        if (pts.length >= 2) {
          const posAttr = trailGeo.getAttribute('position') as THREE.BufferAttribute;
          const colAttr = trailGeo.getAttribute('color') as THREE.BufferAttribute;

          for (let i = 0; i < pts.length; i++) {
            const p = pts[i];
            const fade = Math.pow((i + 1) / pts.length, 1.2);
            const hw = RIBBON_HALF_W * (0.45 + 0.55 * fade);
            const vIdx = i * 2;
            posAttr.setXYZ(vIdx, p.x - p.nx * hw, 0.052, p.z - p.nz * hw);
            posAttr.setXYZ(vIdx + 1, p.x + p.nx * hw, 0.052, p.z + p.nz * hw);
            colAttr.setXYZ(vIdx, p.r * fade, p.g * fade, p.b * fade);
            colAttr.setXYZ(vIdx + 1, p.r * fade, p.g * fade, p.b * fade);
          }
          posAttr.needsUpdate = true;
          colAttr.needsUpdate = true;
          trailGeo.setDrawRange(0, (pts.length - 1) * 6);
        }
      }
    }

    if (smokeMeshRef.current) {
      if (state.drifting && !telemetryRef.current.paused) {
        const cosA = Math.cos(state.angle);
        const sinA = Math.sin(state.angle);
        const rearX = wx - cosA * 1.15;
        const rearZ = wz - sinA * 1.15;

        for (const side of [-0.66, 0.66]) {
          const p = smokePool.current[smokeCursor.current];
          smokeCursor.current = (smokeCursor.current + 1) % SMOKE_COUNT;
          p.active = true;
          p.age = 0;
          p.maxAge = 0.55 + Math.random() * 0.25;
          p.x = rearX - sinA * side + (Math.random() - 0.5) * 0.16;
          p.y = 0.24;
          p.z = rearZ + cosA * side + (Math.random() - 0.5) * 0.16;
          p.vx = (Math.random() - 0.5) * 0.85;
          p.vy = 0.68 + Math.random() * 0.42;
          p.vz = (Math.random() - 0.5) * 0.85;
        }
      }

      const camQuat = threeState.camera.quaternion;
      for (let i = 0; i < SMOKE_COUNT; i++) {
        const p = smokePool.current[i];
        if (p.active) {
          p.age += dt;
          if (p.age >= p.maxAge) {
            p.active = false;
            dummy.scale.set(0, 0, 0);
          } else {
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.z += p.vz * dt;
            const life = p.age / p.maxAge;
            const scale = (0.42 + life * 1.45) * (1 - life * 0.55);
            dummy.position.set(p.x, p.y, p.z);
            dummy.quaternion.copy(camQuat);
            dummy.scale.set(scale, scale, 1);
          }
        } else {
          dummy.position.set(0, -20, 0);
          dummy.scale.set(0, 0, 0);
        }
        dummy.updateMatrix();
        smokeMeshRef.current.setMatrixAt(i, dummy.matrix);
      }
      smokeMeshRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  const isGhost = !isHero && ghostMode;
  const opacity = isGhost ? 0.34 : 1.0;

  return (
    <group>
      <group ref={rootRef}>
        {/* Ground Contact Ambient-Occlusion Shadow */}
        {!isGhost && (
          <mesh position={[0.05, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[4.4, 2.55]} />
            <meshBasicMaterial map={contactShadowTex} transparent depthWrite={false} opacity={0.88} />
          </mesh>
        )}

        {/* Night-Only Projected Twin Headlights (Hidden in Daytime!) */}
        {isHero && showHeadlights && (
          <mesh position={[5.35, 0.036, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[7.4, 4.2]} />
            <meshBasicMaterial
              map={headlightTex}
              transparent
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              opacity={0.78}
            />
          </mesh>
        )}

        <group ref={bodyTiltRef}>
          {/* Sculpted Extruded Monocoque Chassis */}
          <mesh geometry={monocoqueGeo}>
            <meshStandardMaterial
              color={color}
              metalness={0.7}
              roughness={0.22}
              envMapIntensity={1.3}
              transparent={isGhost}
              opacity={opacity}
              emissive={isGhost ? color : '#000000'}
              emissiveIntensity={isGhost ? 0.65 : 0}
            />
          </mesh>

          {/* Carbon-Fiber Floor, Venturi Plank & Rear Diffuser */}
          <mesh position={[-0.1, 0.12, 0]}>
            <boxGeometry args={[2.78, 0.045, 1.34]} />
            <meshStandardMaterial color="#0e1015" metalness={0.65} roughness={0.42} transparent={isGhost} opacity={opacity} />
          </mesh>
          {[-0.36, -0.18, 0.18, 0.36].map((zOff, i) => (
            <mesh key={i} position={[-1.44, 0.17, zOff]}>
              <boxGeometry args={[0.26, 0.14, 0.03]} />
              <meshStandardMaterial color="#18181b" metalness={0.75} roughness={0.35} transparent={isGhost} opacity={opacity} />
            </mesh>
          ))}

          {/* Sculpted Carbon-Accent Sidepods */}
          {[-0.46, 0.46].map((zOff, i) => (
            <group key={i} position={[-0.22, 0.28, zOff]}>
              <mesh>
                <boxGeometry args={[1.42, 0.24, 0.34]} />
                <meshStandardMaterial
                  color="#141821"
                  metalness={0.72}
                  roughness={0.28}
                  transparent={isGhost}
                  opacity={opacity}
                />
              </mesh>
              <mesh position={[0, 0.125, 0]}>
                <boxGeometry args={[1.32, 0.025, 0.28]} />
                <meshStandardMaterial
                  color={color}
                  metalness={0.7}
                  roughness={0.22}
                  envMapIntensity={1.25}
                  transparent={isGhost}
                  opacity={opacity}
                />
              </mesh>
            </group>
          ))}

          {/* Suspension Wishbone Arms */}
          {[1.1, -0.98].map((xPos, i) => (
            <mesh key={i} position={[xPos, 0.28, 0]}>
              <boxGeometry args={[0.13, 0.04, 1.48]} />
              <meshStandardMaterial color="#27272a" metalness={0.85} roughness={0.3} transparent={isGhost} opacity={opacity} />
            </mesh>
          ))}

          {/* Driver Helmet + 100% Symmetric F1 Titanium Halo + Center Strut */}
          <mesh position={[0.14, 0.52, 0]}>
            <sphereGeometry args={[0.16, 12, 12]} />
            <meshStandardMaterial color="#f4f4f5" metalness={0.35} roughness={0.22} transparent={isGhost} opacity={opacity} />
          </mesh>
          <group position={[0.14, 0.57, 0]} rotation={[0, 0, -0.14]}>
            {/* Symmetric Left-to-Front-to-Right Halo Hoop */}
            <mesh rotation={[Math.PI / 2, 0, -Math.PI / 2]}>
              <torusGeometry args={[0.26, 0.024, 8, 22, Math.PI]} />
              <meshStandardMaterial color="#18181b" metalness={0.85} roughness={0.25} transparent={isGhost} opacity={opacity} />
            </mesh>
            {/* Slim Center Front Halo Strut */}
            <mesh position={[0.26, -0.075, 0]} rotation={[0, 0, 0.28]}>
              <cylinderGeometry args={[0.018, 0.02, 0.16, 8]} />
              <meshStandardMaterial color="#18181b" metalness={0.85} roughness={0.25} transparent={isGhost} opacity={opacity} />
            </mesh>
          </group>

          {/* Multi-Element Front Wing + Endplates */}
          <mesh position={[1.82, 0.14, 0]}>
            <boxGeometry args={[0.38, 0.05, 1.62]} />
            <meshStandardMaterial color="#111318" metalness={0.8} roughness={0.25} transparent={isGhost} opacity={opacity} />
          </mesh>
          {[-0.81, 0.81].map((zOff, i) => (
            <mesh key={i} position={[1.8, 0.21, zOff]}>
              <boxGeometry args={[0.42, 0.18, 0.04]} />
              <meshStandardMaterial color={color} metalness={0.65} roughness={0.22} transparent={isGhost} opacity={opacity} />
            </mesh>
          ))}
          <mesh position={[2.01, 0.15, 0]}>
            <boxGeometry args={[0.03, 0.035, 1.56]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.7} toneMapped={false} />
          </mesh>

          {/* Carbon Dual-Plane Rear Wing + Endplates + DRS Accent */}
          <mesh position={[-1.4, 0.72, 0]}>
            <boxGeometry args={[0.34, 0.05, 1.24]} />
            <meshStandardMaterial color="#111318" metalness={0.85} roughness={0.22} transparent={isGhost} opacity={opacity} />
          </mesh>
          <mesh position={[-1.44, 0.62, 0]}>
            <boxGeometry args={[0.22, 0.035, 1.2]} />
            <meshStandardMaterial color="#181b22" metalness={0.8} roughness={0.25} transparent={isGhost} opacity={opacity} />
          </mesh>
          {[-0.62, 0.62].map((zOff, i) => (
            <group key={i} position={[-1.38, 0.5, zOff]}>
              <mesh>
                <boxGeometry args={[0.42, 0.46, 0.04]} />
                <meshStandardMaterial color="#141821" metalness={0.75} roughness={0.28} transparent={isGhost} opacity={opacity} />
              </mesh>
              <mesh position={[-0.21, 0, 0]}>
                <boxGeometry args={[0.025, 0.34, 0.028]} />
                <meshStandardMaterial color="#ff1e42" emissive="#ff1e42" emissiveIntensity={1.6} toneMapped={false} />
              </mesh>
            </group>
          ))}
          <mesh position={[-1.56, 0.75, 0]}>
            <boxGeometry args={[0.03, 0.035, 1.2]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.9} toneMapped={false} />
          </mesh>

          {/* Center FIA Rain / Brake Light */}
          <mesh position={[-1.47, 0.3, 0]}>
            <boxGeometry args={[0.06, 0.14, 0.09]} />
            <meshStandardMaterial
              ref={brakeLightMatRef}
              color="#ff1e42"
              emissive="#ff1e42"
              emissiveIntensity={1.2}
              toneMapped={false}
            />
          </mesh>
        </group>

        {/* 4 Precision Racing Wheels */}
        {[
          { x: 1.1, z: -0.78, width: 0.28, front: true, refIdx: 0 },
          { x: 1.1, z: 0.78, width: 0.28, front: true, refIdx: 1 },
          { x: -0.98, z: -0.82, width: 0.35, front: false, refIdx: 2 },
          { x: -0.98, z: 0.82, width: 0.35, front: false, refIdx: 3 },
        ].map((w) => {
          const outerFaceZ = w.z < 0 ? -(w.width * 0.5 + 0.008) : w.width * 0.5 + 0.008;
          return (
            <group
              key={w.refIdx}
              position={[w.x, 0.28, w.z]}
              ref={w.front ? (w.refIdx === 0 ? flSteerRef : frSteerRef) : undefined}
            >
              <group
                ref={(el) => {
                  wheelSpinRefs.current[w.refIdx] = el;
                }}
              >
                <mesh rotation={[Math.PI / 2, 0, 0]}>
                  <cylinderGeometry args={[0.28, 0.28, w.width, 18]} />
                  <meshStandardMaterial
                    color="#12141a"
                    roughness={0.85}
                    metalness={0.1}
                    transparent={isGhost}
                    opacity={opacity}
                  />
                </mesh>
                <mesh rotation={[Math.PI / 2, 0, 0]}>
                  <cylinderGeometry args={[0.165, 0.165, w.width + 0.012, 12]} />
                  <meshStandardMaterial
                    color="#3f3f46"
                    roughness={0.35}
                    metalness={0.85}
                    transparent={isGhost}
                    opacity={opacity}
                  />
                </mesh>
                {[0, Math.PI / 3, (2 * Math.PI) / 3].map((ang, sIdx) => (
                  <mesh key={sIdx} position={[0, 0, outerFaceZ]} rotation={[0, 0, ang]}>
                    <boxGeometry args={[0.3, 0.03, 0.014]} />
                    <meshStandardMaterial color="#71717a" metalness={0.85} roughness={0.25} />
                  </mesh>
                ))}
                <mesh position={[0, 0, outerFaceZ + (w.z < 0 ? -0.004 : 0.004)]}>
                  <ringGeometry args={[0.185, 0.215, 20]} />
                  <meshBasicMaterial color={color} toneMapped={false} side={THREE.DoubleSide} />
                </mesh>
              </group>
            </group>
          );
        })}
      </group>

      {/* Instanced 9-Ray Optical 3D LIDAR Fan */}
      {showLidar && (
        <group>
          <instancedMesh ref={rayBeamMeshRef} args={[undefined, undefined, LIDAR_COUNT]} frustumCulled={false}>
            <boxGeometry args={[1, 0.018, 0.018]} />
            <meshBasicMaterial
              color="#ffffff"
              transparent
              opacity={0.55}
              toneMapped={false}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </instancedMesh>
          <instancedMesh ref={rayDotMeshRef} args={[undefined, undefined, LIDAR_COUNT]} frustumCulled={false}>
            <sphereGeometry args={[0.08, 8, 8]} />
            <meshBasicMaterial color="#ffffff" toneMapped={false} />
          </instancedMesh>
        </group>
      )}

      {/* High-Contrast 3D Speed-Heatmap Telemetry Ribbon */}
      {showTrail && <mesh geometry={trailGeo} material={trailMat} frustumCulled={false} />}

      {/* Camera-Facing Soft Volumetric Drift Smoke Sprites */}
      {isHero && (
        <instancedMesh ref={smokeMeshRef} args={[undefined, undefined, SMOKE_COUNT]} frustumCulled={false}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial
            map={smokeTex}
            transparent
            depthWrite={false}
            opacity={0.76}
            side={THREE.DoubleSide}
          />
        </instancedMesh>
      )}
    </group>
  );
}