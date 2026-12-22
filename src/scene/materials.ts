import * as THREE from 'three';
import { BOARD_PALETTE, SEAT_THEMES, type SeatIndex } from '../game/boardGeometry.ts';

export interface SceneMaterialLibrary {
  terracottaBase: THREE.MeshStandardMaterial;
  terracottaRim: THREE.MeshStandardMaterial;
  tabletop: THREE.MeshStandardMaterial;
  warmCreamTile: THREE.MeshStandardMaterial;
  ivoryDieMaterial: THREE.MeshStandardMaterial;
  seatPlastic: Record<SeatIndex, THREE.MeshPhysicalMaterial>;
  seatMatte: Record<SeatIndex, THREE.MeshStandardMaterial>;
  seatPad: Record<SeatIndex, THREE.MeshStandardMaterial>;
  finishTileMaterials: Record<SeatIndex, THREE.MeshStandardMaterial>;
  goldTrim: THREE.MeshStandardMaterial;
  eyeWhite: THREE.MeshStandardMaterial;
  eyePupil: THREE.MeshStandardMaterial;
  bridleGold: THREE.MeshStandardMaterial;
  hornBrown: THREE.MeshPhysicalMaterial;
  muzzlePeach: THREE.MeshPhysicalMaterial;
  noseDark: THREE.MeshPhysicalMaterial;
  beardCream: THREE.MeshStandardMaterial;
  eyelidMint: THREE.MeshStandardMaterial;
  feltRed: THREE.MeshStandardMaterial;
  ribbonRed: THREE.MeshPhysicalMaterial;
  innerEarTeal: THREE.MeshStandardMaterial;
  contactShadow: THREE.MeshBasicMaterial;
  hitInvisible: THREE.MeshBasicMaterial;
  haloSelectable: THREE.MeshBasicMaterial;
  haloHovered: THREE.MeshBasicMaterial;
  haloSelected: THREE.MeshBasicMaterial;
  dispose: () => void;
}

