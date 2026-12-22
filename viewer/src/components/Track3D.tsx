import { useMemo, useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { LightingTheme, TrackData } from '../types';
import { simToWorld } from '../types';

interface Track3DProps {
  track: TrackData;
  theme: LightingTheme;
}

function createCircuitTextures(isGolden: boolean) {
  // 1. Weathered Charcoal-Slate F1 Tarmac (Natural in Daylight, Rich in Night)
  const aSize = 512;
  const aCanvas = document.createElement('canvas');
  aCanvas.width = aSize;
  aCanvas.height = aSize;
  const aCtx = aCanvas.getContext('2d')!;
  aCtx.fillStyle = isGolden ? '#3c434f' : '#20252e';
  aCtx.fillRect(0, 0, aSize, aSize);

  // Darkened rubberized racing groove down the center
  const groove = aCtx.createLinearGradient(0, 0, aSize, 0);
  groove.addColorStop(0, 'rgba(15,19,26,0.0)');
  groove.addColorStop(0.25, isGolden ? 'rgba(20,24,32,0.34)' : 'rgba(8,10,14,0.42)');
  groove.addColorStop(0.5, isGolden ? 'rgba(16,20,28,0.48)' : 'rgba(5,7,11,0.56)');
  groove.addColorStop(0.75, isGolden ? 'rgba(20,24,32,0.34)' : 'rgba(8,10,14,0.42)');
  groove.addColorStop(1, 'rgba(15,19,26,0.0)');
  aCtx.fillStyle = groove;
  aCtx.fillRect(0, 0, aSize, aSize);

  // Fine mineral asphalt aggregate
  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * aSize;
    const y = Math.random() * aSize;
    const v = (isGolden ? 48 : 26) + Math.floor(Math.random() * 28);
    aCtx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
    aCtx.fillRect(x, y, 2, 2);
  }

  // Crisp FIA white track-limit lines
  aCtx.fillStyle = 'rgba(241, 245, 249, 0.88)';
  aCtx.fillRect(14, 0, 9, aSize);
  aCtx.fillRect(aSize - 23, 0, 9, aSize);

  const asphaltTex = new THREE.CanvasTexture(aCanvas);
  asphaltTex.wrapS = THREE.RepeatWrapping;
  asphaltTex.wrapT = THREE.RepeatWrapping;
  asphaltTex.anisotropy = 4;
  asphaltTex.colorSpace = THREE.SRGBColorSpace;

  // 2. Striped FIA Outer Runoff Apron
  const rCanvas = document.createElement('canvas');
  rCanvas.width = 256;
  rCanvas.height = 256;
  const rCtx = rCanvas.getContext('2d')!;
  rCtx.fillStyle = isGolden ? '#253247' : '#0f1726';
  rCtx.fillRect(0, 0, 256, 256);
  rCtx.strokeStyle = isGolden ? 'rgba(56, 189, 248, 0.44)' : 'rgba(56, 189, 248, 0.24)';
  rCtx.lineWidth = 14;
  for (let i = -256; i < 512; i += 44) {
    rCtx.beginPath();
    rCtx.moveTo(i, 0);
    rCtx.lineTo(i + 256, 256);
    rCtx.stroke();
  }
  const runoffTex = new THREE.CanvasTexture(rCanvas);
  runoffTex.wrapS = THREE.RepeatWrapping;
  runoffTex.wrapT = THREE.RepeatWrapping;
  runoffTex.anisotropy = 4;
  runoffTex.colorSpace = THREE.SRGBColorSpace;

  // 3. Textured FIA Safety Barrier
  const bCanvas = document.createElement('canvas');
  bCanvas.width = 512;
  bCanvas.height = 128;
  const bCtx = bCanvas.getContext('2d')!;
  bCtx.fillStyle = isGolden ? '#d4d9e2' : '#181e29';
  bCtx.fillRect(0, 0, 512, 128);
  for (let x = 0; x < 512; x += 64) {
    bCtx.fillStyle = isGolden
      ? x % 128 === 0
        ? '#e2e8f0'
        : '#cbd5e1'
      : x % 128 === 0
        ? '#1f2736'
        : '#151a24';
    bCtx.fillRect(x + 2, 10, 60, 108);
  }
  bCtx.fillStyle = isGolden ? '#0f172a' : 'rgba(226, 232, 240, 0.16)';
  bCtx.fillRect(0, 52, 512, 18);
  const barrierTex = new THREE.CanvasTexture(bCanvas);
  barrierTex.wrapS = THREE.RepeatWrapping;
  barrierTex.wrapT = THREE.ClampToEdgeWrapping;
  barrierTex.anisotropy = 4;
  barrierTex.colorSpace = THREE.SRGBColorSpace;

  // 4. Unified Manicured Mowed Alpine Turf (Sunlit Olive-Emerald in Day -> Deep Pine-Slate at Night)
  const gCanvas = document.createElement('canvas');
  gCanvas.width = 512;
  gCanvas.height = 512;
  const gCtx = gCanvas.getContext('2d')!;
  gCtx.fillStyle = isGolden ? '#2c422c' : '#0a1210';
  gCtx.fillRect(0, 0, 512, 512);
  gCtx.fillStyle = isGolden ? 'rgba(60, 88, 54, 0.45)' : 'rgba(18, 36, 30, 0.32)';
  for (let i = 0; i < 512; i += 64) {
    gCtx.fillRect(0, i, 512, 32);
  }
  for (let i = 0; i < 7000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    gCtx.fillStyle = isGolden
      ? Math.random() > 0.5
        ? 'rgba(74, 108, 66, 0.28)'
        : 'rgba(28, 46, 30, 0.28)'
      : Math.random() > 0.5
        ? 'rgba(22, 42, 36, 0.22)'
        : 'rgba(6, 12, 10, 0.24)';
    gCtx.fillRect(x, y, 2, 2);
  }
  const groundTex = new THREE.CanvasTexture(gCanvas);
  groundTex.wrapS = THREE.RepeatWrapping;
  groundTex.wrapT = THREE.RepeatWrapping;
  groundTex.repeat.set(36, 36);
  groundTex.anisotropy = 4;
  groundTex.colorSpace = THREE.SRGBColorSpace;

  // 5. Checkered Start/Finish Line
  const chkCanvas = document.createElement('canvas');
  chkCanvas.width = 64;
  chkCanvas.height = 512;
  const kCtx = chkCanvas.getContext('2d')!;
  const rows = 16;
  const cellH = 512 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < 2; c++) {
      kCtx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#09090b';
      kCtx.fillRect(c * 32, r * cellH, 32, cellH);
    }
  }
  const checkerTex = new THREE.CanvasTexture(chkCanvas);
  checkerTex.colorSpace = THREE.SRGBColorSpace;

  // 6. Tiered Grandstand Seating
  const sCanvas = document.createElement('canvas');
  sCanvas.width = 256;
  sCanvas.height = 128;
  const sCtx = sCanvas.getContext('2d')!;
  sCtx.fillStyle = isGolden ? '#334155' : '#111827';
  sCtx.fillRect(0, 0, 256, 128);
  for (let row = 0; row < 12; row++) {
    const y = row * 10 + 4;
    sCtx.fillStyle = isGolden ? (row % 2 === 0 ? '#475569' : '#334155') : row % 2 === 0 ? '#1e293b' : '#131b2b';
    sCtx.fillRect(0, y, 256, 6);
    for (let x = 4; x < 252; x += 8) {
      if (Math.random() > 0.4) {
        sCtx.fillStyle = Math.random() > 0.82 ? '#ef4444' : Math.random() > 0.55 ? '#38bdf8' : '#cbd5e1';
        sCtx.fillRect(x, y + 1, 4, 3);
      }
    }
  }
  const standTex = new THREE.CanvasTexture(sCanvas);
  standTex.colorSpace = THREE.SRGBColorSpace;

  return { asphaltTex, runoffTex, barrierTex, groundTex, checkerTex, standTex };
}

