import * as THREE from 'three';
import type { ZodiacSculptFn } from '../shared.ts';

export const MAO_TAIL_RADIUS = 0.028;
export const MAO_TAIL_TUBULAR_SEGMENTS = 32;
export const MAO_TAIL_RADIAL_SEGMENTS = 10;

export function createMaoTailCurve(): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.23, -0.25),
    new THREE.Vector3(-0.12, 0.28, -0.34),
    new THREE.Vector3(-0.22, 0.4, -0.39),
    new THREE.Vector3(-0.22, 0.54, -0.41),
    new THREE.Vector3(-0.14, 0.66, -0.41),
    new THREE.Vector3(-0.02, 0.69, -0.4),
    new THREE.Vector3(0.08, 0.64, -0.39),
    new THREE.Vector3(0.12, 0.54, -0.38),
    new THREE.Vector3(0.08, 0.47, -0.38),
    new THREE.Vector3(0.015, 0.48, -0.38),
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
  const pinkMat = mats.goatMuzzlePeach;
  const creamMat = mats.goatBeardCream;
  const mouthMat = mats.goatNoseDark;

  head.scale.set(1.05, 0.94, 1.0);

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

  // --------------------------------------------------
  // 1. EARS — pivot groups are anchored at the ear roots
  // --------------------------------------------------

  const earGeo = trackGeo(new THREE.ConeGeometry(0.095, 0.2, 16));
  const innerEarGeo = trackGeo(new THREE.ConeGeometry(0.056, 0.13, 14));

  ([-1, 1] as const).forEach((side) => {
    const baseRotZ = -side * 0.24;
    const earPivot = new THREE.Group();
    earPivot.name = side < 0 ? 'mao-ear-pivot-left' : 'mao-ear-pivot-right';

    // The cone is centred on its own origin; offset it so the group origin
    // remains at the bottom edge and becomes the natural animation pivot.
    earPivot.position.set(side * 0.165, 1.02, 0.03);
    earPivot.rotation.z = baseRotZ;

    const outer = addMesh(
      earGeo,
      plasticMat,
      side < 0 ? 'mao-ear-left' : 'mao-ear-right',
      earPivot
    );
    outer.position.y = 0.1;

    const inner = addMesh(
      innerEarGeo,
      pinkMat,
      side < 0 ? 'mao-inner-ear-left' : 'mao-inner-ear-right',
      earPivot
    );
    inner.position.set(0, 0.105, 0.035);

    bodyGroup.add(earPivot);
    earGroups.push({ mesh: earPivot, baseRotZ, side });
  });

  // --------------------------------------------------
  // 2. FACE — cream muzzle pads, pink nose, smile, whiskers
  // --------------------------------------------------

  const muzzleGeo = trackGeo(new THREE.SphereGeometry(0.043, 16, 12));
  ([-1, 1] as const).forEach((side) => {
    const muzzle = addMesh(
      muzzleGeo,
      creamMat,
      side < 0 ? 'mao-muzzle-left' : 'mao-muzzle-right'
    );
    muzzle.position.set(side * 0.034, 0.795, 0.278);
    muzzle.scale.set(1.08, 0.82, 0.72);
  });

  const blushGeo = trackGeo(new THREE.SphereGeometry(0.016, 12, 10));
  ([-1, 1] as const).forEach((side) => {
    const blush = addMesh(
      blushGeo,
      pinkMat,
      side < 0 ? 'mao-blush-left' : 'mao-blush-right'
    );
    blush.position.set(side * 0.105, 0.808, 0.294);
    blush.scale.set(1.25, 0.78, 0.42);
  });

  const noseShape = new THREE.Shape();
  noseShape.moveTo(-0.027, 0.012);
  noseShape.quadraticCurveTo(-0.014, 0.025, 0, 0.014);
  noseShape.quadraticCurveTo(0.014, 0.025, 0.027, 0.012);
  noseShape.lineTo(0, -0.019);
  noseShape.closePath();

  const nose = addMesh(
    trackGeo(
      new THREE.ExtrudeGeometry(noseShape, {
        depth: 0.006,
        bevelEnabled: true,
        bevelSegments: 2,
        steps: 1,
        bevelSize: 0.002,
        bevelThickness: 0.002,
      })
    ),
    pinkMat,
    'mao-nose'
  );
  nose.position.set(0, 0.833, 0.305);

  const addFaceCurve = (
    points: THREE.Vector3[],
    radius: number,
    name: string
  ): THREE.Mesh => {
    const curve = new THREE.CatmullRomCurve3(points);
    return addMesh(
      trackGeo(new THREE.TubeGeometry(curve, 12, radius, 6, false)),
      mouthMat,
      name
    );
  };

  // Short philtrum and a soft two-part smile.
  addFaceCurve(
    [
      new THREE.Vector3(0, 0.816, 0.317),
      new THREE.Vector3(0, 0.805, 0.319),
    ],
    0.0026,
    'mao-mouth-philtrum'
  );

  ([-1, 1] as const).forEach((side) => {
    addFaceCurve(
      [
        new THREE.Vector3(0, 0.805, 0.319),
        new THREE.Vector3(side * 0.014, 0.796, 0.319),
        new THREE.Vector3(side * 0.03, 0.797, 0.316),
        new THREE.Vector3(side * 0.044, 0.806, 0.311),
      ],
      0.0026,
      side < 0 ? 'mao-mouth-left' : 'mao-mouth-right'
    );
  });

  // Fine whiskers fan out from the muzzle on both sides.
  const whiskers = [
    { y: 0.81, endY: 0.831, endZ: 0.289 },
    { y: 0.798, endY: 0.798, endZ: 0.286 },
    { y: 0.787, endY: 0.77, endZ: 0.283 },
  ];

  ([-1, 1] as const).forEach((side) => {
    whiskers.forEach(({ y, endY, endZ }, index) => {
      addFaceCurve(
        [
          new THREE.Vector3(side * 0.072, y, 0.302),
          new THREE.Vector3(side * 0.12, (y + endY) / 2, 0.296),
          new THREE.Vector3(side * 0.17, endY, endZ),
        ],
        0.0019,
        'mao-whisker-' + (side < 0 ? 'left-' : 'right-') + (index + 1)
      );
    });
  });

  // --------------------------------------------------
  // 3. TAIL — rear-facing, soft C-shaped curl with a round tip
  // --------------------------------------------------

  const tailCurve = createMaoTailCurve();
  addMesh(
    trackGeo(
      new THREE.TubeGeometry(
        tailCurve,
        MAO_TAIL_TUBULAR_SEGMENTS,
        MAO_TAIL_RADIUS,
        MAO_TAIL_RADIAL_SEGMENTS,
        false
      )
    ),
    plasticMat,
    'mao-curled-tail'
  );

  const tailTip = addMesh(
    trackGeo(new THREE.SphereGeometry(MAO_TAIL_RADIUS, 14, 12)),
    plasticMat,
    'mao-curled-tail-tip'
  );
  tailTip.position.copy(tailCurve.getPoint(1));

  // Keep the existing expression/animation API and eye proportions.
  setEyeLayout({ distX: 0.125, posZ: 0.23 });
};