/** Vẽ một mặt xúc xắc 128×128 tại (x, y) với cạnh `size` lên context cho trước. */
function drawDieFace(
  ctx: CanvasRenderingContext2D,
  value: number,
  x: number,
  y: number,
  size: number
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 128, size / 128);

  // Ivory rounded square background
  ctx.fillStyle = '#FFF9EE';
  ctx.fillRect(0, 0, 128, 128);

  // Subtle recessed edge border
  ctx.strokeStyle = '#E6D6BC';
  ctx.lineWidth = 5;
  ctx.strokeRect(2.5, 2.5, 123, 123);

  const pips: Record<number, [number, number][]> = {
    1: [[64, 64]],
    2: [
      [34, 34],
      [94, 94],
    ],
    3: [
      [34, 34],
      [64, 64],
      [94, 94],
    ],
    4: [
      [34, 34],
      [94, 34],
      [34, 94],
      [94, 94],
    ],
    5: [
      [34, 34],
      [94, 34],
      [64, 64],
      [34, 94],
      [94, 94],
    ],
    6: [
      [34, 30],
      [94, 30],
      [34, 64],
      [94, 64],
      [34, 98],
      [94, 98],
    ],
  };

  ctx.fillStyle = value === 1 || value === 4 ? '#D63B35' : '#181E34';
  for (const [cx, cy] of pips[value] ?? pips[1]) {
    ctx.beginPath();
    ctx.arc(cx, cy, value === 1 ? 15 : 11, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Atlas 6 mặt xúc xắc trên một hàng: cả viên xúc xắc dùng chung một material
 * nên mỗi viên chỉ còn một draw call.
 */
function createDieAtlasTexture(maxAniso: number): THREE.CanvasTexture {
  const cell = 128;
  const canvas = document.createElement('canvas');
  canvas.width = cell * 6;
  canvas.height = cell;
  const ctx = canvas.getContext('2d')!;
  for (let value = 1; value <= 6; value++) {
    drawDieFace(ctx, value, (value - 1) * cell, 0, cell);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

/** Vẽ một ô số đích 128×128 tại (x, y) với cạnh `size` lên context cho trước. */
function drawFinishNumberTile(
  ctx: CanvasRenderingContext2D,
  num: number,
  bgColor: string,
  x: number,
  y: number,
  size: number
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 128, size / 128);

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 128, 128);

  // Subtle ceramic radial highlight so each tile feels softly glazed
  const glaze = ctx.createRadialGradient(54, 48, 8, 64, 64, 82);
  glaze.addColorStop(0, 'rgba(255, 250, 236, 0.24)');
  glaze.addColorStop(0.62, 'rgba(255, 248, 230, 0.04)');
  glaze.addColorStop(1, 'rgba(28, 14, 10, 0.22)');
  ctx.fillStyle = glaze;
  ctx.fillRect(0, 0, 128, 128);

  // Outer warm-gold hairline border
  ctx.strokeStyle = 'rgba(243, 199, 95, 0.72)';
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 116, 116);

  // Inner crisp ivory frame
  ctx.strokeStyle = 'rgba(255, 248, 236, 0.68)';
  ctx.lineWidth = 3;
  ctx.strokeRect(14, 14, 100, 100);

  // Delicate symmetric corner diamond studs
  ctx.fillStyle = 'rgba(255, 246, 224, 0.85)';
  const corners: [number, number][] = [
    [14, 14],
    [114, 14],
    [14, 114],
    [114, 114],
  ];
  for (const [cx, cy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 5);
    ctx.lineTo(cx + 5, cy);
    ctx.lineTo(cx, cy + 5);
    ctx.lineTo(cx - 5, cy);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle numeral shadow + crisp centered numeral
  ctx.font = '800 62px "Be Vietnam Pro", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(36, 16, 12, 0.28)';
  ctx.fillText(String(num), 64, 70);
  ctx.fillStyle = '#FFFDF8';
  ctx.fillText(String(num), 64, 67);

  ctx.restore();
}

/**
 * Atlas 6 số đích (1..6) trên một hàng cho mỗi màu ghế: 6 ô dùng chung một material
 * nên cả làn chỉ còn một draw call sau khi gộp mesh.
 */
function createFinishAtlasTexture(bgColor: string, maxAniso: number): THREE.CanvasTexture {
  const cell = 128;
  const canvas = document.createElement('canvas');
  canvas.width = cell * 6;
  canvas.height = cell;
  const ctx = canvas.getContext('2d')!;
  for (let num = 1; num <= 6; num++) {
    drawFinishNumberTile(ctx, num, bgColor, (num - 1) * cell, 0, cell);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(25, 12, 8, 0.55)');
  grad.addColorStop(0.55, 'rgba(25, 12, 8, 0.22)');
  grad.addColorStop(1, 'rgba(25, 12, 8, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

function createGoatHornTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#a34d24';
  ctx.fillRect(0, 0, 128, 128);

  for (let y = 0; y < 128; y += 5) {
    ctx.fillStyle = y % 10 === 0 ? 'rgba(65, 25, 10, 0.42)' : 'rgba(218, 130, 74, 0.28)';
    ctx.fillRect(0, y, 128, 2.5);
  }
  // Deterministic wood-grain streaks
  for (let i = 0; i < 64; i++) {
    const x = (i * 37) % 128;
    const y = (i * 53) % 128;
    const w = 14 + ((i * 19) % 24);
    ctx.fillStyle = 'rgba(55, 20, 8, 0.25)';
    ctx.fillRect(x, y, w, 1.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

export interface SceneMaterialOptions {
  skipBoardTextures?: boolean;
}

export function createSceneMaterials(
  renderer: THREE.WebGLRenderer,
  options: SceneMaterialOptions = {}
): SceneMaterialLibrary {
  const skipBoardTextures = Boolean(options.skipBoardTextures);
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];

  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  const terracottaBase = trackMat(
    new THREE.MeshStandardMaterial({
      color: BOARD_PALETTE.terracotta,
      roughness: 0.72,
      metalness: 0.02,
      envMapIntensity: 0.22,
    })
  );

  const terracottaRim = trackMat(
    new THREE.MeshStandardMaterial({
      color: BOARD_PALETTE.terracottaDark,
      roughness: 0.55,
      metalness: 0.04,
      envMapIntensity: 0.25,
    })
  );

  const tabletop = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#8D4B37',
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.18,
    })
  );

  const warmCreamTile = trackMat(
    new THREE.MeshStandardMaterial({
      color: BOARD_PALETTE.warmCream,
      roughness: 0.45,
      metalness: 0.02,
      envMapIntensity: 0.25,
    })
  );

  // BoxGeometry face material order: +x (3), -x (4), +y (1), -y (6), +z (2), -z (5)
  const ivoryDieMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: skipBoardTextures ? null : trackTex(createDieAtlasTexture(maxAniso)),
      roughness: 0.34,
      metalness: 0.02,
      envMapIntensity: 0.35,
    })
  );

  const seatPlastic = {} as Record<SeatIndex, THREE.MeshPhysicalMaterial>;
  const seatMatte = {} as Record<SeatIndex, THREE.MeshStandardMaterial>;
  const seatPad = {} as Record<SeatIndex, THREE.MeshStandardMaterial>;
  const finishTileMaterials = {} as Record<SeatIndex, THREE.MeshStandardMaterial>;

  ([0, 1, 2, 3] as SeatIndex[]).forEach((seat) => {
    const theme = SEAT_THEMES[seat];
    seatPlastic[seat] = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: theme.primary,
        roughness: 0.16,
        metalness: 0.04,
        clearcoat: 0.94,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.05,
      })
    );
    seatMatte[seat] = trackMat(
      new THREE.MeshStandardMaterial({
        color: theme.primary,
        roughness: 0.52,
        metalness: 0.02,
        envMapIntensity: 0.24,
      })
    );
    seatPad[seat] = trackMat(
      new THREE.MeshStandardMaterial({
        color: theme.light,
        roughness: 0.48,
        metalness: 0.02,
        envMapIntensity: 0.22,
      })
    );
    finishTileMaterials[seat] = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: skipBoardTextures
          ? null
          : trackTex(createFinishAtlasTexture(theme.primary, maxAniso)),
        roughness: 0.42,
        metalness: 0.02,
        envMapIntensity: 0.24,
      })
    );
  });

  const goldTrim = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#F3C75F',
      roughness: 0.28,
      metalness: 0.45,
    })
  );

  const eyeWhite = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.18,
      metalness: 0.02,
    })
  );

  const eyePupil = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#11172C',
      roughness: 0.12,
      metalness: 0.05,
    })
  );

  const bridleGold = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#F5D882',
      roughness: 0.42,
      metalness: 0.2,
    })
  );

  const hornBrown = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#FFFFFF',
      map: trackTex(createGoatHornTexture(maxAniso)),
      roughness: 0.26,
      metalness: 0.02,
      clearcoat: 0.65,
      clearcoatRoughness: 0.16,
    })
  );

  const muzzlePeach = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#E6735C',
      roughness: 0.25,
      metalness: 0.02,
      clearcoat: 0.6,
    })
  );

  const noseDark = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#993524',
      roughness: 0.2,
      metalness: 0.02,
      clearcoat: 0.7,
    })
  );

  const beardCream = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#FFF5E4',
      roughness: 0.45,
      metalness: 0.02,
    })
  );

  const eyelidMint = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#399D88',
      roughness: 0.3,
      metalness: 0.02,
    })
  );

  const feltRed = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#8F221D',
      roughness: 0.85,
      metalness: 0.0,
    })
  );

  const ribbonRed = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#D93832',
      roughness: 0.22,
      metalness: 0.02,
      clearcoat: 0.75,
    })
  );

  const innerEarTeal = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#2BA884',
      roughness: 0.35,
      metalness: 0.02,
    })
  );

  const contactShadow = skipBoardTextures
    ? trackMat(new THREE.MeshBasicMaterial({ visible: false }))
    : trackMat(
        new THREE.MeshBasicMaterial({
          map: trackTex(createContactShadowTexture()),
          transparent: true,
          depthWrite: false,
          opacity: 0.72,
        })
      );

  const hitInvisible = trackMat(new THREE.MeshBasicMaterial({ visible: false }));
  const haloSelectable = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#FAF0DC',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.82,
    })
  );
  const haloHovered = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#FAD282',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.94,
    })
  );
  const haloSelected = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#F15F57',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.98,
    })
  );

  return {
    terracottaBase,
    terracottaRim,
    tabletop,
    warmCreamTile,
    ivoryDieMaterial,
    seatPlastic,
    seatMatte,
    seatPad,
    finishTileMaterials,
    goldTrim,
    eyeWhite,
    eyePupil,
    bridleGold,
    hornBrown,
    muzzlePeach,
    noseDark,
    beardCream,
    eyelidMint,
    feltRed,
    ribbonRed,
    innerEarTeal,
    contactShadow,
    hitInvisible,
    haloSelectable,
    haloHovered,
    haloSelected,
    dispose: () => {
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