function createAlpineMountainRingGeometry() {
  const segs = 128;
  const radius = 165;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const x = Math.cos(a) * radius;
    const z = Math.sin(a) * radius;
    const h =
      14 +
      Math.abs(Math.sin(a * 5 + 0.4)) * 18 +
      Math.abs(Math.sin(a * 11 + 1.8)) * 10 +
      Math.abs(Math.cos(a * 17)) * 5;

    positions.push(x, -1, z);
    colors.push(0.24, 0.31, 0.38);

    positions.push(x, h, z);
    const snow = h > 32 ? 1.0 : 0.0;
    colors.push(0.42 + snow * 0.44, 0.48 + snow * 0.36, 0.56 + snow * 0.28);
  }

  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildRibbonGeometry(
  leftPts: [number, number][],
  rightPts: [number, number][],
  yHeight: number,
  vScale: number
) {
  const n = leftPts.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  let distAcc = 0;
  for (let i = 0; i <= n; i++) {
    const idx = i % n;
    const [lx, lz] = leftPts[idx];
    const [rx, rz] = rightPts[idx];
    if (i > 0) {
      const [plx, plz] = leftPts[(i - 1) % n];
      distAcc += Math.hypot(lx - plx, lz - plz);
    }
    positions.push(lx, yHeight, lz, rx, yHeight, rz);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, distAcc * vScale, 1, distAcc * vScale);
  }
  for (let i = 0; i < n; i++) {
    const a = i * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeBoundingSphere();
  return geom;
}

