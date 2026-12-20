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
  const coralMat = mats.seatMatte[2];

  head.scale.set(1.08, 0.86, 1.18);
  const hoodGeo = trackGeo(new THREE.SphereGeometry(0.24, 18, 14));
  const hood = new THREE.Mesh(hoodGeo, plasticMat);
  hood.position.set(0, 0.72, -0.02);
  hood.scale.set(1.38, 1.25, 0.42);
  hood.castShadow = castShadows;
  bodyGroup.add(hood);

  const hoodCream = new THREE.Mesh(hoodGeo, creamMat);
  hoodCream.position.set(0, 0.7, 0.05);
  hoodCream.scale.set(1.08, 1.12, 0.35);
  bodyGroup.add(hoodCream);

  const tongue = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.026, 0.015, 0.13)),
    coralMat
  );
  tongue.position.set(0, 0.77, 0.31);
  tongue.rotation.x = 0.25;
  bodyGroup.add(tongue);

  [-1, 1].forEach((side) => {
    const crest = new THREE.Mesh(geos.earGeo, goldMat);
    crest.position.set(side * 0.12, 1.04, 0.05);
    crest.scale.set(0.6, 0.5, 0.6);
    bodyGroup.add(crest);
    earGroups.push({ mesh: crest, baseRotZ: side * 0.1, side });
  });

  setEyeLayout({ centerY: 0.91, distX: 0.13, posZ: 0.25 });
};

