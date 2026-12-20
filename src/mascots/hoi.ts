import * as THREE from 'three';
import type { ZodiacSculptFn } from '../shared.ts';

export const HOI_CURLY_TAIL_TUBULAR_SEGMENTS = 32;
export const HOI_CURLY_TAIL_RADIAL_SEGMENTS = 10;
export const HOI_CURLY_TAIL_RADIUS = 0.022;
export const HOI_CURLY_TAIL_TIP_RADIUS = 0.022;

/**
 * A compact rear-facing spiral that reads as a curled pig tail from the back.
 * The endpoint turns back toward the coil so the rounded cap sits inside its silhouette.
 */
export function createHoiCurlyTailCurve(): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.22, -0.25),
    new THREE.Vector3(-0.015, 0.25, -0.32),
    new THREE.Vector3(0.035, 0.28, -0.38),
    new THREE.Vector3(0.11, 0.34, -0.39),
    new THREE.Vector3(0.13, 0.42, -0.39),
    new THREE.Vector3(0.08, 0.48, -0.39),
    new THREE.Vector3(0.015, 0.46, -0.39),
    new THREE.Vector3(-0.018, 0.4, -0.39),
    new THREE.Vector3(0.005, 0.35, -0.39),
    new THREE.Vector3(0.06, 0.36, -0.39),
    new THREE.Vector3(0.085, 0.41, -0.39),
  ]);
}

export function createHoiCurlyTailGeometry(
  curve: THREE.CatmullRomCurve3 = createHoiCurlyTailCurve()
): THREE.TubeGeometry {
  return new THREE.TubeGeometry(
    curve,
    HOI_CURLY_TAIL_TUBULAR_SEGMENTS,
    HOI_CURLY_TAIL_RADIUS,
    HOI_CURLY_TAIL_RADIAL_SEGMENTS,
    false
  );
}

export function createHoiCurlyTailTipGeometry(): THREE.SphereGeometry {
  return new THREE.SphereGeometry(HOI_CURLY_TAIL_TIP_RADIUS, 12, 10);
}

export const sculptZodiac: ZodiacSculptFn = ({
  bodyGroup,
  head,
  plasticMat,
  mats,
  geos,
  castShadows,
  trackGeo,
  earGroups,
  setEyeLayout,
}) => {
  const blushMat = mats.goatMuzzlePeach;
  const inkMat = mats.eyePupil;

  head.scale.set(1.15, 1.0, 1.06);

  const snoutDisc = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.115, 0.12, 0.08, 22)),
    blushMat
  );
  snoutDisc.name = 'hoi-snout-disc';
  snoutDisc.position.set(0, 0.82, 0.265);
  snoutDisc.rotation.x = Math.PI / 2;
  snoutDisc.scale.set(1.22, 1.0, 0.88);
  snoutDisc.castShadow = castShadows;
  bodyGroup.add(snoutDisc);

  ([-1, 1] as const).forEach((side) => {
    const nostril = new THREE.Mesh(geos.nostrilGeo, inkMat);
    nostril.name = side < 0 ? 'hoi-nostril-left' : 'hoi-nostril-right';
    nostril.position.set(side * 0.044, 0.825, 0.308);
    nostril.scale.set(0.95, 1.35, 0.55);
    nostril.castShadow = castShadows;
    bodyGroup.add(nostril);

    // Keep the pivot at the ear root; the ear mesh stays offset in local space.
    const earPivot = new THREE.Group();
    earPivot.name = side < 0 ? 'hoi-ear-pivot-left' : 'hoi-ear-pivot-right';
    earPivot.position.set(side * 0.21, 1.0, 0.08);
    earPivot.rotation.z = side * 0.48;

    const ear = new THREE.Mesh(geos.earGeo, plasticMat);
    ear.name = side < 0 ? 'hoi-ear-left' : 'hoi-ear-right';
    ear.position.set(0, 0.06, 0).applyAxisAngle(
      new THREE.Vector3(0, 0, 1),
      -earPivot.rotation.z
    );
    ear.scale.set(0.85, 1.05, 0.45);
    ear.rotation.x = 0.52;
    ear.castShadow = castShadows;

    earPivot.add(ear);
    bodyGroup.add(earPivot);
    earGroups.push({ mesh: earPivot, baseRotZ: side * 0.48, side });
  });

  const curlyCurve = createHoiCurlyTailCurve();
  const curlyTail = new THREE.Mesh(
    trackGeo(createHoiCurlyTailGeometry(curlyCurve)),
    blushMat
  );
  curlyTail.name = 'hoi-curly-tail';
  curlyTail.castShadow = castShadows;
  bodyGroup.add(curlyTail);

  // A sphere centred on the open tube endpoint seals it visually with a soft rounded tip.
  const curlyTailTip = new THREE.Mesh(
    trackGeo(createHoiCurlyTailTipGeometry()),
    blushMat
  );
  curlyTailTip.name = 'hoi-curly-tail-tip';
  curlyTailTip.position.copy(curlyCurve.getPointAt(1));
  curlyTailTip.castShadow = castShadows;
  bodyGroup.add(curlyTailTip);

  setEyeLayout({ centerY: 0.94, distX: 0.145, posZ: 0.235, scale: 0.92 });
};

