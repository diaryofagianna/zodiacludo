import * as THREE from 'three';
import type { ZodiacSculptFn } from '../shared.ts';

export const sculptZodiac: ZodiacSculptFn = ({
  bodyGroup,
  head,
  plasticMat,
  mats,
  castShadows,
  geos,
  trackGeo,
  earGroups,
  setEyeLayout,
}) => {
  const goldMat = mats.bridleGold;
  const coralMat = mats.seatMatte[2];

  head.scale.set(0.98, 1.0, 1.0);
  const beak = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.082, 0.25, 16)),
    goldMat
  );
  // Seat the broad base just into the face and extend the point forward.
  beak.position.set(0, 0.82, 0.405);
  beak.rotation.x = Math.PI / 2 + 0.16;
  beak.castShadow = castShadows;
  bodyGroup.add(beak);

  const wattle = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.052, 12, 10)),
    coralMat
  );
  wattle.position.set(0, 0.73, 0.27);
  wattle.scale.set(0.95, 1.3, 0.75);
  bodyGroup.add(wattle);

  const lobeGeo = trackGeo(new THREE.SphereGeometry(0.062, 16, 12));
  const combLobes: ReadonlyArray<
    readonly [number, number, number, number, number]
  > = [
    [-0.078, 1.145, 0.085, 0.9, 1.12],
    [0, 1.18, 0.095, 0.98, 1.52],
    [0.078, 1.145, 0.085, 0.9, 1.12],
  ];
  combLobes.forEach(([cx, cy, cz, sx, sy]) => {
    const lobe = new THREE.Mesh(lobeGeo, coralMat);
    lobe.position.set(cx, cy, cz);
    lobe.scale.set(sx, sy, 0.78);
    lobe.castShadow = castShadows;
    bodyGroup.add(lobe);
  });

  const plumeGeo = trackGeo(new THREE.SphereGeometry(0.11, 12, 10));
  [-0.35, 0, 0.35].forEach((ang, idx) => {
    const plume = new THREE.Mesh(plumeGeo, idx === 1 ? goldMat : plasticMat);
    plume.position.set(Math.sin(ang) * 0.14, 0.56, -0.26);
    plume.scale.set(0.45, 1.65, 0.75);
    plume.rotation.x = -0.52;
    plume.rotation.z = -ang;
    bodyGroup.add(plume);
  });

  const wingFeatherGeo = trackGeo(new THREE.SphereGeometry(0.055, 12, 10));
  [-1, 1].forEach((side) => {
    // A separate group lets the existing ear animation gently flap the whole wing.
    const wing = new THREE.Group();
    wing.position.set(side * 0.245, 0.56, -0.015);
    wing.rotation.z = -side * 0.28;

    const cover = new THREE.Mesh(geos.earGeo, plasticMat);
    cover.scale.set(0.82, 0.92, 0.62);
    cover.position.set(side * 0.008, 0.012, 0.018);
    cover.castShadow = castShadows;
    wing.add(cover);

    // Three rounded feather tips fan out and down from the wing cover.
    const featherLayout: ReadonlyArray<
      readonly [number, number, number, number, number, number]
    > = [
      [side * 0.045, -0.045, 0.025, 0.62, 1.15, -side * 0.28],
      [side * 0.018, -0.085, 0.032, 0.58, 1.22, -side * 0.04],
      [-side * 0.018, -0.062, 0.028, 0.55, 1.08, side * 0.22],
    ];
    featherLayout.forEach(([x, y, z, sx, sy, rz]) => {
      const feather = new THREE.Mesh(wingFeatherGeo, plasticMat);
      feather.position.set(x, y, z);
      feather.scale.set(sx, sy, 0.72);
      feather.rotation.z = rz;
      feather.castShadow = castShadows;
      wing.add(feather);
    });

    bodyGroup.add(wing);
    earGroups.push({ mesh: wing, baseRotZ: -side * 0.28, side });
  });

  setEyeLayout({ distX: 0.145, posZ: 0.22 });
};
