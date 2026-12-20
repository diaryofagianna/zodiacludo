import * as THREE from 'three';
import type { ZodiacSculptFn } from '../shared.ts';

/**
 * Mùi · Dê playable board piece sculpted to match the upgraded goat character:
 * puffed cheeks, fluffy hair tuft, tapered wood-grain striped horns,
 * two-tone floppy ears, split coral muzzle + dark nose, twin chin beard lobes,
 * and back red ribbon knot.
 */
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
  head.scale.set(1.06, 0.95, 0.95);

  // Twin rounded cheeks
  const cheekGeo = trackGeo(new THREE.SphereGeometry(0.145, 16, 14));
  [-1, 1].forEach((side) => {
    const cheek = new THREE.Mesh(cheekGeo, plasticMat);
    cheek.position.set(side * 0.14, 0.82, 0.12);
    cheek.scale.set(1.05, 0.9, 0.95);
    bodyGroup.add(cheek);
  });

  // Fluffy 3-lobe hair tuft on crown
  const tuft1 = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.06, 12, 10)), plasticMat);
  tuft1.position.set(-0.04, 1.09, 0.11);
  const tuft2 = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.072, 12, 10)), plasticMat);
  tuft2.position.set(0.04, 1.11, 0.09);
  const tuft3 = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.05, 10, 10)), plasticMat);
  tuft3.position.set(0.005, 1.07, 0.16);
  bodyGroup.add(tuft1, tuft2, tuft3);

  // Split coral-pink muzzle + dark nose tip
  const muzzleGeo = trackGeo(new THREE.SphereGeometry(0.068, 16, 12));
  [-1, 1].forEach((side) => {
    const lobe = new THREE.Mesh(muzzleGeo, mats.goatMuzzlePeach);
    lobe.scale.set(1.18, 0.88, 0.85);
    lobe.position.set(side * 0.048, 0.82, 0.27);
    lobe.rotation.z = -side * 0.24;
    bodyGroup.add(lobe);
  });

  const nose = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.03, 12, 10)),
    mats.goatNoseDark
  );
  nose.scale.set(1.2, 0.85, 0.9);
  nose.position.set(0, 0.855, 0.31);
  bodyGroup.add(nose);

  // Twin chin beard lobes
  const beardGeo = trackGeo(new THREE.SphereGeometry(0.052, 12, 10));
  [-1, 1].forEach((side) => {
    const tuft = new THREE.Mesh(beardGeo, mats.goatBeardCream);
    tuft.position.set(side * 0.036, 0.69, 0.22);
    tuft.scale.set(0.85, 1.4, 0.88);
    tuft.rotation.z = -side * 0.18;
    bodyGroup.add(tuft);
  });

  // Back red ribbon knot accent
  const ribbonGroup = new THREE.Group();
  ribbonGroup.position.set(0.16, 0.56, -0.14);
  ribbonGroup.rotation.set(0.15, -0.4, -0.2);
  const rLobe1 = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.085, 14, 12)),
    mats.goatRibbonRed
  );
  rLobe1.scale.set(1.2, 0.9, 0.8);
  rLobe1.position.set(0.04, 0.02, 0);
  const rLobe2 = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.075, 14, 12)),
    mats.goatRibbonRed
  );
  rLobe2.scale.set(1.1, 0.85, 0.8);
  rLobe2.position.set(-0.02, -0.04, -0.025);
  ribbonGroup.add(rLobe1, rLobe2);
  bodyGroup.add(ribbonGroup);

  // Tapered wood-grain striped horns + two-tone floppy ears
  const outerEarGeo = trackGeo(new THREE.SphereGeometry(0.115, 16, 12));
  const innerEarGeo = trackGeo(new THREE.SphereGeometry(0.08, 14, 10));
  const v = new THREE.Vector3();

  [-1, 1].forEach((side) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.095, 1.04, 0.03),
      new THREE.Vector3(side * 0.16, 1.15, 0.0),
      new THREE.Vector3(side * 0.24, 1.22, -0.04),
      new THREE.Vector3(side * 0.31, 1.25, -0.08),
    ]);
    const tubularSegments = 16;
    const radialSegments = 12;
    const hornGeo = trackGeo(new THREE.TubeGeometry(curve, tubularSegments, 0.058, radialSegments, false));
    const pos = hornGeo.attributes.position;
    const stride = radialSegments + 1;
    for (let i = 0; i < pos.count; i++) {
      const t = Math.min(1, Math.floor(i / stride) / tubularSegments);
      const center = curve.getPointAt(t);
      v.fromBufferAttribute(pos, i).sub(center);
      const taper = Math.max(0.08, 1 - Math.pow(t, 1.15) * 0.92);
      v.multiplyScalar(taper).add(center);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    hornGeo.computeVertexNormals();
    const horn = new THREE.Mesh(hornGeo, mats.goatHornBrown);
    horn.castShadow = castShadows;
    bodyGroup.add(horn);

    const earGroup = new THREE.Group();
    earGroup.position.set(side * 0.2, 0.96, 0.02);
    const outerEar = new THREE.Mesh(outerEarGeo, plasticMat);
    outerEar.scale.set(1.5, 0.58, 0.45);
    outerEar.position.set(side * 0.13, -0.03, 0);
    outerEar.rotation.z = side * -0.32;
    outerEar.castShadow = castShadows;

    const innerEar = new THREE.Mesh(innerEarGeo, mats.goatInnerEarTeal);
    innerEar.scale.set(1.35, 0.4, 0.24);
    innerEar.position.set(side * 0.135, -0.04, 0.032);
    innerEar.rotation.z = side * -0.32;

    earGroup.add(outerEar, innerEar);
    bodyGroup.add(earGroup);
    earGroups.push({ mesh: earGroup, baseRotZ: 0, side });
  });

  setEyeLayout({ distX: 0.105, centerY: 0.935, posZ: 0.255 });
};
