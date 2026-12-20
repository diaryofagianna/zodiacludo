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
  earGroups,
  setEyeLayout,
}) => {
  const blushMat = mats.goatMuzzlePeach;

  head.scale.set(0.98, 0.94, 1.08);
  const snout = new THREE.Mesh(geos.snoutGeo, plasticMat);
  snout.position.set(0, 0.82, 0.25);
  snout.scale.set(0.75, 0.68, 1.18);
  bodyGroup.add(snout);

  const noseTip = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.042, 12, 10)),
    blushMat
  );
  noseTip.position.set(0, 0.835, 0.42);
  bodyGroup.add(noseTip);

  const discGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.045, 20));
  const innerDiscGeo = trackGeo(new THREE.CylinderGeometry(0.092, 0.092, 0.048, 18));
  [-1, 1].forEach((side) => {
    const earWrap = new THREE.Group();
    earWrap.position.set(side * 0.21, 1.11, -0.02);
    earWrap.rotation.z = side * 0.22;
    const outer = new THREE.Mesh(discGeo, plasticMat);
    outer.rotation.x = Math.PI / 2;
    outer.castShadow = castShadows;
    const inner = new THREE.Mesh(innerDiscGeo, blushMat);
    inner.rotation.x = Math.PI / 2;
    inner.position.z = 0.008;
    earWrap.add(outer, inner);
    bodyGroup.add(earWrap);
    earGroups.push({ mesh: earWrap, baseRotZ: side * 0.22, side });
  });

  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.18, -0.27),
    new THREE.Vector3(0.2, 0.14, -0.36),
    new THREE.Vector3(0.35, 0.19, -0.18),
  ]);
  const tail = new THREE.Mesh(
    trackGeo(new THREE.TubeGeometry(tailCurve, 14, 0.025, 8, false)),
    blushMat
  );
  bodyGroup.add(tail);
  setEyeLayout({ distX: 0.12, posZ: 0.24 });
};

