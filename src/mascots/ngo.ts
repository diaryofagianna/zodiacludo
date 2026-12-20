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
  const creamMat = mats.goatBeardCream;
  const goldMat = mats.bridleGold;

  head.position.set(0, 0.87, 0.09);
  head.scale.set(0.95, 1.02, 1.08);
  const snout = new THREE.Mesh(geos.snoutGeo, plasticMat);
  snout.position.set(0, 0.81, 0.28);
  snout.scale.set(1.0, 0.88, 1.18);
  bodyGroup.add(snout);

  const bridle = new THREE.Mesh(geos.muzzleBridleGeo, goldMat);
  bridle.position.set(0, 0.815, 0.295);
  bridle.rotation.x = 0.22;
  bodyGroup.add(bridle);

  const crest = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.065, 0.18, 12)),
    goldMat
  );
  crest.position.set(0, 1.16, 0.11);
  crest.rotation.x = 0.22;
  bodyGroup.add(crest);

  [0, 1, 2, 3].forEach((idx) => {
    const tuft = new THREE.Mesh(geos.maneTuftGeo, creamMat);
    tuft.position.set(0, 1.02 - idx * 0.13, -0.09 - idx * 0.03);
    tuft.scale.setScalar(0.95 - idx * 0.08);
    bodyGroup.add(tuft);
  });

  [-1, 1].forEach((side) => {
    const ear = new THREE.Mesh(geos.earGeo, plasticMat);
    ear.position.set(side * 0.13, 1.11, 0.02);
    ear.scale.set(0.62, 1.28, 0.48);
    ear.rotation.z = -side * 0.34;
    ear.castShadow = castShadows;
    bodyGroup.add(ear);
    earGroups.push({ mesh: ear, baseRotZ: -side * 0.34, side });
  });

  setEyeLayout({ centerY: 0.925, distX: 0.165, posZ: 0.19 });
};

