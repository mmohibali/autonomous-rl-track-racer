import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { CameraMode, TelemetryRefState, TrackData, ViewportBias } from '../types';
import { simToWorld } from '../types';

interface CameraRigProps {
  mode: CameraMode;
  focusAgentId: 'gen_1' | 'gen_100' | 'gen_500';
  telemetryRef: React.MutableRefObject<TelemetryRefState>;
  track: TrackData | null;
  viewportBias?: ViewportBias;
}

export function CameraRig({
  mode,
  focusAgentId,
  telemetryRef,
  track,
  viewportBias = 'center',
}: CameraRigProps) {
  const { camera, size } = useThree();
  const desiredPos = useRef(new THREE.Vector3(0, 20, 28));
  const desiredLook = useRef(new THREE.Vector3(0, 0, 0));
  const currentLook = useRef(new THREE.Vector3(0, 0, 0));

  const tripodPos = useRef(new THREE.Vector3(0, 3, 0));
  const tripodActive = useRef(false);
  const orbitAngleRef = useRef(0.6);

  // Aligns 3D projection center precisely inside Story Mode left/right framed viewports
  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    if (viewportBias === 'left') {
      camera.setViewOffset(size.width, size.height, size.width * 0.265, 0, size.width, size.height);
    } else if (viewportBias === 'right') {
      camera.setViewOffset(size.width, size.height, -size.width * 0.23, 0, size.width, size.height);
    } else {
      camera.clearViewOffset();
    }
    return () => {
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.clearViewOffset();
      }
    };
  }, [camera, size.width, size.height, viewportBias]);

  // Reset tripod immediately when switching into Trackside so every cut starts on a fresh apex
  useEffect(() => {
    tripodActive.current = false;
  }, [mode, track]);

  useFrame((_, rawDelta) => {
    if (mode === 'orbit') {
      tripodActive.current = false;
      return;
    }

    const dt = Math.min(rawDelta, 0.05);
    const state = telemetryRef.current.agents[focusAgentId];
    if (!state) return;

    const [wx, wz] = simToWorld(state.x, state.y);
    const cosA = Math.cos(state.angle);
    const sinA = Math.sin(state.angle);

    if (mode === 'cockpit') {
      tripodActive.current = false;
      camera.position.set(wx - cosA * 0.22, 1.24, wz - sinA * 0.22);
      desiredLook.current.set(wx + cosA * 14.0, 0.58, wz + sinA * 14.0);
      camera.lookAt(desiredLook.current);

      if (camera instanceof THREE.PerspectiveCamera) {
        const targetFov = 64 + THREE.MathUtils.clamp(state.speed_kmh / 240, 0, 1) * 10;
        camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 6 * dt);
        camera.updateProjectionMatrix();
      }
      return;
    }

    if (mode === 'trackside' && track && track.centerline.length > 0) {
      const distToTripod = Math.hypot(wx - tripodPos.current.x, wz - tripodPos.current.z);
      if (!tripodActive.current || distToTripod > 26) {
        const n = track.centerline.length;
        let nearestIdx = 0;
        let bestSq = Infinity;
        for (let i = 0; i < n; i++) {
          const [cx, cz] = simToWorld(track.centerline[i][0], track.centerline[i][1]);
          const dSq = (cx - wx) * (cx - wx) + (cz - wz) * (cz - wz);
          if (dSq < bestSq) {
            bestSq = dSq;
            nearestIdx = i;
          }
        }
        const aheadIdx = (nearestIdx + Math.max(8, Math.floor(n * 0.11))) % n;
        const [acx, acz] = simToWorld(track.centerline[aheadIdx][0], track.centerline[aheadIdx][1]);
        const [aox, aoz] = simToWorld(track.outer_wall[aheadIdx][0], track.outer_wall[aheadIdx][1]);
        const dx = aox - acx;
        const dz = aoz - acz;
        const len = Math.hypot(dx, dz) || 1;
        tripodPos.current.set(aox + (dx / len) * 2.8, 2.3, aoz + (dz / len) * 2.8);
        camera.position.copy(tripodPos.current);
        currentLook.current.set(wx, 0.6, wz);
        tripodActive.current = true;
      }

      desiredLook.current.set(wx + cosA * 1.6, 0.55, wz + sinA * 1.6);
      currentLook.current.lerp(desiredLook.current, 12 * dt);
      camera.lookAt(currentLook.current);

      if (camera instanceof THREE.PerspectiveCamera) {
        const zoomFov = THREE.MathUtils.clamp(28 + distToTripod * 0.72, 30, 52);
        camera.fov = THREE.MathUtils.lerp(camera.fov, zoomFov, 6 * dt);
        camera.updateProjectionMatrix();
      }
      return;
    }

    if (mode === 'aerial_orbit') {
      // Smooth sweeping cinema drone establishing shot circling the circuit
      orbitAngleRef.current += dt * 0.16;
      const radius = 50;
      desiredPos.current.set(
        Math.cos(orbitAngleRef.current) * radius,
        29,
        Math.sin(orbitAngleRef.current) * radius * 0.82
      );
      desiredLook.current.set(wx * 0.35, 0.8, wz * 0.35);

      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = THREE.MathUtils.lerp(camera.fov, 45, 4 * dt);
        camera.updateProjectionMatrix();
      }
      camera.position.lerp(desiredPos.current, 2.8 * dt);
      currentLook.current.lerp(desiredLook.current, 4.0 * dt);
      camera.lookAt(currentLook.current);
      return;
    }

    tripodActive.current = false;

    if (mode === 'chase') {
      const backDist = viewportBias === 'left' ? 6.6 : 7.2;
      const height = viewportBias === 'left' ? 2.85 : 3.05;
      const driftOffset = THREE.MathUtils.clamp(state.v_lateral * 0.015, -1.2, 1.2);
      desiredPos.current.set(
        wx - cosA * backDist - sinA * driftOffset,
        height,
        wz - sinA * backDist + cosA * driftOffset
      );
      desiredLook.current.set(wx + cosA * 4.8, 0.72, wz + sinA * 4.8);

      if (camera instanceof THREE.PerspectiveCamera) {
        const targetFov = 54 + THREE.MathUtils.clamp(state.speed_kmh / 240, 0, 1) * 11;
        camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 5 * dt);
        camera.updateProjectionMatrix();
      }
      camera.position.lerp(desiredPos.current, 6.8 * dt);
      currentLook.current.lerp(desiredLook.current, 9.5 * dt);
      camera.lookAt(currentLook.current);
    } else if (mode === 'helicopter') {
      desiredPos.current.set(wx - cosA * 12 + 10, 17.5, wz - sinA * 12 + 14);
      desiredLook.current.set(wx + cosA * 3.0, 0.5, wz + sinA * 3.0);

      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = THREE.MathUtils.lerp(camera.fov, 46, 4 * dt);
        camera.updateProjectionMatrix();
      }
      camera.position.lerp(desiredPos.current, 3.5 * dt);
      currentLook.current.lerp(desiredLook.current, 6.0 * dt);
      camera.lookAt(currentLook.current);
    } else if (mode === 'topdown') {
      const height = viewportBias === 'right' ? 90 : 68;
      desiredPos.current.set(0, height, 12);
      desiredLook.current.set(0, 0, 0);

      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = THREE.MathUtils.lerp(camera.fov, 46, 4 * dt);
        camera.updateProjectionMatrix();
      }
      camera.position.lerp(desiredPos.current, 4.5 * dt);
      currentLook.current.lerp(desiredLook.current, 6.0 * dt);
      camera.lookAt(currentLook.current);
    }
  });

  if (mode === 'orbit') {
    return (
      <OrbitControls
        makeDefault
        maxPolarAngle={Math.PI / 2 - 0.05}
        minDistance={8}
        maxDistance={125}
        enableDamping
        dampingFactor={0.06}
      />
    );
  }
  return null;
}