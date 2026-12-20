import * as THREE from 'three';
import type { ZodiacSculptFn } from '../shared.ts';

export const sculptZodiac: ZodiacSculptFn = ({
  bodyGroup,
  head,
  plasticMat,
  mats,
  geos,
  castShadows,
  trackGeo,
  trackMat,
  earGroups,
  setEyeLayout,
}) => {
  const creamMat = mats.goatBeardCream;
  const inkMat = mats.eyePupil;
  const coralMat = mats.seatMatte[2];

  head.scale.set(1.12, 0.96, 1.04);
  const muzzle = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.13, 18, 14)),
    creamMat
  );
  muzzle.position.set(0, 0.81, 0.24);
  muzzle.scale.set(1.16, 0.78, 0.75);
  bodyGroup.add(muzzle);

  const nose = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.036, 12, 10)),
    coralMat
  );
  nose.position.set(0, 0.84, 0.34);
  bodyGroup.add(nose);

  const stripeGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.02, 0.025));
  [0, 1, 2].forEach((idx) => {
    const bar = new THREE.Mesh(stripeGeo, inkMat);
    bar.position.set(0, 1.01 + idx * 0.035, 0.22 - idx * 0.025);
    bar.scale.x = idx === 1 ? 1.15 : 0.85;
    bodyGroup.add(bar);
  });
  const vBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.022, 0.1, 0.025)),
    inkMat
  );
  vBar.position.set(0, 1.045, 0.2);
  bodyGroup.add(vBar);

  [-1, 1].forEach((side) => {
    const ear = new THREE.Mesh(geos.earGeo, plasticMat);
    ear.position.set(side * 0.18, 1.1, 0.02);
    ear.scale.set(0.95, 0.95, 0.55);
    ear.rotation.z = side * 0.28;
    ear.castShadow = castShadows;
    bodyGroup.add(ear);
    earGroups.push({ mesh: ear, baseRotZ: side * 0.28, side });
  });

  // Curled C-shaped tiger tail with a gradual taper and integrated dark bands.
  const { curve: tailCurve, geometry: tailGeometry } = createDanTailGeometry();

  // Clone the body finish so the dark bands and cream tip keep the same
  // clearcoat / environment response as the collectible's glossy plastic.
  const tailStripeMat = trackMat(
    plasticMat.clone() as THREE.MeshStandardMaterial
  );
  tailStripeMat.name = 'dan-tail-stripe-plastic';
  tailStripeMat.color.set('#4A241C');
  tailStripeMat.roughness = 0.22;
  tailStripeMat.metalness = 0.02;

  const tailCreamMat = trackMat(
    plasticMat.clone() as THREE.MeshStandardMaterial
  );
  tailCreamMat.name = 'dan-tail-cream-plastic';
  tailCreamMat.color.set('#FFF5E4');

  const tailTubeGeo = trackGeo(tailGeometry);
  const tail = new THREE.Mesh(tailTubeGeo, [
    plasticMat,
    tailStripeMat,
    tailCreamMat,
  ]);
  tail.name = 'dan-striped-tapered-tail';
  tail.castShadow = castShadows;
  tail.receiveShadow = true;
  bodyGroup.add(tail);

  const tailTip = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(DAN_TAIL_TIP_RADIUS, 16, 12)),
    tailCreamMat
  );
  tailTip.name = 'dan-cream-tail-tip';
  tailTip.position.copy(tailCurve.getPointAt(1));
  tailTip.castShadow = castShadows;
  bodyGroup.add(tailTip);
  setEyeLayout({ distX: 0.135, posZ: 0.235 });
};


interface TailStripeRange {
  start: number;
  end: number;
}

export const DAN_TAIL_END_RADIUS = 0.014;
export const DAN_TAIL_TIP_RADIUS = 0.016;

