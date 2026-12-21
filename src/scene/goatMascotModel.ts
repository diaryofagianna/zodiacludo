import * as THREE from 'three';
import type { SceneMaterialLibrary } from './materials.ts';
import type { HorseSharedGeometries } from './horseModel.ts';

export type GoatMood = 'sleepy' | 'nervous';

export interface GoatMascotHandle {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  hitMesh: THREE.Mesh;
  setHovered: (hovered: boolean) => void;
  triggerInteraction: () => void;
  update: (elapsed: number, dt: number) => void;
  dispose: () => void;
}

const MODEL_SCALE = 0.58;
const OPEN_LID_ANGLE = -Math.PI * 0.58;
const SLEEPY_LID_ANGLE = -0.06;
const CLOSED_LID_ANGLE = Math.PI * 0.42;

/**
 * Glossy Mint Goat Mascot ("Mùi Đá Ngọ" character).
 * Built with turned pawn pedestal, dark red felt pad, red ribbon cape knot,
 * sculpted cheeks & hair tuft, tapered wood-grain striped horns, two-tone floppy ears,
 * sweeping mint eyelids for crisp blinking, split coral muzzle, and squash-and-stretch hop physics.
 */
export function createGoatMascot(
  mood: GoatMood,
  mats: SceneMaterialLibrary,
  _horseGeos: HorseSharedGeometries,
  castShadows: boolean
): GoatMascotHandle {
  const group = new THREE.Group();
  group.name = `goat-mascot-${mood}`;
  const bodyGroup = new THREE.Group();
  const modelPivot = new THREE.Group();
  modelPivot.scale.setScalar(MODEL_SCALE);
  bodyGroup.add(modelPivot);
  group.add(bodyGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  // Contact shadow disc
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(1.15, 1.15));
  const shadowMesh = new THREE.Mesh(shadowGeo, mats.contactShadow);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.012;
  group.add(shadowMesh);

  // Subtle hover/tap ring beneath mascot
  const ringGeo = trackGeo(new THREE.RingGeometry(0.42, 0.52, 32));
  const ringMat = new THREE.MeshBasicMaterial({
    color: '#FAD282',
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.0,
  });
  materials.push(ringMat);
  const interactionRing = new THREE.Mesh(ringGeo, ringMat);
  interactionRing.rotation.x = -Math.PI / 2;
  interactionRing.position.y = 0.018;
  group.add(interactionRing);

  const mintPlastic = mats.seatPlastic[3];

  // 1. Dark Red Felt Base Disc
  const feltDisc = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.56, 0.56, 0.04, 32)),
    mats.goatFeltRed
  );
  feltDisc.position.y = 0.02;
  modelPivot.add(feltDisc);

  // 2. Turned Pawn Pedestal & Smooth Tapered Torso
  const lathePoints = [
    new THREE.Vector2(0.0, 0.04),
    new THREE.Vector2(0.58, 0.04),
    new THREE.Vector2(0.61, 0.1),
    new THREE.Vector2(0.61, 0.19),
    new THREE.Vector2(0.53, 0.25),
    new THREE.Vector2(0.57, 0.3),
    new THREE.Vector2(0.57, 0.36),
    new THREE.Vector2(0.49, 0.42),
    new THREE.Vector2(0.54, 0.62),
    new THREE.Vector2(0.52, 0.88),
    new THREE.Vector2(0.43, 1.22),
    new THREE.Vector2(0.32, 1.52),
    new THREE.Vector2(0.0, 1.54),
  ];
  const bodyGeo = trackGeo(new THREE.LatheGeometry(lathePoints, 40));
  const bodyMesh = new THREE.Mesh(bodyGeo, mintPlastic);
  bodyMesh.castShadow = castShadows;
  bodyMesh.receiveShadow = true;
  modelPivot.add(bodyMesh);

  // 3. Red Ribbon / Cape Knot on Back
  const redRibbon = new THREE.Group();
  redRibbon.position.set(0.34, 1.04, -0.25);
  redRibbon.rotation.set(0.15, -0.4, -0.2);

  const ribbonLobe1 = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.16, 18, 16)),
    mats.goatRibbonRed
  );
  ribbonLobe1.scale.set(1.2, 0.9, 0.8);
  ribbonLobe1.position.set(0.08, 0.04, 0);

  const ribbonLobe2 = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.14, 18, 16)),
    mats.goatRibbonRed
  );
  ribbonLobe2.scale.set(1.1, 0.85, 0.8);
  ribbonLobe2.position.set(-0.04, -0.07, -0.05);

  redRibbon.add(ribbonLobe1, ribbonLobe2);
  modelPivot.add(redRibbon);

  // 4. Sculpted Goat Head Group
  const goatHead = new THREE.Group();
  goatHead.position.set(0, 1.84, 0.02);
  modelPivot.add(goatHead);

  const cranium = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.44, 30, 26)),
    mintPlastic
  );
  cranium.scale.set(1.06, 0.95, 0.95);
  cranium.castShadow = castShadows;
  goatHead.add(cranium);

  const cheekGeo = trackGeo(new THREE.SphereGeometry(0.26, 20, 18));
  const leftCheek = new THREE.Mesh(cheekGeo, mintPlastic);
  leftCheek.position.set(-0.26, -0.1, 0.16);
  leftCheek.scale.set(1.1, 0.9, 0.95);

  const rightCheek = new THREE.Mesh(cheekGeo, mintPlastic);
  rightCheek.position.set(0.26, -0.1, 0.16);
  rightCheek.scale.set(1.1, 0.9, 0.95);
  goatHead.add(leftCheek, rightCheek);

  // Fluffy Hair Tuft on Top of Head
  const tuft1 = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.11, 16, 14)), mintPlastic);
  tuft1.position.set(-0.07, 0.41, 0.14);
  const tuft2 = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.13, 16, 14)), mintPlastic);
  tuft2.position.set(0.07, 0.44, 0.1);
  const tuft3 = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.09, 14, 12)), mintPlastic);
  tuft3.position.set(0.01, 0.37, 0.22);
  goatHead.add(tuft1, tuft2, tuft3);

  // Twin Chin Beard Lobes
  const beardGeo = trackGeo(new THREE.SphereGeometry(0.085, 14, 12));
  const beardLeft = new THREE.Mesh(beardGeo, mintPlastic);
  beardLeft.scale.set(0.85, 1.45, 0.9);
  beardLeft.position.set(-0.055, -0.38, 0.3);
  beardLeft.rotation.z = 0.18;

  const beardRight = new THREE.Mesh(beardGeo, mintPlastic);
  beardRight.scale.set(0.85, 1.45, 0.9);
  beardRight.position.set(0.055, -0.38, 0.3);
  beardRight.rotation.z = -0.18;
  goatHead.add(beardLeft, beardRight);

  // 5. Curved Tapered Wood-Grain Horns
  const buildCurvedHorn = (mirrorX: number): THREE.Mesh => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(mirrorX * 0.12, 0.18, -0.02),
      new THREE.Vector3(mirrorX * 0.28, 0.31, -0.08),
      new THREE.Vector3(mirrorX * 0.42, 0.36, -0.14),
    ]);
    const tubularSegments = 20;
    const radialSegments = 16;
    const tubeGeo = trackGeo(new THREE.TubeGeometry(curve, tubularSegments, 0.11, radialSegments, false));
    const pos = tubeGeo.attributes.position;
    const v = new THREE.Vector3();
    const ringStride = radialSegments + 1;
    for (let i = 0; i < pos.count; i++) {
      const ringIndex = Math.floor(i / ringStride);
      const t = Math.min(1, ringIndex / tubularSegments);
      const center = curve.getPointAt(t);
      v.fromBufferAttribute(pos, i).sub(center);
      const taper = Math.max(0.06, 1 - Math.pow(t, 1.15) * 0.94);
      v.multiplyScalar(taper).add(center);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    tubeGeo.computeVertexNormals();
    const hornMesh = new THREE.Mesh(tubeGeo, mats.goatHornBrown);
    hornMesh.castShadow = castShadows;
    return hornMesh;
  };

  const leftHorn = buildCurvedHorn(-1);
  leftHorn.position.set(-0.18, 0.31, 0.02);
  const rightHorn = buildCurvedHorn(1);
  rightHorn.position.set(0.18, 0.31, 0.02);
  goatHead.add(leftHorn, rightHorn);

  // 6. Floppy Sculpted Two-Tone Goat Ears
  const outerEarGeo = trackGeo(new THREE.SphereGeometry(0.24, 20, 16));
  const innerEarGeo = trackGeo(new THREE.SphereGeometry(0.17, 16, 14));
  const buildEar = (side: number): THREE.Group => {
    const earGroup = new THREE.Group();
    const outerEar = new THREE.Mesh(outerEarGeo, mintPlastic);
    outerEar.scale.set(1.65, 0.62, 0.45);
    outerEar.position.set(side * 0.28, -0.06, 0);
    outerEar.rotation.z = side * -0.32;
    outerEar.castShadow = castShadows;

    const innerEar = new THREE.Mesh(innerEarGeo, mats.goatInnerEarTeal);
    innerEar.scale.set(1.5, 0.42, 0.25);
    innerEar.position.set(side * 0.29, -0.08, 0.06);
    innerEar.rotation.z = side * -0.32;

    earGroup.add(outerEar, innerEar);
    return earGroup;
  };

  const leftEar = buildEar(-1);
  leftEar.position.set(-0.34, 0.14, -0.02);
  const rightEar = buildEar(1);
  rightEar.position.set(0.34, 0.14, -0.02);
  goatHead.add(leftEar, rightEar);

  // 7. Expressive Cartoon Eyes + Sweeping Mint Eyelids
  const eyeWhiteGeo = trackGeo(new THREE.SphereGeometry(0.145, 22, 18));
  const pupilGeo = trackGeo(new THREE.SphereGeometry(0.045, 14, 12));
  const eyelidGeo = trackGeo(
    new THREE.SphereGeometry(0.148, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.52)
  );
  eyelidGeo.scale(1.01, 1.15, 0.66);

  const leftEyeGroup = new THREE.Group();
  leftEyeGroup.position.set(-0.11, 0.11, 0.42);
  leftEyeGroup.rotation.y = -0.15;

  const leftEye = new THREE.Mesh(eyeWhiteGeo, mats.eyeWhite);
  leftEye.scale.set(1, 1.15, 0.65);
  const leftPupil = new THREE.Mesh(pupilGeo, mats.eyePupil);
  leftPupil.position.set(0.03, mood === 'sleepy' ? 0.005 : 0.02, 0.085);
  const leftEyelid = new THREE.Mesh(eyelidGeo, mintPlastic);
  leftEyelid.rotation.x = mood === 'sleepy' ? SLEEPY_LID_ANGLE : OPEN_LID_ANGLE;
  leftEyelid.visible = mood === 'sleepy';
  leftEyeGroup.add(leftEye, leftPupil, leftEyelid);

  const rightEyeGroup = new THREE.Group();
  rightEyeGroup.position.set(0.11, 0.11, 0.42);
  rightEyeGroup.rotation.y = 0.15;

  const rightEye = new THREE.Mesh(eyeWhiteGeo, mats.eyeWhite);
  rightEye.scale.set(1, 1.15, 0.65);
  const rightPupil = new THREE.Mesh(pupilGeo, mats.eyePupil);
  rightPupil.position.set(-0.03, mood === 'sleepy' ? 0.005 : 0.02, 0.085);
  const rightEyelid = new THREE.Mesh(eyelidGeo, mintPlastic);
  rightEyelid.rotation.x = mood === 'sleepy' ? SLEEPY_LID_ANGLE : OPEN_LID_ANGLE;
  rightEyelid.visible = mood === 'sleepy';
  rightEyeGroup.add(rightEye, rightPupil, rightEyelid);

  goatHead.add(leftEyeGroup, rightEyeGroup);

  // 8. Split Coral-Pink Muzzle & Dark Nose Tip
  const muzzleGeo = trackGeo(new THREE.SphereGeometry(0.115, 18, 16));
  const muzzleLeft = new THREE.Mesh(muzzleGeo, mats.goatMuzzlePeach);
  muzzleLeft.scale.set(1.2, 0.9, 0.85);
  muzzleLeft.position.set(-0.085, -0.1, 0.41);
  muzzleLeft.rotation.z = 0.25;

  const muzzleRight = new THREE.Mesh(muzzleGeo, mats.goatMuzzlePeach);
  muzzleRight.scale.set(1.2, 0.9, 0.85);
  muzzleRight.position.set(0.085, -0.1, 0.41);
  muzzleRight.rotation.z = -0.25;

  const noseTip = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.045, 14, 12)),
    mats.goatNoseDark
  );
  noseTip.scale.set(1.2, 0.85, 0.9);
  noseTip.position.set(0, -0.04, 0.47);
  goatHead.add(muzzleLeft, muzzleRight, noseTip);

  // Generous invisible hit cylinder for hover & tap/click interaction
  const hitGeo = trackGeo(new THREE.CylinderGeometry(0.76, 0.76, 1.5, 14));
  const hitMesh = new THREE.Mesh(hitGeo, mats.hitInvisible);
  hitMesh.position.y = 0.68;
  hitMesh.userData = { kind: 'mascot', mood };
  group.add(hitMesh);

  let hovered = false;
  let isHopping = false;
  let hopProgress = 0;
  let hopTimer = mood === 'nervous' ? 0.65 : 0;
  let queuedHops = 0;

  let blinkTimer = 0;
  let nextBlinkDelay = mood === 'sleepy' ? 2.8 : 2.1;
  let isBlinking = false;
  let blinkProgress = 0;

  let reactionTimer = 0;
  const reactionDuration = mood === 'sleepy' ? 2.4 : 1.4;

  const startHop = () => {
    isHopping = true;
    hopProgress = 0;
  };

  const setHovered = (val: boolean) => {
    hovered = val;
  };

  const triggerInteraction = () => {
    reactionTimer = reactionDuration;
    queuedHops = mood === 'sleepy' ? 1 : 0;
    startHop();
  };

  const update = (elapsed: number, dt: number) => {
    const safeDt = Math.min(dt, 0.05);

    if (reactionTimer > 0) {
      reactionTimer = Math.max(0, reactionTimer - safeDt);
    }
    const isReacting = reactionTimer > 0;
    const reactT = reactionTimer / reactionDuration;

    // Hover / active ring glow
    const targetRingOpacity = isReacting ? 0.78 : hovered ? 0.48 : 0;
    ringMat.opacity = THREE.MathUtils.damp(ringMat.opacity, targetRingOpacity, 12, safeDt);
    const ringScale = 1 + (hovered ? 0.08 : 0) + (isReacting ? Math.sin(elapsed * 14) * 0.08 : 0);
    interactionRing.scale.setScalar(ringScale);

    // Auto-hop scheduler (continuous cheerful auto-hops for Victory 'nervous' mascot, queued follow-up hop for woken 'sleepy')
    if (mood === 'nervous' && !isHopping) {
      hopTimer += safeDt;
      if (hopTimer >= 1.65) {
        hopTimer = 0;
        startHop();
      }
    }

    // Natural single & occasional double-blink animation using sweeping mint eyelids
    if (!isBlinking) {
      blinkTimer += safeDt;
      if (blinkTimer >= nextBlinkDelay) {
        blinkTimer = 0;
        isBlinking = true;
        blinkProgress = 0;
        nextBlinkDelay = Math.random() < 0.25 ? 0.22 : 2.0 + Math.random() * 2.5;
      }
    }

    const baseOpenAngle =
      mood === 'sleepy' && !isReacting
        ? hovered
          ? -0.28
          : SLEEPY_LID_ANGLE
        : OPEN_LID_ANGLE;

    if (isBlinking) {
      blinkProgress += safeDt * (mood === 'sleepy' && !isReacting ? 5.2 : 7.5);
      if (blinkProgress >= 1) {
        isBlinking = false;
        blinkProgress = 0;
        leftEyelid.rotation.x = baseOpenAngle;
        rightEyelid.rotation.x = baseOpenAngle;
        const showIdleLid = mood === 'sleepy' && !isReacting;
        leftEyelid.visible = showIdleLid;
        rightEyelid.visible = showIdleLid;
      } else {
        const blinkFactor = Math.sin(blinkProgress * Math.PI);
        const showLid = (mood === 'sleepy' && !isReacting) || blinkFactor > 0.08;
        leftEyelid.visible = showLid;
        rightEyelid.visible = showLid;
        const currentLidAngle = THREE.MathUtils.lerp(
          baseOpenAngle,
          CLOSED_LID_ANGLE,
          blinkFactor
        );
        leftEyelid.rotation.x = currentLidAngle;
        rightEyelid.rotation.x = currentLidAngle;
      }
    } else {
      const showIdleLid = mood === 'sleepy' && !isReacting;
      leftEyelid.visible = showIdleLid;
      rightEyelid.visible = showIdleLid;
      leftEyelid.rotation.x = THREE.MathUtils.damp(leftEyelid.rotation.x, baseOpenAngle, 10, safeDt);
      rightEyelid.rotation.x = THREE.MathUtils.damp(rightEyelid.rotation.x, baseOpenAngle, 10, safeDt);
    }

    // Lively pupil glances when awake / nervous
    const dartX =
      mood === 'nervous'
        ? Math.sin(elapsed * (isReacting ? 9.0 : 3.6)) * 0.015
        : isReacting
          ? Math.sin(elapsed * 6.0) * 0.012
          : 0;
    leftPupil.position.x = 0.03 + dartX;
    rightPupil.position.x = -0.03 + dartX;

    // Parabolic Hop Physics + Squash & Stretch + Secondary Ear / Head / Ribbon Motion
    const baseHeight = 0.0;
    if (isHopping) {
      hopProgress += safeDt * 1.45;
      if (hopProgress >= 1) {
        hopProgress = 0;
        isHopping = false;
        bodyGroup.position.y = baseHeight;
        bodyGroup.scale.set(1, 1, 1);
        bodyGroup.rotation.set(0, 0, 0);
        if (queuedHops > 0) {
          queuedHops -= 1;
          startHop();
        }
      } else {
        const arc = Math.sin(hopProgress * Math.PI);
        bodyGroup.position.y = baseHeight + arc * 0.52;

        // Anticipation squash -> airborne stretch -> landing squash
        let squashY = 1;
        let squashXZ = 1;
        if (hopProgress < 0.15) {
          const t = hopProgress / 0.15;
          squashY = 1 - Math.sin(t * Math.PI) * 0.14;
          squashXZ = 1 + Math.sin(t * Math.PI) * 0.08;
        } else if (hopProgress > 0.85) {
          const t = (hopProgress - 0.85) / 0.15;
          squashY = 1 - Math.sin(t * Math.PI) * 0.16;
          squashXZ = 1 + Math.sin(t * Math.PI) * 0.09;
        } else {
          const airT = (hopProgress - 0.15) / 0.7;
          const stretch = Math.sin(airT * Math.PI);
          squashY = 1 + stretch * 0.09;
          squashXZ = 1 - stretch * 0.045;
        }
        bodyGroup.scale.set(squashXZ, squashY, squashXZ);

        // Playful forward pitch & spin burst on reaction
        bodyGroup.rotation.x = Math.sin(hopProgress * Math.PI * 2) * 0.12;
        bodyGroup.rotation.z = Math.sin(hopProgress * Math.PI) * 0.06;
        bodyGroup.rotation.y =
          mood === 'nervous' && isReacting ? (1 - reactT) * Math.PI * 2 : 0;

        // Floppy ears react to vertical velocity
        const earFlap = Math.sin(hopProgress * Math.PI * 2 - 0.5) * 0.28;
        leftEar.rotation.z = -earFlap;
        rightEar.rotation.z = earFlap;

        // Head & red ribbon secondary motion
        goatHead.rotation.x = -Math.sin(hopProgress * Math.PI) * 0.1;
        goatHead.rotation.y = Math.sin(elapsed * 2.2) * 0.06;
        redRibbon.rotation.z = -0.2 + Math.sin(hopProgress * Math.PI * 2) * 0.25;
      }
    } else {
      // Gentle floating idle breathing when grounded (non-negative so base never clips pedestal)
      const hoverWave = Math.sin(elapsed * 2.4) * 0.5 + 0.5;
      const hoverLift = hovered ? 0.035 : 0;
      bodyGroup.position.y = baseHeight + hoverWave * 0.04 + hoverLift;
      bodyGroup.scale.set(1, 1, 1);
      bodyGroup.rotation.z = Math.sin(elapsed * 1.4) * (hovered ? 0.045 : 0.025);
      bodyGroup.rotation.x = Math.cos(elapsed * 1.6) * 0.02;
      bodyGroup.rotation.y = THREE.MathUtils.damp(bodyGroup.rotation.y, hovered ? 0.1 : 0, 8, safeDt);

      // Subtle ear & head curiosity tilt
      const earAmp = hovered ? 0.11 : 0.05;
      const earFreq = hovered ? 4.2 : 2.1;
      leftEar.rotation.z = Math.sin(elapsed * earFreq) * earAmp;
      rightEar.rotation.z = -Math.sin(elapsed * earFreq + 0.4) * earAmp;
      goatHead.rotation.y = Math.sin(elapsed * 1.1) * 0.08;
      goatHead.rotation.z = Math.cos(elapsed * 1.3) * 0.04;
      goatHead.rotation.x = THREE.MathUtils.damp(goatHead.rotation.x, 0, 8, safeDt);
      redRibbon.rotation.z = -0.2 + Math.sin(elapsed * 2.0) * 0.05;
    }
  };

  return {
    group,
    bodyGroup,
    hitMesh,
    setHovered,
    triggerInteraction,
    update,
    dispose: () => {
      group.removeFromParent();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