function buildWallStripGeometry(
  pts: [number, number][],
  bottomY: number,
  topY: number,
  flipWinding = false,
  uScale = 0.2
) {
  const n = pts.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  let distAcc = 0;
  for (let i = 0; i <= n; i++) {
    const [x, z] = pts[i % n];
    if (i > 0) {
      const [px, pz] = pts[(i - 1) % n];
      distAcc += Math.hypot(x - px, z - pz);
    }
    positions.push(x, bottomY, z, x, topY, z);
    uvs.push(distAcc * uScale, 0, distAcc * uScale, 1);
  }
  for (let i = 0; i < n; i++) {
    const a = i * 2;
    if (flipWinding) indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    else indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

function isPointClearOfTrack(
  px: number,
  pz: number,
  centerWorld: [number, number][],
  minClearance: number,
  ignoreIndex = -1,
  ignoreSpan = 0
): boolean {
  const n = centerWorld.length;
  const minSq = minClearance * minClearance;
  for (let i = 0; i < n; i++) {
    if (ignoreIndex >= 0) {
      const wrapDist = Math.min(Math.abs(i - ignoreIndex), n - Math.abs(i - ignoreIndex));
      if (wrapDist <= ignoreSpan) continue;
    }
    const dx = px - centerWorld[i][0];
    const dz = pz - centerWorld[i][1];
    if (dx * dx + dz * dz < minSq) return false;
  }
  return true;
}

function isBoxClearOfTrack(
  cx: number,
  cz: number,
  rotY: number,
  halfW: number,
  halfD: number,
  centerWorld: [number, number][],
  minClearance: number
): boolean {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  for (const sx of [-1, 0, 1]) {
    for (const sz of [-1, 0, 1]) {
      const lx = sx * halfW;
      const lz = sz * halfD;
      const wx = cx + lx * cos + lz * sin;
      const wz = cz - lx * sin + lz * cos;
      if (!isPointClearOfTrack(wx, wz, centerWorld, minClearance)) return false;
    }
  }
  return true;
}

export function Track3D({ track, theme }: Track3DProps) {
  const isGolden = theme === 'golden';
  const textures = useMemo(() => createCircuitTextures(isGolden), [isGolden]);
  const mountainGeo = useMemo(() => createAlpineMountainRingGeometry(), []);

  useEffect(() => {
    return () => {
      Object.values(textures).forEach((t) => t.dispose());
    };
  }, [textures]);

  useEffect(() => {
    return () => {
      mountainGeo.dispose();
    };
  }, [mountainGeo]);

  const data = useMemo(() => {
    const n = track.centerline.length;
    const innerWorld = track.inner_wall.map(([x, y]) => simToWorld(x, y));
    const outerWorld = track.outer_wall.map(([x, y]) => simToWorld(x, y));
    const centerWorld = track.centerline.map(([x, y]) => simToWorld(x, y));
    const halfWidth = track.width * 0.1 * 0.5;

    const innerBarrier: [number, number][] = [];
    const outerBarrier: [number, number][] = [];
    const innerKerbOuter: [number, number][] = [];
    const outerKerbOuter: [number, number][] = [];
    const outerRunoffEdge: [number, number][] = [];

    for (let i = 0; i < n; i++) {
      const [cx, cz] = centerWorld[i];
      const [ix, iz] = innerWorld[i];
      const [ox, oz] = outerWorld[i];

      const inDx = ix - cx;
      const inDz = iz - cz;
      const inLen = Math.hypot(inDx, inDz) || 1;
      innerKerbOuter.push([ix + (inDx / inLen) * 0.46, iz + (inDz / inLen) * 0.46]);
      innerBarrier.push([ix + (inDx / inLen) * 0.56, iz + (inDz / inLen) * 0.56]);

      const outDx = ox - cx;
      const outDz = oz - cz;
      const outLen = Math.hypot(outDx, outDz) || 1;
      outerKerbOuter.push([ox + (outDx / outLen) * 0.46, oz + (outDz / outLen) * 0.46]);
      const bx = ox + (outDx / outLen) * 0.56;
      const bz = oz + (outDz / outLen) * 0.56;
      outerBarrier.push([bx, bz]);

      const rx = ox + (outDx / outLen) * 2.4;
      const rz = oz + (outDz / outLen) * 2.4;
      const runoffClear = isPointClearOfTrack(rx, rz, centerWorld, halfWidth + 0.7, i, 8);
      outerRunoffEdge.push(runoffClear ? [rx, rz] : [bx, bz]);
    }

    const asphaltGeo = buildRibbonGeometry(outerWorld, innerWorld, 0.025, 0.16);
    const outerRunoffGeo = buildRibbonGeometry(outerRunoffEdge, outerBarrier, 0.012, 0.22);
    const innerWallGeo = buildWallStripGeometry(innerBarrier, 0.0, 0.85, false, 0.22);
    const outerWallGeo = buildWallStripGeometry(outerBarrier, 0.0, 0.85, true, 0.22);
    const innerNeonGeo = buildWallStripGeometry(innerBarrier, 0.84, 0.92, false);
    const outerNeonGeo = buildWallStripGeometry(outerBarrier, 0.84, 0.92, true);

    const redKerbs: { x: number; z: number; rotY: number; len: number }[] = [];
    const whiteKerbs: { x: number; z: number; rotY: number; len: number }[] = [];
    const collectKerbs = (wallA: [number, number][], wallB: [number, number][]) => {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const mx = (wallA[i][0] + wallA[j][0] + wallB[i][0] + wallB[j][0]) * 0.25;
        const mz = (wallA[i][1] + wallA[j][1] + wallB[i][1] + wallB[j][1]) * 0.25;
        const dx = wallA[j][0] - wallA[i][0];
        const dz = wallA[j][1] - wallA[i][1];
        const len = Math.hypot(dx, dz) + 0.06;
        const rotY = -Math.atan2(dz, dx);
        const item = { x: mx, z: mz, rotY, len };
        if (i % 2 === 0) redKerbs.push(item);
        else whiteKerbs.push(item);
      }
    };
    collectKerbs(innerWorld, innerKerbOuter);
    collectKerbs(outerWorld, outerKerbOuter);

    const posts: { x: number; z: number; rotY: number }[] = [];
    const postStep = Math.max(1, Math.floor(n / 42));
    for (let i = 0; i < n; i += postStep) {
      const [cx, cz] = centerWorld[i];
      const [bx, bz] = outerBarrier[i];
      if (!isPointClearOfTrack(bx, bz, centerWorld, halfWidth + 0.4, i, 6)) continue;
      posts.push({ x: bx, z: bz, rotY: Math.atan2(cx - bx, cz - bz) });
    }

    const trackWidthMeters = track.width * 0.1;
    const gantryWidth = trackWidthMeters + 1.4;
    const sectorIndices = [
      { idx: 0, accent: '#10b981', isStart: true },
      { idx: Math.floor(n / 3), accent: '#38bdf8', isStart: false },
      { idx: Math.floor((2 * n) / 3), accent: '#f59e0b', isStart: false },
    ];
    const gantries: {
      pos: [number, number, number];
      rotY: number;
      width: number;
      asphaltWidth: number;
      accent: string;
      isStart: boolean;
    }[] = [];

    for (const s of sectorIndices) {
      const [sx, sz] = centerWorld[s.idx];
      const [tx, ty] = track.tangents[s.idx];
      const rotY = -Math.atan2(ty, tx);
      const nx = -ty;
      const nz = tx;
      const p1x = sx + nx * (gantryWidth * 0.5);
      const p1z = sz + nz * (gantryWidth * 0.5);
      const p2x = sx - nx * (gantryWidth * 0.5);
      const p2z = sz - nz * (gantryWidth * 0.5);

      if (
        s.isStart ||
        (isPointClearOfTrack(p1x, p1z, centerWorld, halfWidth + 0.6, s.idx, 9) &&
          isPointClearOfTrack(p2x, p2z, centerWorld, halfWidth + 0.6, s.idx, 9))
      ) {
        gantries.push({
          pos: [sx, 0, sz],
          rotY,
          width: gantryWidth,
          asphaltWidth: trackWidthMeters,
          accent: s.accent,
          isStart: s.isStart,
        });
      }
    }

    const towers: { x: number; z: number; rotY: number }[] = [];
    const towerStep = Math.max(1, Math.floor(n / 14));
    for (let i = 0; i < n; i += towerStep) {
      const [cx, cz] = centerWorld[i];
      const [ox, oz] = outerWorld[i];
      const dx = ox - cx;
      const dz = oz - cz;
      const len = Math.hypot(dx, dz) || 1;
      const px = ox + (dx / len) * 3.4;
      const pz = oz + (dz / len) * 3.4;
      if (!isPointClearOfTrack(px, pz, centerWorld, halfWidth + 2.1)) continue;
      if (towers.some((t) => Math.hypot(t.x - px, t.z - pz) < 9.0)) continue;
      towers.push({ x: px, z: pz, rotY: Math.atan2(cx - px, cz - pz) });
    }

    const stands: { x: number; z: number; rotY: number }[] = [];
    const standStep = Math.max(1, Math.floor(n / 18));
    for (let i = 0; i < n; i += standStep) {
      const [cx, cz] = centerWorld[i];
      const [ox, oz] = outerWorld[i];
      const dx = ox - cx;
      const dz = oz - cz;
      const len = Math.hypot(dx, dz) || 1;
      const nx = dx / len;
      const nz = dz / len;
      const rotY = Math.atan2(-nx, -nz);

      for (const setback of [9.5, 13.5]) {
        const gx = ox + nx * setback;
        const gz = oz + nz * setback;
        const clearOfTrack = isBoxClearOfTrack(gx, gz, rotY, 7.6, 3.4, centerWorld, halfWidth + 2.8);
        const clearOfOtherStands = stands.every((s) => Math.hypot(s.x - gx, s.z - gz) > 18.5);
        if (clearOfTrack && clearOfOtherStands) {
          stands.push({ x: gx, z: gz, rotY });
          break;
        }
      }
      if (stands.length >= 6) break;
    }

    // Clearance-validated 2-tier Alpine Pines (same trees in both Day & Night!)
    const trees: { x: number; z: number; s: number; rotY: number }[] = [];
    for (let i = 0; i < 90; i++) {
      const seedA = Math.sin(i * 19.13 + 0.7) * 43758.5453;
      const fA = seedA - Math.floor(seedA);
      const seedR = Math.sin(i * 47.71 + 2.1) * 19341.123;
      const fR = seedR - Math.floor(seedR);
      const a = fA * Math.PI * 2;
      const r = 46 + fR * 52;
      const tx = Math.cos(a) * r * 1.15;
      const tz = Math.sin(a) * r * 0.9;
      if (!isPointClearOfTrack(tx, tz, centerWorld, halfWidth + 5.5)) continue;
      if (stands.some((s) => Math.hypot(s.x - tx, s.z - tz) < 11.5)) continue;
      trees.push({ x: tx, z: tz, s: 0.78 + fR * 0.72, rotY: i * 1.3 });
    }

    return {
      asphaltGeo,
      outerRunoffGeo,
      innerWallGeo,
      outerWallGeo,
      innerNeonGeo,
      outerNeonGeo,
      redKerbs,
      whiteKerbs,
      posts,
      gantries,
      towers,
      stands,
      trees,
    };
  }, [track]);

  useEffect(() => {
    return () => {
      data.asphaltGeo.dispose();
      data.outerRunoffGeo.dispose();
      data.innerWallGeo.dispose();
      data.outerWallGeo.dispose();
      data.innerNeonGeo.dispose();
      data.outerNeonGeo.dispose();
    };
  }, [data]);

  const redKerbRef = useRef<THREE.InstancedMesh>(null);
  const whiteKerbRef = useRef<THREE.InstancedMesh>(null);
  const postRef = useRef<THREE.InstancedMesh>(null);
  const mastRef = useRef<THREE.InstancedMesh>(null);
  const armRef = useRef<THREE.InstancedMesh>(null);
  const lampRef = useRef<THREE.InstancedMesh>(null);
  const standTierRef = useRef<THREE.InstancedMesh>(null);
  const standBackRef = useRef<THREE.InstancedMesh>(null);
  const standRoofRef = useRef<THREE.InstancedMesh>(null);
  const standLedRef = useRef<THREE.InstancedMesh>(null);
  const treeLowerRef = useRef<THREE.InstancedMesh>(null);
  const treeUpperRef = useRef<THREE.InstancedMesh>(null);
  const treeTrunkRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();

    if (redKerbRef.current) {
      data.redKerbs.forEach((k, i) => {
        dummy.position.set(k.x, 0.075, k.z);
        dummy.rotation.set(0, k.rotY, 0);
        dummy.scale.set(k.len, 1, 1);
        dummy.updateMatrix();
        redKerbRef.current!.setMatrixAt(i, dummy.matrix);
      });
      redKerbRef.current.instanceMatrix.needsUpdate = true;
    }
    if (whiteKerbRef.current) {
      data.whiteKerbs.forEach((k, i) => {
        dummy.position.set(k.x, 0.075, k.z);
        dummy.rotation.set(0, k.rotY, 0);
        dummy.scale.set(k.len, 1, 1);
        dummy.updateMatrix();
        whiteKerbRef.current!.setMatrixAt(i, dummy.matrix);
      });
      whiteKerbRef.current.instanceMatrix.needsUpdate = true;
    }
    if (postRef.current) {
      data.posts.forEach((p, i) => {
        dummy.position.set(p.x, 1.4, p.z);
        dummy.rotation.set(0, p.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postRef.current!.setMatrixAt(i, dummy.matrix);
      });
      postRef.current.instanceMatrix.needsUpdate = true;
    }
    data.towers.forEach((t, i) => {
      const sinY = Math.sin(t.rotY);
      const cosY = Math.cos(t.rotY);
      if (mastRef.current) {
        dummy.position.set(t.x, 5.2, t.z);
        dummy.rotation.set(0, t.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mastRef.current.setMatrixAt(i, dummy.matrix);
      }
      if (armRef.current) {
        dummy.position.set(t.x + sinY * 1.0, 10.1, t.z + cosY * 1.0);
        dummy.rotation.set(0, t.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        armRef.current.setMatrixAt(i, dummy.matrix);
      }
      if (lampRef.current) {
        dummy.position.set(t.x + sinY * 1.75, 9.92, t.z + cosY * 1.75);
        dummy.rotation.set(0, t.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        lampRef.current.setMatrixAt(i, dummy.matrix);
      }
    });
    if (mastRef.current) mastRef.current.instanceMatrix.needsUpdate = true;
    if (armRef.current) armRef.current.instanceMatrix.needsUpdate = true;
    if (lampRef.current) lampRef.current.instanceMatrix.needsUpdate = true;

    data.stands.forEach((s, i) => {
      const sinY = Math.sin(s.rotY);
      const cosY = Math.cos(s.rotY);
      if (standTierRef.current) {
        dummy.position.set(s.x + sinY * 0.4, 1.45, s.z + cosY * 0.4);
        dummy.rotation.set(0, s.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        standTierRef.current.setMatrixAt(i, dummy.matrix);
      }
      if (standBackRef.current) {
        dummy.position.set(s.x - sinY * 1.75, 2.65, s.z - cosY * 1.75);
        dummy.rotation.set(0, s.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        standBackRef.current.setMatrixAt(i, dummy.matrix);
      }
      if (standRoofRef.current) {
        dummy.position.set(s.x + sinY * 0.55, 5.0, s.z + cosY * 0.55);
        dummy.rotation.set(0, s.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        standRoofRef.current.setMatrixAt(i, dummy.matrix);
      }
      if (standLedRef.current) {
        dummy.position.set(s.x + sinY * 2.9, 4.92, s.z + cosY * 2.9);
        dummy.rotation.set(0, s.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        standLedRef.current.setMatrixAt(i, dummy.matrix);
      }
    });
    if (standTierRef.current) standTierRef.current.instanceMatrix.needsUpdate = true;
    if (standBackRef.current) standBackRef.current.instanceMatrix.needsUpdate = true;
    if (standRoofRef.current) standRoofRef.current.instanceMatrix.needsUpdate = true;
    if (standLedRef.current) standLedRef.current.instanceMatrix.needsUpdate = true;

    if (treeLowerRef.current && treeUpperRef.current && treeTrunkRef.current) {
      data.trees.forEach((tr, i) => {
        // Lower broad conifer tier
        dummy.position.set(tr.x, 2.1 * tr.s, tr.z);
        dummy.rotation.set(0, tr.rotY, 0);
        dummy.scale.set(tr.s, tr.s, tr.s);
        dummy.updateMatrix();
        treeLowerRef.current!.setMatrixAt(i, dummy.matrix);

        // Upper tapered conifer crown (offset rotation for fuller organic silhouette)
        dummy.position.set(tr.x, 3.85 * tr.s, tr.z);
        dummy.rotation.set(0, tr.rotY + 0.45, 0);
        dummy.scale.set(tr.s, tr.s, tr.s);
        dummy.updateMatrix();
        treeUpperRef.current!.setMatrixAt(i, dummy.matrix);

        // Trunk
        dummy.position.set(tr.x, 0.7 * tr.s, tr.z);
        dummy.rotation.set(0, tr.rotY, 0);
        dummy.scale.set(tr.s, tr.s, tr.s);
        dummy.updateMatrix();
        treeTrunkRef.current!.setMatrixAt(i, dummy.matrix);
      });
      treeLowerRef.current.instanceMatrix.needsUpdate = true;
      treeUpperRef.current.instanceMatrix.needsUpdate = true;
      treeTrunkRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [data]);

  return (
    <group>
      {/* Unified Manicured Alpine Turf */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
        <planeGeometry args={[420, 420]} />
        <meshStandardMaterial map={textures.groundTex} roughness={0.96} metalness={0.0} />
      </mesh>

      {/* FIA Striped Outer Runoff Apron */}
      <mesh geometry={data.outerRunoffGeo} frustumCulled={false}>
        <meshStandardMaterial
          map={textures.runoffTex}
          roughness={0.9}
          metalness={0.04}
          envMapIntensity={0.22}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Weathered Dark-Slate F1 Tarmac */}
      <mesh geometry={data.asphaltGeo} frustumCulled={false}>
        <meshStandardMaterial
          map={textures.asphaltTex}
          roughness={0.85}
          metalness={0.05}
          envMapIntensity={0.26}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Instanced 3D Red & White Apex Kerbs */}
      <instancedMesh ref={redKerbRef} args={[undefined, undefined, data.redKerbs.length]} frustumCulled={false}>
        <boxGeometry args={[1, 0.13, 0.45]} />
        <meshStandardMaterial
          color="#dc2626"
          emissive={isGolden ? '#000000' : '#7f1d1d'}
          emissiveIntensity={isGolden ? 0 : 0.22}
          roughness={0.62}
        />
      </instancedMesh>
      <instancedMesh ref={whiteKerbRef} args={[undefined, undefined, data.whiteKerbs.length]} frustumCulled={false}>
        <boxGeometry args={[1, 0.13, 0.45]} />
        <meshStandardMaterial color="#f1f5f9" roughness={0.65} />
      </instancedMesh>

      {/* Textured FIA Safety Barriers */}
      <mesh geometry={data.innerWallGeo} frustumCulled={false}>
        <meshStandardMaterial map={textures.barrierTex} roughness={0.7} metalness={0.15} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={data.outerWallGeo} frustumCulled={false}>
        <meshStandardMaterial map={textures.barrierTex} roughness={0.7} metalness={0.15} side={THREE.DoubleSide} />
      </mesh>

      {/* Outer Catch-Fence Stanchion Posts */}
      {data.posts.length > 0 && (
        <instancedMesh ref={postRef} args={[undefined, undefined, data.posts.length]} frustumCulled={false}>
          <boxGeometry args={[0.08, 2.1, 0.08]} />
          <meshStandardMaterial color={isGolden ? '#64748b' : '#334155'} metalness={0.7} roughness={0.4} />
        </instancedMesh>
      )}

      {/* Barrier Top Trim (Crisp Painted Accent in Day, Glowing LED in Night) */}
      <mesh geometry={data.innerNeonGeo} frustumCulled={false}>
        <meshStandardMaterial
          color="#0284c7"
          emissive="#38bdf8"
          emissiveIntensity={isGolden ? 0.35 : 1.5}
          toneMapped={isGolden}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh geometry={data.outerNeonGeo} frustumCulled={false}>
        <meshStandardMaterial
          color="#e11d48"
          emissive="#f43f5e"
          emissiveIntensity={isGolden ? 0.35 : 1.45}
          toneMapped={isGolden}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Start/Finish Gantry & Sector Bridges */}
      {data.gantries.map((g, gIdx) => (
        <group key={gIdx} position={g.pos} rotation={[0, g.rotY, 0]}>
          {g.isStart && (
            <mesh position={[0, 0.038, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[1.05, g.asphaltWidth - 0.5]} />
              <meshStandardMaterial map={textures.checkerTex} roughness={0.65} />
            </mesh>
          )}
          <mesh position={[0, 2.4, -g.width / 2]}>
            <boxGeometry args={[0.38, 4.8, 0.38]} />
            <meshStandardMaterial color={isGolden ? '#334155' : '#18181b'} metalness={0.75} roughness={0.3} />
          </mesh>
          <mesh position={[0, 2.4, g.width / 2]}>
            <boxGeometry args={[0.38, 4.8, 0.38]} />
            <meshStandardMaterial color={isGolden ? '#334155' : '#18181b'} metalness={0.75} roughness={0.3} />
          </mesh>
          <mesh position={[0, 4.68, 0]}>
            <boxGeometry args={[0.62, 0.56, g.width + 0.5]} />
            <meshStandardMaterial color={isGolden ? '#0f172a' : '#141821'} metalness={0.75} roughness={0.3} />
          </mesh>

          {g.isStart ? (
            [-2.0, -1.0, 0, 1.0, 2.0].map((zOff, idx) => (
              <mesh key={idx} position={[0.34, 4.68, zOff]}>
                <boxGeometry args={[0.06, 0.22, 0.42]} />
                <meshStandardMaterial
                  color="#34d399"
                  emissive="#10b981"
                  emissiveIntensity={isGolden ? 1.4 : 2.4}
                  toneMapped={false}
                />
              </mesh>
            ))
          ) : (
            <mesh position={[0.34, 4.68, 0]}>
              <boxGeometry args={[0.05, 0.14, g.width - 0.8]} />
              <meshStandardMaterial
                color={g.accent}
                emissive={g.accent}
                emissiveIntensity={isGolden ? 1.0 : 1.9}
                toneMapped={false}
              />
            </mesh>
          )}
        </group>
      ))}

      {/* Clearance-Validated Stadium Floodlight Pylons (Neutral in Day -> Glowing in Night) */}
      {data.towers.length > 0 && (
        <>
          <instancedMesh ref={mastRef} args={[undefined, undefined, data.towers.length]} frustumCulled={false}>
            <cylinderGeometry args={[0.1, 0.2, 10.4, 8]} />
            <meshStandardMaterial color={isGolden ? '#475569' : '#1e293b'} metalness={0.75} roughness={0.35} />
          </instancedMesh>
          <instancedMesh ref={armRef} args={[undefined, undefined, data.towers.length]} frustumCulled={false}>
            <boxGeometry args={[1.9, 0.18, 1.8]} />
            <meshStandardMaterial color={isGolden ? '#334155' : '#0f172a'} metalness={0.75} roughness={0.3} />
          </instancedMesh>
          <instancedMesh ref={lampRef} args={[undefined, undefined, data.towers.length]} frustumCulled={false}>
            <boxGeometry args={[1.7, 0.24, 0.15]} />
            <meshStandardMaterial
              color={isGolden ? '#cbd5e1' : '#f0f9ff'}
              emissive={isGolden ? '#000000' : '#bae6fd'}
              emissiveIntensity={isGolden ? 0.0 : 2.5}
              toneMapped={isGolden}
            />
          </instancedMesh>
        </>
      )}

      {/* Clearance-Validated Multi-Tier F1 Grandstands */}
      {data.stands.length > 0 && (
        <>
          <instancedMesh ref={standTierRef} args={[undefined, undefined, data.stands.length]} frustumCulled={false}>
            <boxGeometry args={[13.6, 2.9, 4.2]} />
            <meshStandardMaterial map={textures.standTex} roughness={0.78} metalness={0.12} />
          </instancedMesh>
          <instancedMesh ref={standBackRef} args={[undefined, undefined, data.stands.length]} frustumCulled={false}>
            <boxGeometry args={[13.8, 5.3, 1.4]} />
            <meshStandardMaterial color={isGolden ? '#334155' : '#111622'} roughness={0.7} metalness={0.25} />
          </instancedMesh>
          <instancedMesh ref={standRoofRef} args={[undefined, undefined, data.stands.length]} frustumCulled={false}>
            <boxGeometry args={[14.2, 0.28, 5.2]} />
            <meshStandardMaterial color={isGolden ? '#e2e8f0' : '#1b2232'} roughness={0.5} metalness={0.45} />
          </instancedMesh>
          <instancedMesh ref={standLedRef} args={[undefined, undefined, data.stands.length]} frustumCulled={false}>
            <boxGeometry args={[14.0, 0.14, 0.14]} />
            <meshStandardMaterial
              color={isGolden ? '#0ea5e9' : '#e2e8f0'}
              emissive="#7dd3fc"
              emissiveIntensity={isGolden ? 0.45 : 1.6}
              toneMapped={isGolden}
            />
          </instancedMesh>
        </>
      )}

      {/* Unified Alpine Mountain Horizon Ring (Sunlit in Day, Midnight Silhouette in Night) */}
      <mesh geometry={mountainGeo} frustumCulled={false}>
        <meshStandardMaterial
          vertexColors
          color={isGolden ? '#ffffff' : '#1e293b'}
          roughness={0.95}
          metalness={0.0}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Unified 2-Tier Alpine Conifer Pines (Always Present — Same Physical Circuit!) */}
      {data.trees.length > 0 && (
        <>
          <instancedMesh ref={treeLowerRef} args={[undefined, undefined, data.trees.length]} frustumCulled={false}>
            <coneGeometry args={[1.55, 2.7, 7]} />
            <meshStandardMaterial color={isGolden ? '#1d3c28' : '#0c1c16'} roughness={0.94} />
          </instancedMesh>
          <instancedMesh ref={treeUpperRef} args={[undefined, undefined, data.trees.length]} frustumCulled={false}>
            <coneGeometry args={[1.1, 2.6, 7]} />
            <meshStandardMaterial color={isGolden ? '#254c32' : '#10241c'} roughness={0.94} />
          </instancedMesh>
          <instancedMesh ref={treeTrunkRef} args={[undefined, undefined, data.trees.length]} frustumCulled={false}>
            <cylinderGeometry args={[0.18, 0.28, 1.4, 6]} />
            <meshStandardMaterial color={isGolden ? '#452c1e' : '#1c1410'} roughness={0.95} />
          </instancedMesh>
        </>
      )}
    </group>
  );
}