/** Return the actual Dần tail curve and its grouped tapered tube geometry. */
export function createDanTailGeometry(): {
  curve: THREE.CatmullRomCurve3;
  geometry: THREE.BufferGeometry;
} {
  const curve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0.00, 0.22, -0.25),
      new THREE.Vector3(0.18, 0.18, -0.32),
      new THREE.Vector3(0.35, 0.27, -0.34),
      new THREE.Vector3(0.42, 0.43, -0.30),
      new THREE.Vector3(0.36, 0.58, -0.24),
      new THREE.Vector3(0.23, 0.62, -0.18),
    ],
    false,
    'catmullrom',
    0.55
  );
  const geometry = createStripedTaperedTailGeometry(
    curve,
    36,
    12,
    0.039,
    DAN_TAIL_END_RADIUS,
    [
      { start: 0.24, end: 0.33 },
      { start: 0.46, end: 0.55 },
      { start: 0.68, end: 0.77 },
    ],
    0.9
  );
  return { curve, geometry };
}

/**
 * Build one tapered tube with material groups so the tiger's dark stripes follow
 * the curve exactly instead of floating as separate ring meshes.
 */
function createStripedTaperedTailGeometry(
  curve: THREE.CatmullRomCurve3,
  tubularSegments: number,
  radialSegments: number,
  radiusStart: number,
  radiusEnd: number,
  stripeRanges: TailStripeRange[],
  creamTipStart: number
): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const ringSize = radialSegments + 1;

  for (let i = 0; i <= tubularSegments; i += 1) {
    const t = i / tubularSegments;
    const point = curve.getPointAt(t);
    const radius = THREE.MathUtils.lerp(radiusStart, radiusEnd, t);

    for (let j = 0; j <= radialSegments; j += 1) {
      const angle = (j / radialSegments) * Math.PI * 2;
      const vertex = point.clone()
        .addScaledVector(frames.normals[i], Math.cos(angle) * radius)
        .addScaledVector(frames.binormals[i], Math.sin(angle) * radius);

      positions.push(vertex.x, vertex.y, vertex.z);
      uvs.push(t, j / radialSegments);
    }
  }

  for (let i = 0; i < tubularSegments; i += 1) {
    for (let j = 0; j < radialSegments; j += 1) {
      const a = i * ringSize + j;
      const b = (i + 1) * ringSize + j;
      const c = (i + 1) * ringSize + j + 1;
      const d = i * ringSize + j + 1;
      // Reverse the old winding: with (tangent, normal, binormal) Frenet
      // frames, a -> d -> b points away from the tube centreline.
      indices.push(a, d, b, b, d, c);
    }
  }

  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);

  const segmentIndexCount = radialSegments * 6;
  let groupStart = 0;
  let groupCount = 0;
  let activeMaterial = getTailMaterialIndex(0.5 / tubularSegments, stripeRanges, creamTipStart);

  for (let i = 0; i < tubularSegments; i += 1) {
    const t = (i + 0.5) / tubularSegments;
    const materialIndex = getTailMaterialIndex(t, stripeRanges, creamTipStart);

    if (materialIndex !== activeMaterial) {
      geometry.addGroup(groupStart, groupCount, activeMaterial);
      groupStart = i * segmentIndexCount;
      groupCount = 0;
      activeMaterial = materialIndex;
    }
    groupCount += segmentIndexCount;
  }
  geometry.addGroup(groupStart, groupCount, activeMaterial);

  geometry.computeVertexNormals();

  // The UV seam duplicates the first and last vertex of each ring. Average
  // those normals so both copies produce the same highlight instead of a
  // visible longitudinal shading seam.
  const normals = geometry.getAttribute('normal');
  for (let i = 0; i <= tubularSegments; i += 1) {
    const first = i * ringSize;
    const last = first + radialSegments;
    const seamNormal = new THREE.Vector3()
      .fromBufferAttribute(normals, first)
      .add(new THREE.Vector3().fromBufferAttribute(normals, last))
      .normalize();
    normals.setXYZ(first, seamNormal.x, seamNormal.y, seamNormal.z);
    normals.setXYZ(last, seamNormal.x, seamNormal.y, seamNormal.z);
  }
  normals.needsUpdate = true;

  geometry.computeBoundingSphere();
  return geometry;
}

function getTailMaterialIndex(
  t: number,
  stripeRanges: TailStripeRange[],
  creamTipStart: number
): number {
  if (t >= creamTipStart) return 2;
  return stripeRanges.some(({ start, end }) => t >= start && t <= end) ? 1 : 0;
}

