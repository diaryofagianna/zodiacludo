import * as THREE from 'three';
import type { ZodiacSculptFn } from '../shared.ts';

export const THAN_TAIL_RADIUS = 0.026;
export const THAN_TAIL_TIP_RADIUS = 0.026;
export const THAN_TAIL_TUBULAR_SEGMENTS = 36;
export const THAN_TAIL_RADIAL_SEGMENTS = 10;

/**
 * Rear-facing C curl. The first point anchors the tail behind the rump;
 * subsequent points form a broad loop with an open lower-right end.
 */
export function createThanTailCurve(): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.23, -0.25),
    new THREE.Vector3(-0.1, 0.26, -0.36),
    new THREE.Vector3(-0.2, 0.35, -0.42),
    new THREE.Vector3(-0.22, 0.48, -0.43),
    new THREE.Vector3(-0.16, 0.59, -0.43),
    new THREE.Vector3(-0.04, 0.63, -0.43),
    new THREE.Vector3(0.08, 0.58, -0.43),
    new THREE.Vector3(0.13, 0.48, -0.43),
    new THREE.Vector3(0.09, 0.4, -0.43),
    new THREE.Vector3(0.025, 0.39, -0.43),
  ]);
}

export const sculptZodiac: ZodiacSculptFn = ({
  bodyGroup,
  head,
  plasticMat,
  mats,
  castShadows,
  trackGeo,
  earGroups,
  setEyeLayout,
}) => {
  const faceMat = mats.goatBeardCream;
  const blushMat = mats.goatMuzzlePeach;
  const noseMat = mats.goatNoseDark;
  const mouthMat = mats.eyePupil;

  head.scale.set(1.08, 0.98, 1.05);

  const addMesh = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    name: string,
    parent: THREE.Object3D = bodyGroup
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = castShadows;
    parent.add(mesh);
    return mesh;
  };

  // Soft crown tufts give the monkey a distinct head silhouette without horns.
  const tuftGeo = trackGeo(new THREE.SphereGeometry(0.064, 14, 12));
  const tufts = [
    { x: -0.045, y: 1.075, z: 0.12, scale: 0.9 },
    { x: 0, y: 1.105, z: 0.135, scale: 1.0 },
    { x: 0.045, y: 1.075, z: 0.12, scale: 0.9 },
  ];
  tufts.forEach(({ x, y, z, scale }, index) => {
    const tuft = addMesh(tuftGeo, plasticMat, 'than-crown-tuft-' + (index + 1));
    tuft.position.set(x, y, z);
    tuft.scale.set(scale, 0.88 * scale, 0.82 * scale);
  });

  // EARS — oval outer cups with a raised inset, both animated from the root.
  const outerEarGeo = trackGeo(new THREE.SphereGeometry(0.092, 18, 14));
  const innerEarGeo = trackGeo(new THREE.SphereGeometry(0.061, 16, 12));
  ([-1, 1] as const).forEach((side) => {
    const baseRotZ = -side * 0.18;
    const earPivot = new THREE.Group();
    earPivot.name = side < 0 ? 'than-ear-pivot-left' : 'than-ear-pivot-right';
    earPivot.position.set(side * 0.225, 1.005, 0.025);
    earPivot.rotation.z = baseRotZ;

    const outer = addMesh(
      outerEarGeo,
      plasticMat,
      side < 0 ? 'than-ear-left' : 'than-ear-right',
      earPivot
    );
    outer.scale.set(1.0, 0.94, 0.52);

    const inner = addMesh(
      innerEarGeo,
      blushMat,
      side < 0 ? 'than-inner-ear-left' : 'than-inner-ear-right',
      earPivot
    );
    inner.position.set(0, 0.002, 0.044);
    inner.scale.set(0.72, 0.78, 0.38);

    bodyGroup.add(earPivot);
    earGroups.push({ mesh: earPivot, baseRotZ, side });
  });

  // FACE — light eye mask, rounded muzzle pads, cheeks, nose and smile.
  const mask = addMesh(
    trackGeo(new THREE.SphereGeometry(0.145, 22, 18)),
    faceMat,
    'than-face-mask'
  );
  mask.position.set(0, 0.825, 0.245);
  mask.scale.set(0.98, 0.94, 0.58);

  const muzzleGeo = trackGeo(new THREE.SphereGeometry(0.056, 18, 14));
  ([-1, 1] as const).forEach((side) => {
    const muzzle = addMesh(
      muzzleGeo,
      faceMat,
      side < 0 ? 'than-muzzle-left' : 'than-muzzle-right'
    );
    muzzle.position.set(side * 0.035, 0.785, 0.316);
    muzzle.scale.set(1.1, 0.88, 0.78);
  });

  const cheekGeo = trackGeo(new THREE.SphereGeometry(0.022, 14, 12));
  ([-1, 1] as const).forEach((side) => {
    const cheek = addMesh(
      cheekGeo,
      blushMat,
      side < 0 ? 'than-cheek-left' : 'than-cheek-right'
    );
    cheek.position.set(side * 0.128, 0.8, 0.302);
    cheek.scale.set(1.0, 0.82, 0.48);
  });

  const noseShape = new THREE.Shape();
  noseShape.moveTo(-0.022, 0.008);
  noseShape.quadraticCurveTo(-0.012, 0.019, 0, 0.012);
  noseShape.quadraticCurveTo(0.012, 0.019, 0.022, 0.008);
  noseShape.lineTo(0, -0.016);
  noseShape.closePath();
  const nose = addMesh(
    trackGeo(
      new THREE.ExtrudeGeometry(noseShape, {
        depth: 0.006,
        bevelEnabled: true,
        bevelSegments: 2,
        steps: 1,
        bevelSize: 0.0015,
        bevelThickness: 0.0015,
      })
    ),
    noseMat,
    'than-nose'
  );
  nose.position.set(0, 0.833, 0.365);

  const addFaceCurve = (
    points: THREE.Vector3[],
    radius: number,
    name: string
  ): THREE.Mesh => {
    const curve = new THREE.CatmullRomCurve3(points);
    return addMesh(
      trackGeo(new THREE.TubeGeometry(curve, 10, radius, 6, false)),
      mouthMat,
      name
    );
  };

  addFaceCurve(
    [
      new THREE.Vector3(0, 0.811, 0.367),
      new THREE.Vector3(0, 0.795, 0.369),
    ],
    0.0025,
    'than-mouth-philtrum'
  );

  ([-1, 1] as const).forEach((side) => {
    addFaceCurve(
      [
        new THREE.Vector3(0, 0.795, 0.369),
        new THREE.Vector3(side * 0.018, 0.783, 0.369),
        new THREE.Vector3(side * 0.034, 0.785, 0.365),
      ],
      0.0027,
      side < 0 ? 'than-mouth-left' : 'than-mouth-right'
    );
  });

  // TAIL — a smooth rear-facing C loop with a separately rounded endpoint.
  const tailCurve = createThanTailCurve();
  addMesh(
    trackGeo(
      new THREE.TubeGeometry(
        tailCurve,
        THAN_TAIL_TUBULAR_SEGMENTS,
        THAN_TAIL_RADIUS,
        THAN_TAIL_RADIAL_SEGMENTS,
        false
      )
    ),
    plasticMat,
    'than-curled-tail'
  );

  const tailTip = addMesh(
    trackGeo(new THREE.SphereGeometry(THAN_TAIL_TIP_RADIUS, 14, 12)),
    plasticMat,
    'than-curled-tail-tip'
  );
  tailTip.position.copy(tailCurve.getPointAt(1));

  setEyeLayout({ centerY: 0.925, distX: 0.13, posZ: 0.245, scale: 0.96 });
};

