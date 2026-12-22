import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BOARD_3D_SURFACE_Y,
  CLOCKWISE_SEATS,
  OUTER_TRACK_COORDS,
  SEAT_THEMES,
  gridToWorld3D,
  type SeatIndex,
} from '../game/boardGeometry.ts';
import type { SceneMaterialLibrary } from './materials.ts';

export interface BoardMeshHandle {
  group: THREE.Group;
  targetGroup: THREE.Group;
  dispose: () => void;
}

/**
 * Gộp mọi mesh tĩnh cùng material (và cùng cờ shadow/renderOrder) thành một mesh.
 * Bàn cờ là vật trang trí tĩnh nên gộp không đổi hình ảnh, nhưng giảm mạnh draw call
 * (mỗi material còn đúng một lần vẽ thay vì hàng chục mảnh nhỏ).
 * `skip` giữ nguyên nhánh động (vòng chọn mục tiêu).
 */
function mergeStaticMeshes(root: THREE.Group, skip: THREE.Object3D): THREE.BufferGeometry[] {
  root.updateWorldMatrix(true, true);
  const rootInverse = new THREE.Matrix4().copy(root.matrixWorld).invert();

  interface Bucket {
    material: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    renderOrder: number;
    geometries: THREE.BufferGeometry[];
  }
  const buckets = new Map<string, Bucket>();
  const originals: THREE.Mesh[] = [];

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
    if (Array.isArray(mesh.material)) return;
    for (let parent: THREE.Object3D | null = mesh; parent; parent = parent.parent) {
      if (parent === skip) return;
    }
    originals.push(mesh);
    const material = mesh.material as THREE.Material;
    const key = `${material.uuid}|${mesh.castShadow ? 1 : 0}|${mesh.receiveShadow ? 1 : 0}|${mesh.renderOrder}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material,
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
        renderOrder: mesh.renderOrder,
        geometries: [],
      };
      buckets.set(key, bucket);
    }

    let geo = mesh.geometry.clone();
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(rootInverse, mesh.matrixWorld));
    if (geo.index) geo = geo.toNonIndexed();
    for (const name of Object.keys(geo.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') geo.deleteAttribute(name);
    }
    if (!geo.getAttribute('uv') && geo.getAttribute('position')) {
      const count = geo.getAttribute('position').count;
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    bucket.geometries.push(geo);
  });

  const mergedGeometries: THREE.BufferGeometry[] = [];
  for (const bucket of buckets.values()) {
    const geo =
      bucket.geometries.length === 1
        ? bucket.geometries[0]
        : mergeGeometries(bucket.geometries, false);
    if (!geo) {
      bucket.geometries.forEach((g) => g.dispose());
      continue;
    }
    const mesh = new THREE.Mesh(geo, bucket.material);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = bucket.receiveShadow;
    mesh.renderOrder = bucket.renderOrder;
    root.add(mesh);
    mergedGeometries.push(geo);
    if (bucket.geometries.length > 1) bucket.geometries.forEach((g) => g.dispose());
  }

  originals.forEach((mesh) => mesh.removeFromParent());
  return mergedGeometries;
}

function createRoundedSquareShape(size: number, radius: number): THREE.Shape {
  const half = size / 2;
  const r = Math.min(radius, half);
  const shape = new THREE.Shape();
  shape.moveTo(-half + r, -half);
  shape.lineTo(half - r, -half);
  shape.quadraticCurveTo(half, -half, half, -half + r);
  shape.lineTo(half, half - r);
  shape.quadraticCurveTo(half, half, half - r, half);
  shape.lineTo(-half + r, half);
  shape.quadraticCurveTo(-half, half, -half, half - r);
  shape.lineTo(-half, -half + r);
  shape.quadraticCurveTo(-half, -half, -half + r, -half);
  return shape;
}

function createRoundedRectShape(width: number, height: number, radius: number): THREE.Shape {
  const hw = width / 2;
  const hh = height / 2;
  const r = Math.min(radius, hw, hh);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return shape;
}

function createPetalShape(length: number, width: number): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(-width, length * 0.36, -width, length * 0.82, 0, length);
  shape.bezierCurveTo(width, length * 0.82, width, length * 0.36, 0, 0);
  return shape;
}

/**
 * Arrow chevron pointing along +Y in 2D shape space.
 * After rotateX(-Math.PI / 2), +Y points along -Z in 3D world space.
 */
function createChevronShape(length: number, halfWidth: number, thickness: number): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, length * 0.55);
  shape.lineTo(halfWidth, -length * 0.15);
  shape.lineTo(halfWidth - thickness, -length * 0.45);
  shape.lineTo(0, length * 0.08);
  shape.lineTo(-(halfWidth - thickness), -length * 0.45);
  shape.lineTo(-halfWidth, -length * 0.15);
  shape.closePath();
  return shape;
}

/**
 * Crisp 4-point star emblem centered at origin for start medallions.
 */
function createFourPointStarShape(outerR: number, innerR: number): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i / 8) * Math.PI * 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

/**
 * Rotation around +Y that turns the local -Z axis outward from the board center
 * toward each seat's own finish arm / '6' tile:
 *   x' = -sin(rotY), z' = -cos(rotY)
 * Seat 0 (-X) -> +PI/2, Seat 1 (-Z) -> 0, Seat 2 (+X) -> -PI/2, Seat 3 (+Z) -> PI.
 */
const SEAT_OUTWARD_ROT_Y: Record<SeatIndex, number> = {
  0: Math.PI / 2,
  1: 0,
  2: -Math.PI / 2,
  3: Math.PI,
};

/**
 * Rotation around +Y pointing inward from each outer gate tile into its finish lane.
 * Also used for the 1..6 finish-lane numerals so their top points toward the center:
 * Seat 0 gate (7,0) points +X (-PI/2), Seat 1 gate (0,7) points +Z (PI),
 * Seat 2 gate (7,14) points -X (+PI/2), Seat 3 gate (14,7) points -Z (0).
 */
const SEAT_GATE_INWARD_ROT_Y: Record<SeatIndex, number> = {
  0: -Math.PI / 2,
  1: Math.PI,
  2: Math.PI / 2,
  3: 0,
};

/** Dồn UV của geometry vào ô `col` trong atlas `cols` ô (mỗi ô trải 0..1). */
function remapUvToAtlasCell(geo: THREE.BufferGeometry, col: number, cols: number): void {
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    uv.setX(i, (col + uv.getX(i)) / cols);
  }
  uv.needsUpdate = true;
}

export function createToyBoard(
  mats: SceneMaterialLibrary,
  castShadows: boolean
): BoardMeshHandle {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const extraMaterials: THREE.Material[] = [];
  const instancedMeshes: THREE.InstancedMesh[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    extraMaterials.push(m);
    return m;
  };
  const trackInstanced = (mesh: THREE.InstancedMesh): THREE.InstancedMesh => {
    instancedMeshes.push(mesh);
    return mesh;
  };

  // Shared ornamental materials harmonized with the terracotta lacquer board
  const lotusCreamMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#FFF7E6',
      roughness: 0.44,
      metalness: 0.02,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const lotusGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#F6CF72',
      roughness: 0.34,
      metalness: 0.32,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const trackBedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#914F3A',
      roughness: 0.68,
      metalness: 0.02,
      envMapIntensity: 0.2,
    })
  );
  const discInlayMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#DFC69B',
      roughness: 0.52,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  // Tabletop studio floor disc beneath the board
  const tableGeo = trackGeo(new THREE.CylinderGeometry(28, 28, 0.2, 48));
  const tableMesh = new THREE.Mesh(tableGeo, mats.tabletop);
  tableMesh.position.y = -0.14;
  tableMesh.receiveShadow = true;
  group.add(tableMesh);

  // Layer 1: Bevelled Terracotta Square Board Base (16.4 x 16.4)
  const boardShape = createRoundedSquareShape(16.4, 0.85);
  const baseGeo = trackGeo(
    new THREE.ExtrudeGeometry(boardShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.05,
      bevelSegments: 3,
    })
  );
  baseGeo.rotateX(-Math.PI / 2);
  const baseMesh = new THREE.Mesh(baseGeo, mats.terracottaBase);
  baseMesh.position.y = 0;
  baseMesh.castShadow = castShadows;
  baseMesh.receiveShadow = true;
  group.add(baseMesh);

  // Layer 2: Seamless continuous rounded outer rim frame
  const rimOuter = createRoundedSquareShape(16.05, 0.72);
  const rimInner = createRoundedSquareShape(15.72, 0.56);
  rimOuter.holes.push(rimInner);
  const outerRimGeo = trackGeo(
    new THREE.ExtrudeGeometry(rimOuter, {
      depth: 0.042,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
    })
  );
  outerRimGeo.rotateX(-Math.PI / 2);
  const rimMesh = new THREE.Mesh(outerRimGeo, mats.terracottaRim);
  rimMesh.position.set(0, BOARD_3D_SURFACE_Y, 0);
  rimMesh.receiveShadow = true;
  group.add(rimMesh);

  // Continuous gilded lacquer inlay pinstripe inside the outer rim
  const inlayOuter = createRoundedSquareShape(15.54, 0.54);
  const inlayInner = createRoundedSquareShape(15.42, 0.48);
  inlayOuter.holes.push(inlayInner);
  const inlayGeo = trackGeo(
    new THREE.ExtrudeGeometry(inlayOuter, {
      depth: 0.014,
      bevelEnabled: false,
    })
  );
  inlayGeo.rotateX(-Math.PI / 2);
  const inlayMesh = new THREE.Mesh(inlayGeo, mats.goldTrim);
  inlayMesh.position.set(0, BOARD_3D_SURFACE_Y + 0.002, 0);
  inlayMesh.receiveShadow = true;
  group.add(inlayMesh);

  // Four symmetric corner gold diamond studs nestled cleanly in the diagonal corner pockets
  const cornerStudGeo = trackGeo(new THREE.OctahedronGeometry(0.11, 0));
  const cornerStudCoords: [number, number][] = [
    [-7.34, -7.34],
    [7.34, -7.34],
    [7.34, 7.34],
    [-7.34, 7.34],
  ];
  cornerStudCoords.forEach(([cx, cz]) => {
    const stud = new THREE.Mesh(cornerStudGeo, mats.goldTrim);
    stud.position.set(cx, BOARD_3D_SURFACE_Y + 0.024, cz);
    stud.scale.set(1, 0.34, 1);
    group.add(stud);
  });

  // Subtle recessed cross-shaped track runner connecting all 52 stepping discs
  const armRunnerShape = createRoundedRectShape(14.9, 3.04, 0.55);
  const armRunnerGeo = trackGeo(
    new THREE.ExtrudeGeometry(armRunnerShape, {
      depth: 0.014,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 1,
    })
  );
  armRunnerGeo.rotateX(-Math.PI / 2);
  const armX = new THREE.Mesh(armRunnerGeo, trackBedMat);
  armX.position.set(0, BOARD_3D_SURFACE_Y + 0.002, 0);
  armX.receiveShadow = true;
  const armZ = new THREE.Mesh(armRunnerGeo, trackBedMat);
  armZ.position.set(0, BOARD_3D_SURFACE_Y + 0.002, 0);
  armZ.rotation.y = Math.PI / 2;
  armZ.receiveShadow = true;
  group.add(armX, armZ);

  // 4 Quadrant Home Yards (5.55 x 5.55) with inset gold borders, 8-petal lotus inlays & balanced pads
  const yardShape = createRoundedSquareShape(5.55, 0.52);
  const yardGeo = trackGeo(
    new THREE.ExtrudeGeometry(yardShape, {
      depth: 0.045,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
    })
  );
  yardGeo.rotateX(-Math.PI / 2);

  const yardFrameOuter = createRoundedSquareShape(5.14, 0.36);
  const yardFrameInner = createRoundedSquareShape(5.02, 0.3);
  yardFrameOuter.holes.push(yardFrameInner);
  const yardFrameGeo = trackGeo(
    new THREE.ExtrudeGeometry(yardFrameOuter, {
      depth: 0.012,
      bevelEnabled: false,
    })
  );
  yardFrameGeo.rotateX(-Math.PI / 2);

  // Outer cardinal lotus petals (point N/S/E/W cleanly between the 4 corner stable pads)
  const yardOuterPetalShape = createPetalShape(1.42, 0.44);
  const yardOuterPetalGeo = trackGeo(
    new THREE.ExtrudeGeometry(yardOuterPetalShape, { depth: 0.01, bevelEnabled: false })
  );
  yardOuterPetalGeo.rotateX(-Math.PI / 2);

  // Inner diagonal lotus petals (sit gracefully between the center hub and the pads)
  const yardInnerPetalShape = createPetalShape(0.88, 0.27);
  const yardInnerPetalGeo = trackGeo(
    new THREE.ExtrudeGeometry(yardInnerPetalShape, { depth: 0.012, bevelEnabled: false })
  );
  yardInnerPetalGeo.rotateX(-Math.PI / 2);

  const yardHubRingGeo = trackGeo(new THREE.TorusGeometry(0.28, 0.024, 8, 28));
  const yardHubCoreGeo = trackGeo(new THREE.CylinderGeometry(0.21, 0.23, 0.022, 24));
  const yardCornerDotGeo = trackGeo(new THREE.SphereGeometry(0.055, 10, 8));

  // Stable pads: crisp cream porcelain saucer + inner fine gold ring + outer gold rim
  const padGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.48, 0.03, 28));
  const padRimGeo = trackGeo(new THREE.TorusGeometry(0.46, 0.032, 8, 28));
  const padInnerRingGeo = trackGeo(new THREE.RingGeometry(0.32, 0.355, 28));

  const _instDummy = new THREE.Object3D();
  const outerPetalSpecsYard: Array<{ x: number; z: number; rotY: number }> = [];
  const innerPetalSpecsYard: Array<{ x: number; z: number; rotY: number }> = [];
  const padPositions: Array<{ x: number; z: number }> = [];
  const cornerDotPositions: Array<{ x: number; z: number }> = [];

  CLOCKWISE_SEATS.forEach((seat) => {
    const theme = SEAT_THEMES[seat];
    const center = gridToWorld3D(theme.yardOrigin.row + 2.5, theme.yardOrigin.col + 2.5);

    const yardMesh = new THREE.Mesh(yardGeo, mats.seatMatte[seat]);
    yardMesh.position.set(center.x, BOARD_3D_SURFACE_Y, center.z);
    yardMesh.receiveShadow = true;
    group.add(yardMesh);

    const yardFrame = new THREE.Mesh(yardFrameGeo, mats.goldTrim);
    yardFrame.position.set(center.x, BOARD_3D_SURFACE_Y + 0.048, center.z);
    yardFrame.receiveShadow = true;
    group.add(yardFrame);

    // Central lotus hub ring + ivory cabochon button
    const hubRing = new THREE.Mesh(yardHubRingGeo, mats.goldTrim);
    hubRing.position.set(center.x, BOARD_3D_SURFACE_Y + 0.056, center.z);
    hubRing.rotation.x = Math.PI / 2;
    group.add(hubRing);

    const hubCore = new THREE.Mesh(yardHubCoreGeo, mats.warmCreamTile);
    hubCore.position.set(center.x, BOARD_3D_SURFACE_Y + 0.056, center.z);
    group.add(hubCore);

    // 4 cardinal outer cream petals + 4 diagonal inner gold-cream petals
    [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2].forEach((rot) => {
      outerPetalSpecsYard.push({ x: center.x, z: center.z, rotY: rot });
      innerPetalSpecsYard.push({ x: center.x, z: center.z, rotY: rot + Math.PI / 4 });
    });

    // 4 delicate corner bead studs inside the rounded yard gold border
    [
      [-2.18, -2.18],
      [2.18, -2.18],
      [2.18, 2.18],
      [-2.18, 2.18],
    ].forEach(([dx, dz]) => {
      cornerDotPositions.push({ x: center.x + dx, z: center.z + dz });
    });

    // 4 circular stable pads symmetrically centered around yardCenter
    theme.stablePads.forEach((pad) => {
      const p3d = gridToWorld3D(pad.row, pad.col);
      padPositions.push({ x: p3d.x, z: p3d.z });
    });
  });

  const yardOuterPetals = trackInstanced(
    new THREE.InstancedMesh(
      yardOuterPetalGeo,
      lotusCreamMat,
      outerPetalSpecsYard.length
    )
  );
  yardOuterPetals.renderOrder = 1;
  outerPetalSpecsYard.forEach(({ x, z, rotY }, idx) => {
    _instDummy.position.set(x, BOARD_3D_SURFACE_Y + 0.05, z);
    _instDummy.rotation.set(0, rotY, 0);
    _instDummy.scale.set(1, 1, 1);
    _instDummy.updateMatrix();
    yardOuterPetals.setMatrixAt(idx, _instDummy.matrix);
  });
  yardOuterPetals.instanceMatrix.needsUpdate = true;
  yardOuterPetals.computeBoundingSphere();
  group.add(yardOuterPetals);

  const yardInnerPetals = trackInstanced(
    new THREE.InstancedMesh(
      yardInnerPetalGeo,
      lotusGoldMat,
      innerPetalSpecsYard.length
    )
  );
  yardInnerPetals.renderOrder = 2;
  innerPetalSpecsYard.forEach(({ x, z, rotY }, idx) => {
    _instDummy.position.set(x, BOARD_3D_SURFACE_Y + 0.052, z);
    _instDummy.rotation.set(0, rotY, 0);
    _instDummy.scale.set(1, 1, 1);
    _instDummy.updateMatrix();
    yardInnerPetals.setMatrixAt(idx, _instDummy.matrix);
  });
  yardInnerPetals.instanceMatrix.needsUpdate = true;
  yardInnerPetals.computeBoundingSphere();
  group.add(yardInnerPetals);

  const cornerDotsInstanced = trackInstanced(
    new THREE.InstancedMesh(
      yardCornerDotGeo,
      mats.goldTrim,
      cornerDotPositions.length
    )
  );
  cornerDotPositions.forEach((pos, idx) => {
    _instDummy.position.set(pos.x, BOARD_3D_SURFACE_Y + 0.056, pos.z);
    _instDummy.rotation.set(0, 0, 0);
    _instDummy.scale.set(1, 0.55, 1);
    _instDummy.updateMatrix();
    cornerDotsInstanced.setMatrixAt(idx, _instDummy.matrix);
  });
  cornerDotsInstanced.instanceMatrix.needsUpdate = true;
  cornerDotsInstanced.computeBoundingSphere();
  group.add(cornerDotsInstanced);

  const padsInstanced = trackInstanced(
    new THREE.InstancedMesh(padGeo, mats.warmCreamTile, padPositions.length)
  );
  padsInstanced.receiveShadow = true;
  const padRimsInstanced = trackInstanced(
    new THREE.InstancedMesh(padRimGeo, mats.goldTrim, padPositions.length)
  );
  const padInnerRings = trackInstanced(
    new THREE.InstancedMesh(padInnerRingGeo, discInlayMat, padPositions.length)
  );
  padPositions.forEach((p3d, idx) => {
    _instDummy.position.set(p3d.x, BOARD_3D_SURFACE_Y + 0.052, p3d.z);
    _instDummy.rotation.set(0, 0, 0);
    _instDummy.scale.set(1, 1, 1);
    _instDummy.updateMatrix();
    padsInstanced.setMatrixAt(idx, _instDummy.matrix);

    _instDummy.position.set(p3d.x, BOARD_3D_SURFACE_Y + 0.068, p3d.z);
    _instDummy.rotation.set(Math.PI / 2, 0, 0);
    _instDummy.updateMatrix();
    padRimsInstanced.setMatrixAt(idx, _instDummy.matrix);

    _instDummy.position.set(p3d.x, BOARD_3D_SURFACE_Y + 0.068, p3d.z);
    _instDummy.rotation.set(-Math.PI / 2, 0, 0);
    _instDummy.updateMatrix();
    padInnerRings.setMatrixAt(idx, _instDummy.matrix);
  });
  padsInstanced.instanceMatrix.needsUpdate = true;
  padRimsInstanced.instanceMatrix.needsUpdate = true;
  padInnerRings.instanceMatrix.needsUpdate = true;
  padsInstanced.computeBoundingSphere();
  padRimsInstanced.computeBoundingSphere();
  padInnerRings.computeBoundingSphere();
  group.add(padsInstanced, padRimsInstanced, padInnerRings);

  // Layer 3: 52 Outer Track Stepping Discs (porcelain-grooved LatheGeometry toy medallions)
  const discProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.43, 0.0),
    new THREE.Vector2(0.42, 0.036),
    new THREE.Vector2(0.38, 0.056),
    new THREE.Vector2(0.0, 0.056),
  ];
  const discGeo = trackGeo(new THREE.LatheGeometry(discProfile, 26));
  const discRingGeo = trackGeo(new THREE.RingGeometry(0.26, 0.31, 26));

  const startProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.47, 0.0),
    new THREE.Vector2(0.46, 0.044),
    new THREE.Vector2(0.42, 0.066),
    new THREE.Vector2(0.0, 0.066),
  ];
  const startDiscGeo = trackGeo(new THREE.LatheGeometry(startProfile, 26));
  const startGoldRimGeo = trackGeo(new THREE.TorusGeometry(0.452, 0.022, 8, 28));
  const gateGoldRimGeo = trackGeo(new THREE.TorusGeometry(0.415, 0.02, 8, 28));

  const startStarShape = createFourPointStarShape(0.27, 0.11);
  const startStarGeo = trackGeo(
    new THREE.ExtrudeGeometry(startStarShape, {
      depth: 0.012,
      bevelEnabled: false,
    })
  );
  startStarGeo.rotateX(-Math.PI / 2);

  const gateChevronShape = createChevronShape(0.36, 0.21, 0.095);
  const gateChevronGeo = trackGeo(
    new THREE.ExtrudeGeometry(gateChevronShape, {
      depth: 0.014,
      bevelEnabled: false,
    })
  );
  gateChevronGeo.rotateX(-Math.PI / 2);

  const creamTrackPositions: Array<{ x: number; z: number }> = [];
  const startStarPositions: Array<{ x: number; z: number }> = [];

  OUTER_TRACK_COORDS.forEach((coord, globalIdx) => {
    const pos = gridToWorld3D(coord.row, coord.col);
    const startSeat = CLOCKWISE_SEATS.find(
      (s) => SEAT_THEMES[s].startTrackIndex === globalIdx
    );
    const gateSeat = CLOCKWISE_SEATS.find(
      (s) => SEAT_THEMES[s].gateTrackIndex === globalIdx
    );

    if (startSeat !== undefined) {
      const tile = new THREE.Mesh(startDiscGeo, mats.seatMatte[startSeat]);
      tile.position.set(pos.x, BOARD_3D_SURFACE_Y, pos.z);
      tile.receiveShadow = true;
      group.add(tile);

      const startRim = new THREE.Mesh(startGoldRimGeo, mats.goldTrim);
      startRim.position.set(pos.x, BOARD_3D_SURFACE_Y + 0.06, pos.z);
      startRim.rotation.x = Math.PI / 2;
      group.add(startRim);

      startStarPositions.push({ x: pos.x, z: pos.z });
    } else if (gateSeat !== undefined) {
      const tile = new THREE.Mesh(discGeo, mats.seatPad[gateSeat]);
      tile.position.set(pos.x, BOARD_3D_SURFACE_Y, pos.z);
      tile.receiveShadow = true;
      group.add(tile);

      const gateRim = new THREE.Mesh(gateGoldRimGeo, mats.goldTrim);
      gateRim.position.set(pos.x, BOARD_3D_SURFACE_Y + 0.052, pos.z);
      gateRim.rotation.x = Math.PI / 2;
      group.add(gateRim);

      const chevron = new THREE.Mesh(gateChevronGeo, mats.seatMatte[gateSeat]);
      chevron.position.set(pos.x, BOARD_3D_SURFACE_Y + 0.056, pos.z);
      chevron.rotation.y = SEAT_GATE_INWARD_ROT_Y[gateSeat];
      group.add(chevron);
    } else {
      creamTrackPositions.push({ x: pos.x, z: pos.z });
    }
  });

  if (creamTrackPositions.length > 0) {
    const creamDiscsInstanced = trackInstanced(
      new THREE.InstancedMesh(
        discGeo,
        mats.warmCreamTile,
        creamTrackPositions.length
      )
    );
    creamDiscsInstanced.receiveShadow = true;

    const discRingsInstanced = trackInstanced(
      new THREE.InstancedMesh(
        discRingGeo,
        discInlayMat,
        creamTrackPositions.length
      )
    );

    creamTrackPositions.forEach((pos, idx) => {
      _instDummy.position.set(pos.x, BOARD_3D_SURFACE_Y, pos.z);
      _instDummy.rotation.set(0, 0, 0);
      _instDummy.scale.set(1, 1, 1);
      _instDummy.updateMatrix();
      creamDiscsInstanced.setMatrixAt(idx, _instDummy.matrix);

      _instDummy.position.set(pos.x, BOARD_3D_SURFACE_Y + 0.057, pos.z);
      _instDummy.rotation.set(-Math.PI / 2, 0, 0);
      _instDummy.updateMatrix();
      discRingsInstanced.setMatrixAt(idx, _instDummy.matrix);
    });
    creamDiscsInstanced.instanceMatrix.needsUpdate = true;
    discRingsInstanced.instanceMatrix.needsUpdate = true;
    creamDiscsInstanced.computeBoundingSphere();
    discRingsInstanced.computeBoundingSphere();
    group.add(creamDiscsInstanced, discRingsInstanced);
  }

  if (startStarPositions.length > 0) {
    // 8-point compass star formed by two crossed 4-point cream stars on each start medallion
    const starPrimary = trackInstanced(
      new THREE.InstancedMesh(
        startStarGeo,
        mats.warmCreamTile,
        startStarPositions.length
      )
    );
    const starSecondary = trackInstanced(
      new THREE.InstancedMesh(
        startStarGeo,
        mats.goldTrim,
        startStarPositions.length
      )
    );
    startStarPositions.forEach((pos, idx) => {
      _instDummy.position.set(pos.x, BOARD_3D_SURFACE_Y + 0.066, pos.z);
      _instDummy.rotation.set(0, 0, 0);
      _instDummy.scale.set(1, 1, 1);
      _instDummy.updateMatrix();
      starPrimary.setMatrixAt(idx, _instDummy.matrix);

      _instDummy.position.set(pos.x, BOARD_3D_SURFACE_Y + 0.065, pos.z);
      _instDummy.rotation.set(0, Math.PI / 4, 0);
      _instDummy.scale.set(0.72, 1, 0.72);
      _instDummy.updateMatrix();
      starSecondary.setMatrixAt(idx, _instDummy.matrix);
    });
    starPrimary.instanceMatrix.needsUpdate = true;
    starSecondary.instanceMatrix.needsUpdate = true;
    starPrimary.computeBoundingSphere();
    starSecondary.computeBoundingSphere();
    group.add(starPrimary, starSecondary);
  }

  // 4 Finish Lanes (Bevelled numbered 1..6 tiles flanked by slim gilded rails)
  const finishTileGeo = trackGeo(new RoundedBoxGeometry(0.86, 0.064, 0.86, 2, 0.08));
  const laneRailGeo = trackGeo(new THREE.BoxGeometry(0.036, 0.022, 5.75));
  CLOCKWISE_SEATS.forEach((seat) => {
    const theme = SEAT_THEMES[seat];
    theme.finishCells.forEach((coord, idx) => {
      const pos = gridToWorld3D(coord.row, coord.col);
      // Cùng một atlas 6 số cho cả làn: mỗi ô chỉ khác UV nên gộp được thành một draw call.
      const tileGeo = trackGeo(finishTileGeo.clone());
      remapUvToAtlasCell(tileGeo, idx, 6);
      const tile = new THREE.Mesh(tileGeo, mats.finishTileMaterials[seat]);
      tile.position.set(pos.x, BOARD_3D_SURFACE_Y + 0.022, pos.z);
      // Đỉnh chữ số hướng về tâm (cùng chiều mũi tên cổng vào), để dãy 1→6
      // xuôi theo hướng đi của làn và đọc đúng chiều khi nhìn từ phía ngoài làn đó.
      tile.rotation.y = SEAT_GATE_INWARD_ROT_Y[seat];
      tile.receiveShadow = true;
      group.add(tile);
    });

    // Slim flanking gold lane trim rails leading directly into the center royal lotus
    const isHorizontal = seat === 0 || seat === 2;
    const armMid = gridToWorld3D(
      (theme.finishCells[0].row + theme.finishCells[5].row) / 2,
      (theme.finishCells[0].col + theme.finishCells[5].col) / 2
    );
    [-0.48, 0.48].forEach((offset) => {
      const rail = new THREE.Mesh(laneRailGeo, mats.goldTrim);
      if (isHorizontal) {
        rail.rotation.y = Math.PI / 2;
        rail.position.set(armMid.x, BOARD_3D_SURFACE_Y + 0.024, armMid.z + offset);
      } else {
        rail.position.set(armMid.x + offset, BOARD_3D_SURFACE_Y + 0.024, armMid.z);
      }
      group.add(rail);
    });
  });

  // Center Royal Lotus Goal Emblem (nested cleanly inside the four '6' tiles at ±0.57)
  const centerPadShape = createRoundedSquareShape(1.08, 0.22);
  const centerPadGeo = trackGeo(
    new THREE.ExtrudeGeometry(centerPadShape, {
      depth: 0.04,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
    })
  );
  centerPadGeo.rotateX(-Math.PI / 2);
  const centerPad = new THREE.Mesh(centerPadGeo, mats.terracottaRim);
  centerPad.position.set(0, BOARD_3D_SURFACE_Y, 0);
  centerPad.receiveShadow = true;
  group.add(centerPad);

  // Diagonal outer gold-and-cream petals filling the 4 corners between the '6' tiles
  const diagPetalShape = createPetalShape(0.62, 0.16);
  const diagPetalGeo = trackGeo(
    new THREE.ExtrudeGeometry(diagPetalShape, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 2,
    })
  );
  diagPetalGeo.rotateX(-Math.PI / 2);
  [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4].forEach((rotY) => {
    const dp = new THREE.Mesh(diagPetalGeo, mats.goldTrim);
    dp.position.set(0, BOARD_3D_SURFACE_Y + 0.036, 0);
    dp.rotation.y = rotY;
    group.add(dp);
  });

  // Primary glossy seat-colored lotus petals oriented strictly toward each player's own '6' tile
  const centerPetalShape = createPetalShape(0.51, 0.21);
  const centerPetalGeo = trackGeo(
    new THREE.ExtrudeGeometry(centerPetalShape, {
      depth: 0.024,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.006,
      bevelSegments: 2,
    })
  );
  centerPetalGeo.rotateX(-Math.PI / 2);

  CLOCKWISE_SEATS.forEach((seat) => {
    const petal = new THREE.Mesh(centerPetalGeo, mats.seatPlastic[seat]);
    petal.position.set(0, BOARD_3D_SURFACE_Y + 0.044, 0);
    petal.rotation.y = SEAT_OUTWARD_ROT_Y[seat];
    group.add(petal);
  });

  // Golden scalloped stamen bead ring around the glowing center cabochon
  const stamenGeo = trackGeo(new THREE.SphereGeometry(0.038, 10, 8));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const bead = new THREE.Mesh(stamenGeo, mats.goldTrim);
    bead.position.set(Math.cos(a) * 0.205, BOARD_3D_SURFACE_Y + 0.072, Math.sin(a) * 0.205);
    bead.scale.set(1, 0.65, 1);
    group.add(bead);
  }

  // Center glowing mint/gold pistil cabochon
  const pistilGeo = trackGeo(new THREE.CylinderGeometry(0.155, 0.175, 0.042, 24));
  const pistilMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#F3C75F',
      emissive: '#49BBA4',
      emissiveIntensity: 0.24,
      roughness: 0.26,
      metalness: 0.3,
    })
  );
  const pistil = new THREE.Mesh(pistilGeo, pistilMat);
  pistil.position.set(0, BOARD_3D_SURFACE_Y + 0.066, 0);
  group.add(pistil);

  // Target selection ring container (updated dynamically when human selects a horse)
  const targetGroup = new THREE.Group();
  group.add(targetGroup);

  // Gộp mesh tĩnh theo material để giảm draw call; vòng chọn mục tiêu giữ riêng.
  const mergedGeometries = mergeStaticMeshes(group, targetGroup);

  return {
    group,
    targetGroup,
    dispose: () => {
      instancedMeshes.forEach((im) => im.dispose());
      geometries.forEach((g) => g.dispose());
      mergedGeometries.forEach((g) => g.dispose());
      extraMaterials.forEach((m) => m.dispose());
    },
  };
}
