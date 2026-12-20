import * as THREE from 'three';
import type { ZodiacSculptFn } from '../shared.ts';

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
  const creamMat = mats.goatBeardCream;
  const hornMat = mats.goatHornBrown;
  const goldMat = mats.bridleGold;
  const inkMat = mats.eyePupil;

  head.scale.set(1.06, 0.96, 1.05);
  const snout = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.135, 18, 14)),
    creamMat
  );
  snout.position.set(0, 0.81, 0.25);
  snout.scale.set(1.08, 0.85, 0.86);
  bodyGroup.add(snout);

  const nose = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.044, 12, 10)),
    inkMat
  );
  nose.position.set(0, 0.855, 0.365);
  nose.scale.set(1.15, 0.85, 0.8);
  bodyGroup.add(nose);

  const bell = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.055, 12, 10)),
    goldMat
  );
  bell.position.set(0, 0.42, 0.24);
  bodyGroup.add(bell);

  const earGeo = trackGeo(new THREE.SphereGeometry(0.115, 14, 12));
  [-1, 1].forEach((side) => {
    const ear = new THREE.Mesh(earGeo, hornMat);
    ear.position.set(side * 0.245, 0.88, 0.02);
    ear.scale.set(0.55, 1.48, 0.72);
    ear.rotation.z = side * 0.24;
    ear.castShadow = castShadows;
    bodyGroup.add(ear);
    earGroups.push({ mesh: ear, baseRotZ: side * 0.24, side });
  });

  const tail = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.09, 12, 10)),
    plasticMat
  );
  tail.position.set(0, 0.28, -0.3);
  tail.scale.set(0.65, 1.35, 0.7);
  tail.rotation.x = -0.55;
  bodyGroup.add(tail);

  setEyeLayout({ distX: 0.135, posZ: 0.23 });
};

