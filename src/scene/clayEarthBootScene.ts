// Interactive Clay Earth Three.js boot scene for Zodiac Ludo.
// Uses bundled Three.js and shared toy horse models so strict CSP stays intact.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SEAT_THEMES, type SeatIndex } from '../game/boardGeometry.ts';
import { DEFAULT_SEAT_CHARACTERS, type CharacterId } from '../game/characters.ts';
import {
  createHorseSharedGeometries,
  createToyHorse,
  type HorseMeshHandle,
  type HorseSharedGeometries,
} from './horseModel.ts';
import {
  createCharacterPiece,
  ensureCharacterModelLoaded,
  isCharacterModelReady,
} from './zodiacModels.ts';
import { createSceneMaterials, type SceneMaterialLibrary } from './materials.ts';

export interface BootSceneFrameSample {
  timestampMs: number;
  time: number;
  dt: number;
  spin: number;
  velocity: number;
  dragging: boolean;
  tiltX: number;
  starLayerRotationY: [number, number, number];
  autoRotationSpeed: number;
  reducedMotion: boolean;
}

export interface BootSceneOptions {
  onReady?: () => void;
  onError?: (error: unknown) => void;
  onFrame?: (sample: BootSceneFrameSample) => void;
  onDragStateChange?: (dragging: boolean) => void;
}

export interface BootSceneHandle {
  dispose(): void;
  isDragging(): boolean;
  consumeDraggedClick(): boolean;
}

type LonLatPoint = [number, number];

interface Plateau {
  lon: number;
  lat: number;
  rx: number;
  ry: number;
  color: string;
}

interface CloudMotion {
  group: THREE.Group;
  dir: THREE.Vector3;
  radius: number;
  angle: number;
  omega: number;
  bobPhase: number;
  bobAmp: number;
  bobSpeed: number;
}

interface ClayStarMotion {
  mesh: THREE.Mesh;
  baseY: number;
  baseRotation: number;
  phase: number;
  glow: THREE.Sprite;
  baseGlow: number;
  twinkleSpeed: number;
}

interface OrbitHorseSpec {
  seat: SeatIndex;
  character: CharacterId;
  offset: number;
  speed: number;
  scale: number;
  bank: number;
  bobPhase: number;
  popProgress: number;
  handle: HorseMeshHandle;
  shadowMesh: THREE.Mesh;
  shadowMat: THREE.MeshBasicMaterial;
  baseShadowOpacity: number;
}

interface MoonCrater {
  dir: THREE.Vector3;
  radius: number;
}

// Simplified real-world continent polygons in [lon, lat] degrees for tactile clay globe.
const CONTINENT_POLYGONS: LonLatPoint[][] = [
  // North America
  [
    [-168, 66], [-162, 70], [-141, 70], [-126, 70], [-110, 68], [-94, 68],
    [-82, 63], [-77, 55], [-64, 60], [-56, 52], [-66, 44], [-74, 40],
    [-81, 31], [-82, 25], [-90, 29], [-97, 26], [-95, 19], [-87, 21],
    [-83, 15], [-79, 9], [-84, 8], [-93, 15], [-105, 19], [-112, 28],
    [-117, 32], [-124, 40], [-126, 49], [-136, 57], [-152, 60], [-164, 55],
  ],
  // Greenland
  [
    [-52, 60], [-42, 65], [-26, 70], [-19, 78], [-32, 83], [-56, 82],
    [-68, 76], [-56, 68],
  ],
  // South America
  [
    [-79, 10], [-71, 12], [-61, 10], [-51, 2], [-42, -3], [-35, -8],
    [-39, -15], [-43, -23], [-53, -34], [-65, -43], [-68, -55], [-74, -52],
    [-73, -38], [-71, -22], [-77, -12], [-81, -4],
  ],
  // Europe
  [
    [-9, 37], [-9, 43], [-2, 43], [-4, 48], [2, 51], [8, 54], [10, 58],
    [5, 62], [14, 68], [28, 71], [42, 67], [56, 68], [60, 55], [46, 47],
    [36, 45], [27, 42], [23, 37], [16, 40], [12, 44], [5, 43], [-2, 36],
  ],
  // Great Britain & Ireland
  [
    [-6, 50], [-5, 55], [-2, 58], [1, 56], [2, 52], [-1, 50],
  ],
  // Africa
  [
    [-17, 15], [-16, 23], [-10, 31], [-4, 36], [10, 37], [19, 32],
    [32, 31], [43, 12], [51, 11], [44, 1], [40, -11], [35, -24],
    [28, -33], [18, -34], [13, -18], [9, -4], [9, 4], [-2, 5], [-12, 8],
  ],
  // Madagascar
  [
    [44, -25], [47, -25], [50, -15], [48, -12], [44, -18],
  ],
  // Asia
  [
    [27, 41], [40, 42], [46, 47], [56, 55], [56, 68], [74, 72],
    [102, 74], [132, 72], [165, 66], [178, 66], [162, 56], [142, 54],
    [136, 44], [129, 36], [122, 39], [122, 31], [116, 22], [109, 20],
    [108, 12], [103, 9], [101, 2], [99, 13], [92, 22], [84, 18],
    [77, 8], [72, 18], [67, 25], [56, 26], [52, 15], [43, 13],
    [35, 29], [36, 36],
  ],
  // Japan
  [
    [130, 31], [135, 34], [140, 36], [142, 41], [145, 44], [141, 44],
    [139, 38], [132, 34],
  ],
  // Indonesia / Borneo / Sumatra
  [
    [96, 5], [104, -5], [106, -6], [98, 2],
  ],
  [
    [109, 1], [117, 5], [119, -2], [112, -3],
  ],
  [
    [106, -7], [116, -8], [115, -9], [105, -8],
  ],
  // Australia
  [
    [114, -22], [122, -17], [131, -12], [138, -14], [142, -11],
    [149, -21], [153, -28], [149, -37], [139, -36], [129, -32],
    [115, -34], [113, -27],
  ],
  // New Zealand
  [
    [167, -46], [171, -43], [175, -39], [178, -37], [176, -35],
    [172, -40], [168, -44],
  ],
  // Antarctica
  [
    [-180, -72], [-150, -74], [-110, -72], [-70, -68], [-30, -73],
    [15, -70], [60, -69], [110, -68], [155, -71], [180, -72],
    [180, -90], [-180, -90],
  ],
];

const PLATEAUS: Plateau[] = [
  { lon: 88, lat: 33, rx: 14, ry: 8, color: '#d8b482' }, // Himalayas / Tibet
  { lon: -69, lat: -18, rx: 5, ry: 14, color: '#cc9d6c' }, // Andes
  { lon: -112, lat: 43, rx: 7, ry: 10, color: '#cfa370' }, // Rockies
  { lon: 38, lat: 4, rx: 6, ry: 9, color: '#dbbe7c' }, // East African Rift
  { lon: 10, lat: 46, rx: 5, ry: 3.5, color: '#e6d2aa' }, // Alps
  { lon: 22, lat: 22, rx: 16, ry: 8, color: '#e3c07d' }, // Sahara warm clay
  { lon: 132, lat: -24, rx: 9, ry: 6, color: '#d4875e' }, // Outback terracotta
];

const _tmpVec = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function lonLatToCanvas(lon: number, lat: number, w: number, h: number): [number, number] {
  const x = ((lon + 180) / 360) * w;
  const y = ((90 - lat) / 180) * h;
  return [x, y];
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  pts: LonLatPoint[],
  w: number,
  h: number
): void {
  if (pts.length === 0) return;
  ctx.beginPath();
  const [sx, sy] = lonLatToCanvas(pts[0][0], pts[0][1], w, h);
  ctx.moveTo(sx, sy);
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = lonLatToCanvas(pts[i][0], pts[i][1], w, h);
    ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function createClayEarthTextures(width: number, height: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const rand = seededRand(20260409);

  // Albedo canvas
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = width;
  albedoCanvas.height = height;
  const ctx = albedoCanvas.getContext('2d')!;

  // Rich tactile ocean gradient (deeper sapphire at poles, bright turquoise toward equator)
  const oceanGrad = ctx.createLinearGradient(0, 0, 0, height);
  oceanGrad.addColorStop(0, '#5a94c2');
  oceanGrad.addColorStop(0.14, '#246aa4');
  oceanGrad.addColorStop(0.5, '#1d7aa8');
  oceanGrad.addColorStop(0.86, '#246aa4');
  oceanGrad.addColorStop(1, '#5a94c2');
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(0, 0, width, height);

  // Bump canvas (mid-grey = sea level, white = raised clay land & plateaus)
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#555555';
  bCtx.fillRect(0, 0, width, height);

  // Roughness canvas (lower = smoother satin ocean ~0.35, higher = matte clay land ~0.82)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width;
  roughCanvas.height = height;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = '#5e5e5e';
  rCtx.fillRect(0, 0, width, height);

  // Subtle soft ocean wave swirls
  for (let i = 0; i < 120; i++) {
    const wx = rand() * width;
    const wy = rand() * height;
    const wr = 18 + rand() * 54;
    const grad = ctx.createRadialGradient(wx, wy, 2, wx, wy, wr);
    grad.addColorStop(0, 'rgba(90, 212, 224, 0.14)');
    grad.addColorStop(1, 'rgba(29, 122, 168, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(wx, wy, wr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Shallow turquoise coastal shelves behind continents
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(72, 206, 208, 0.55)';
  ctx.lineWidth = Math.max(10, width * 0.018);
  for (const poly of CONTINENT_POLYGONS) {
    drawPolygon(ctx, poly, width, height);
    ctx.stroke();
  }
  ctx.restore();

  // Slightly softer clay rim step
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#9fe2c8';
  ctx.lineWidth = Math.max(4, width * 0.007);
  for (const poly of CONTINENT_POLYGONS) {
    drawPolygon(ctx, poly, width, height);
    ctx.stroke();
  }
  ctx.restore();

  // Main continent fill with whimsical clay land palette
  const landGrad = ctx.createLinearGradient(0, 0, 0, height);
  landGrad.addColorStop(0, '#f2f1eb');
  landGrad.addColorStop(0.11, '#cde6d0');
  landGrad.addColorStop(0.28, '#72c982');
  landGrad.addColorStop(0.5, '#5bbf7c');
  landGrad.addColorStop(0.72, '#86cf74');
  landGrad.addColorStop(0.87, '#d8ead9');
  landGrad.addColorStop(1, '#f4f2ec');

  for (const poly of CONTINENT_POLYGONS) {
    drawPolygon(ctx, poly, width, height);
    ctx.fillStyle = landGrad;
    ctx.fill();

    // Raised clay height on bump map
    drawPolygon(bCtx, poly, width, height);
    bCtx.fillStyle = '#c8c8c8';
    bCtx.fill();
    bCtx.strokeStyle = '#949494';
    bCtx.lineWidth = Math.max(3, width * 0.005);
    bCtx.stroke();

    // Matte clay roughness on land
    drawPolygon(rCtx, poly, width, height);
    rCtx.fillStyle = '#d4d4d4';
    rCtx.fill();
  }

  // Paint raised clay plateaus clipped inside continents
  ctx.save();
  ctx.beginPath();
  for (const poly of CONTINENT_POLYGONS) {
    if (!poly.length) continue;
    const [sx, sy] = lonLatToCanvas(poly[0][0], poly[0][1], width, height);
    ctx.moveTo(sx, sy);
    for (let i = 1; i < poly.length; i++) {
      const [x, y] = lonLatToCanvas(poly[i][0], poly[i][1], width, height);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  ctx.clip();

  for (const p of PLATEAUS) {
    const [cx, cy] = lonLatToCanvas(p.lon, p.lat, width, height);
    const rx = (p.rx / 360) * width;
    const ry = (p.ry / 180) * height;
    const grad = ctx.createRadialGradient(cx, cy, rx * 0.12, cx, cy, Math.max(rx, ry));
    grad.addColorStop(0, p.color);
    grad.addColorStop(1, 'rgba(95, 191, 124, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    const bGrad = bCtx.createRadialGradient(cx, cy, 2, cx, cy, Math.max(rx, ry));
    bGrad.addColorStop(0, '#f5f5f5');
    bGrad.addColorStop(1, 'rgba(200, 200, 200, 0)');
    bCtx.fillStyle = bGrad;
    bCtx.beginPath();
    bCtx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Polar ice caps
  const capTop = ctx.createLinearGradient(0, 0, 0, height * 0.13);
  capTop.addColorStop(0, '#fbf8f2');
  capTop.addColorStop(1, 'rgba(251, 248, 242, 0)');
  ctx.fillStyle = capTop;
  ctx.fillRect(0, 0, width, height * 0.13);

  const capBot = ctx.createLinearGradient(0, height * 0.85, 0, height);
  capBot.addColorStop(0, 'rgba(251, 248, 242, 0)');
  capBot.addColorStop(1, '#fbf8f2');
  ctx.fillStyle = capBot;
  ctx.fillRect(0, height * 0.85, width, height * 0.15);
  ctx.restore();

  // Tactile clay micro-speckle texture across the surface
  for (let i = 0; i < 650; i++) {
    const x = rand() * width;
    const y = rand() * height;
    const r = 0.8 + rand() * 2.2;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,250,238,0.08)' : 'rgba(22,30,54,0.06)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    bCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.09)';
    bCtx.beginPath();
    bCtx.arc(x, y, r * 1.1, 0, Math.PI * 2);
    bCtx.fill();
  }

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.ClampToEdgeWrapping;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.colorSpace = THREE.NoColorSpace;
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.ClampToEdgeWrapping;

  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.colorSpace = THREE.NoColorSpace;
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.ClampToEdgeWrapping;

  return { albedo, bump, roughness };
}

function createStarGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 250, 224, 1)');
  grad.addColorStop(0.28, 'rgba(250, 210, 130, 0.72)');
  grad.addColorStop(0.6, 'rgba(130, 214, 255, 0.18)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMoonTexture(craters: MoonCrater[]): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const w = 256;
  const h = 128;
  const rand = seededRand(8801);

  const aCanvas = document.createElement('canvas');
  aCanvas.width = w;
  aCanvas.height = h;
  const aCtx = aCanvas.getContext('2d')!;
  aCtx.fillStyle = '#efe6d8';
  aCtx.fillRect(0, 0, w, h);

  const bCanvas = document.createElement('canvas');
  bCanvas.width = w;
  bCanvas.height = h;
  const bCtx = bCanvas.getContext('2d')!;
  bCtx.fillStyle = '#a8a8a8';
  bCtx.fillRect(0, 0, w, h);

  // Soft pastel lavender-grey clay patches
  for (let i = 0; i < 45; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 8 + rand() * 20;
    const g = aCtx.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, 'rgba(196, 186, 206, 0.25)');
    g.addColorStop(1, 'rgba(239, 230, 216, 0)');
    aCtx.fillStyle = g;
    aCtx.beginPath();
    aCtx.arc(x, y, r, 0, Math.PI * 2);
    aCtx.fill();
  }

  for (const c of craters) {
    const u = 0.5 + Math.atan2(c.dir.z, c.dir.x) / (Math.PI * 2);
    const v = 0.5 - Math.asin(THREE.MathUtils.clamp(c.dir.y, -1, 1)) / Math.PI;
    const cx = u * w;
    const cy = v * h;
    const cr = c.radius * w * 0.14;

    const rim = aCtx.createRadialGradient(cx, cy, cr * 0.45, cx, cy, cr);
    rim.addColorStop(0, '#c8beb2');
    rim.addColorStop(0.75, '#b6aa9d');
    rim.addColorStop(0.92, '#faf2e6');
    rim.addColorStop(1, 'rgba(239, 230, 216, 0)');
    aCtx.fillStyle = rim;
    aCtx.beginPath();
    aCtx.arc(cx, cy, cr, 0, Math.PI * 2);
    aCtx.fill();

    const bRim = bCtx.createRadialGradient(cx, cy, cr * 0.4, cx, cy, cr);
    bRim.addColorStop(0, '#3a3a3a');
    bRim.addColorStop(0.78, '#727272');
    bRim.addColorStop(0.92, '#f0f0f0');
    bRim.addColorStop(1, 'rgba(168, 168, 168, 0)');
    bCtx.fillStyle = bRim;
    bCtx.beginPath();
    bCtx.arc(cx, cy, cr, 0, Math.PI * 2);
    bCtx.fill();
  }

  const albedo = new THREE.CanvasTexture(aCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(bCanvas);
  bump.colorSpace = THREE.NoColorSpace;
  return { albedo, bump };
}

function createExtrudedClayStarGeometry(outerR = 0.18, innerR = 0.085, depth = 0.06): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const points = 5;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.48,
    bevelSize: outerR * 0.14,
    bevelSegments: 3,
  });
  geo.center();
  return geo;
}

export function mountClayEarthBootScene(
  stage: HTMLElement,
  options: BootSceneOptions = {}
): BootSceneHandle {
  const noopHandle: BootSceneHandle = {
    dispose: () => {},
    isDragging: () => false,
    consumeDraggedClick: () => false,
  };
  if (!stage) return noopHandle;

  stage.replaceChildren();
  stage.style.position = 'absolute';
  stage.style.inset = '0';
  stage.style.width = '100%';
  stage.style.height = '100%';
  stage.style.overflow = 'hidden';
  stage.style.touchAction = 'none';
  stage.style.cursor = 'grab';

  const onReady = typeof options.onReady === 'function' ? options.onReady : null;
  const onError = typeof options.onError === 'function' ? options.onError : null;
  const onFrame = typeof options.onFrame === 'function' ? options.onFrame : null;
  const onDragStateChange =
    typeof options.onDragStateChange === 'function' ? options.onDragStateChange : null;

  const isSoftwareGl = detectSoftwareWebGL();
  const reducedMotionQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  let reducedMotion = reducedMotionQuery ? reducedMotionQuery.matches : false;

  const disposables: Array<{ dispose: () => void }> = [];
  let bootMaterials: SceneMaterialLibrary | null = null;
  let bootHorseGeometries: HorseSharedGeometries | null = null;
  let orbitHorses: OrbitHorseSpec[] = [];
  let renderer: THREE.WebGLRenderer | null = null;
  let pmremTarget: THREE.WebGLRenderTarget | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let resizeHandler: (() => void) | null = null;
  let animationFrame = 0;
  let afterDrawTimer = 0;
  let disposed = false;
  let contextLost = false;
  let readyReported = false;

  // Interactive spin & drag state
  let dragging = false;
  let pointerId = -1;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let dragDistance = 0;
  let suppressNextClick = false;
  let spin = 0.65; // Start facing Asia / Europe / Africa nicely
  let velocity = 0;
  let tiltX = 0.16;
  let targetTiltX = 0.16;

  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    onError?.(err);
    return noopHandle;
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = false;

  const canvas = renderer.domElement;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.outline = 'none';
  stage.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    36,
    Math.max(1, stage.clientWidth) / Math.max(1, stage.clientHeight),
    0.1,
    120
  );

  // Subtle studio environment reflection for glossy toy horses & golden dashed orbit
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  pmremTarget = pmrem.fromScene(envScene, 0.04);
  scene.environment = pmremTarget.texture;
  envScene.dispose();
  pmrem.dispose();

  // Warm key + cool sky/indigo fill + crisp cyan rim light
  const hemiLight = new THREE.HemisphereLight('#9dd0ff', '#2a1d4f', 1.15);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fff1d4', 2.25);
  keyLight.position.set(6, 5.5, 7);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#64dcff', 1.45);
  rimLight.position.set(-7, 2.5, -5.5);
  scene.add(rimLight);

  const warmBounce = new THREE.DirectionalLight('#ff9f8e', 0.45);
  warmBounce.position.set(2, -5, 3);
  scene.add(warmBounce);

  // Shared materials & toy horse geometries (matching the gameplay figurines)
  bootMaterials = createSceneMaterials(renderer, { skipBoardTextures: true });
  bootHorseGeometries = createHorseSharedGeometries();
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());

  // Starfield parallax layers (3 concentric shells)
  const rand = seededRand(12042026);
  const starLayers: THREE.Points[] = [];
  const starLayerSpecs = [
    { count: 180, minR: 16, maxR: 26, size: 0.14, color: '#fff8e8', opacity: 0.85 },
    { count: 140, minR: 22, maxR: 34, size: 0.2, color: '#fad282', opacity: 0.72 },
    { count: 110, minR: 28, maxR: 42, size: 0.24, color: '#a8e6ff', opacity: 0.6 },
  ];
  for (const spec of starLayerSpecs) {
    const positions = new Float32Array(spec.count * 3);
    for (let i = 0; i < spec.count; i++) {
      const u = rand() * 2 - 1;
      const theta = rand() * Math.PI * 2;
      const r = spec.minR + rand() * (spec.maxR - spec.minR);
      const sq = Math.sqrt(Math.max(0, 1 - u * u));
      positions[i * 3] = r * sq * Math.cos(theta);
      positions[i * 3 + 1] = r * u;
      positions[i * 3 + 2] = r * sq * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: spec.color,
      size: spec.size,
      transparent: true,
      opacity: spec.opacity,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const pts = new THREE.Points(geo, mat);
    scene.add(pts);
    starLayers.push(pts);
    disposables.push(geo, mat);
  }

  // Root group centered slightly higher on portrait viewports so bottom card never occludes Earth
  const worldRoot = new THREE.Group();
  scene.add(worldRoot);

  // Clay Earth assembly
  const earthTiltGroup = new THREE.Group();
  earthTiltGroup.rotation.z = THREE.MathUtils.degToRad(18.5);
  worldRoot.add(earthTiltGroup);

  const earthRadius = 1.88;
  const minViewportDim = Math.min(stage.clientWidth || 1024, stage.clientHeight || 768);
  const useCompactGlobeTex = isSoftwareGl || minViewportDim < 520;
  const earthTextures = createClayEarthTextures(
    useCompactGlobeTex ? 512 : 1024,
    useCompactGlobeTex ? 256 : 512
  );
  earthTextures.albedo.anisotropy = maxAniso;
  disposables.push(earthTextures.albedo, earthTextures.bump, earthTextures.roughness);

  const earthGeo = new THREE.SphereGeometry(earthRadius, 56, 40);
  const earthMat = new THREE.MeshPhysicalMaterial({
    map: earthTextures.albedo,
    bumpMap: earthTextures.bump,
    bumpScale: 0.055,
    roughnessMap: earthTextures.roughness,
    roughness: 0.85,
    metalness: 0.02,
    clearcoat: 0.16,
    clearcoatRoughness: 0.55,
  });
  const earthMesh = new THREE.Mesh(earthGeo, earthMat);
  earthTiltGroup.add(earthMesh);
  disposables.push(earthGeo, earthMat);

  // Multi-layer atmosphere Fresnel aura shader
  const auraGeo = new THREE.SphereGeometry(earthRadius * 1.15, 48, 32);
  const auraMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    uniforms: {
      uColorInner: { value: new THREE.Color('#6fe6ff') },
      uColorOuter: { value: new THREE.Color('#4a6cff') },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColorInner;
      uniform vec3 uColorOuter;
      uniform float uTime;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        float viewDot = dot(normalize(vNormal), normalize(vViewPos));
        float rim = pow(clamp(0.72 + viewDot, 0.0, 1.0), 2.8);
        float pulse = 0.92 + 0.08 * sin(uTime * 1.4);
        vec3 col = mix(uColorOuter, uColorInner, clamp(rim * 1.15, 0.0, 1.0));
        gl_FragColor = vec4(col, rim * 0.62 * pulse);
      }
    `,
  });
  const auraMesh = new THREE.Mesh(auraGeo, auraMat);
  worldRoot.add(auraMesh);
  disposables.push(auraGeo, auraMat);

  // Inner soft atmospheric veil hugging the globe surface
  const innerAtmoGeo = new THREE.SphereGeometry(earthRadius * 1.028, 40, 28);
  const innerAtmoMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uColor: { value: new THREE.Color('#8feaff') },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        float fresnel = pow(1.0 - max(dot(normalize(vNormal), normalize(vViewPos)), 0.0), 3.6);
        gl_FragColor = vec4(uColor, fresnel * 0.42);
      }
    `,
  });
  const innerAtmoMesh = new THREE.Mesh(innerAtmoGeo, innerAtmoMat);
  worldRoot.add(innerAtmoMesh);
  disposables.push(innerAtmoGeo, innerAtmoMat);

  // Puffy clay cloud clusters orbiting gently around Earth
  const cloudGroup = new THREE.Group();
  earthTiltGroup.add(cloudGroup);
  const cloudPuffGeo = new THREE.SphereGeometry(1, 14, 12);
  const cloudMat = new THREE.MeshStandardMaterial({
    color: '#fbf6ec',
    roughness: 0.78,
    metalness: 0.0,
  });
  disposables.push(cloudPuffGeo, cloudMat);

  const cloudMotions: CloudMotion[] = [];
  const cloudPuffEntries: Array<{
    clusterIdx: number;
    localPos: THREE.Vector3;
    scale: THREE.Vector3;
    clusterQuat: THREE.Quaternion;
  }> = [];
  const _cloudDummy = new THREE.Object3D();
  const cloudCount = 13;
  for (let i = 0; i < cloudCount; i++) {
    const lat = (rand() - 0.5) * 1.8;
    const lon = rand() * Math.PI * 2;
    const dir = new THREE.Vector3(
      Math.cos(lat) * Math.cos(lon),
      Math.sin(lat),
      Math.cos(lat) * Math.sin(lon)
    ).normalize();
    const radius = earthRadius + 0.14 + rand() * 0.09;
    _cloudDummy.position.copy(dir).multiplyScalar(radius);
    _cloudDummy.lookAt(dir.x * radius * 2, dir.y * radius * 2, dir.z * radius * 2);
    const clusterQuat = _cloudDummy.quaternion.clone();

    const puffs = 3 + (i % 3);
    for (let p = 0; p < puffs; p++) {
      const sz = (p === 0 ? 0.21 : 0.14 + rand() * 0.06) * (0.9 + rand() * 0.3);
      cloudPuffEntries.push({
        clusterIdx: i,
        localPos: new THREE.Vector3(
          (p - (puffs - 1) / 2) * 0.14 + (rand() - 0.5) * 0.05,
          (rand() - 0.5) * 0.06,
          (rand() - 0.5) * 0.1
        ),
        scale: new THREE.Vector3(sz * 1.25, sz * 0.72, sz * 1.05),
        clusterQuat,
      });
    }

    cloudMotions.push({
      group: cloudGroup,
      dir,
      radius,
      angle: lon,
      omega: 0.045 + rand() * 0.055,
      bobPhase: rand() * Math.PI * 2,
      bobAmp: 0.02 + rand() * 0.025,
      bobSpeed: 0.9 + rand() * 0.9,
    });
  }

  const cloudInstanced = new THREE.InstancedMesh(
    cloudPuffGeo,
    cloudMat,
    cloudPuffEntries.length
  );
  const updateCloudMatrices = (timeSec: number) => {
    for (let i = 0; i < cloudPuffEntries.length; i++) {
      const entry = cloudPuffEntries[i];
      const cm = cloudMotions[entry.clusterIdx];
      const curR =
        cm.radius +
        (reducedMotion ? 0 : Math.sin(timeSec * cm.bobSpeed + cm.bobPhase) * cm.bobAmp);
      _tmpVec.copy(entry.localPos).applyQuaternion(entry.clusterQuat);
      _cloudDummy.position.set(
        cm.dir.x * curR + _tmpVec.x,
        cm.dir.y * curR + _tmpVec.y,
        cm.dir.z * curR + _tmpVec.z
      );
      _cloudDummy.quaternion.copy(entry.clusterQuat);
      _cloudDummy.scale.copy(entry.scale);
      _cloudDummy.updateMatrix();
      cloudInstanced.setMatrixAt(i, _cloudDummy.matrix);
    }
    cloudInstanced.instanceMatrix.needsUpdate = true;
  };
  updateCloudMatrices(0);
  cloudInstanced.computeBoundingSphere();
  cloudGroup.add(cloudInstanced);
  disposables.push(cloudInstanced);

  // Golden dashed elliptical orbit track (batched into 1 InstancedMesh draw call)
  const orbitGroup = new THREE.Group();
  orbitGroup.rotation.x = 0.24;
  orbitGroup.rotation.z = -0.18;
  worldRoot.add(orbitGroup);

  const orbitRx = 3.16;
  const orbitRz = 2.66;
  const dashCount = 34;
  const dashGeo = new THREE.CapsuleGeometry(0.032, 0.22, 4, 8);
  const dashMat = new THREE.MeshStandardMaterial({
    color: '#fad282',
    emissive: '#d6972c',
    emissiveIntensity: 0.22,
    roughness: 0.26,
    metalness: 0.55,
  });
  const dashInstanced = new THREE.InstancedMesh(dashGeo, dashMat, dashCount);
  disposables.push(dashInstanced, dashGeo, dashMat);

  for (let i = 0; i < dashCount; i++) {
    const t = (i / dashCount) * Math.PI * 2;
    const px = Math.cos(t) * orbitRx;
    const pz = Math.sin(t) * orbitRz;
    const tx = -Math.sin(t) * orbitRx;
    const tz = Math.cos(t) * orbitRz;
    _cloudDummy.position.set(px, 0, pz);
    _cloudDummy.rotation.set(0, -Math.atan2(tz, tx), Math.PI / 2);
    _cloudDummy.scale.set(1, 1, 1);
    _cloudDummy.updateMatrix();
    dashInstanced.setMatrixAt(i, _cloudDummy.matrix);
  }
  dashInstanced.instanceMatrix.needsUpdate = true;
  dashInstanced.computeBoundingSphere();
  orbitGroup.add(dashInstanced);

  // Soft radial contact disc texture shared under every orbiting mascot
  const contactDiscCanvas = document.createElement('canvas');
  contactDiscCanvas.width = 128;
  contactDiscCanvas.height = 128;
  const cdCtx = contactDiscCanvas.getContext('2d')!;
  const cdGrad = cdCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  cdGrad.addColorStop(0, 'rgba(255, 250, 232, 0.92)');
  cdGrad.addColorStop(0.45, 'rgba(255, 232, 184, 0.45)');
  cdGrad.addColorStop(1, 'rgba(255, 210, 130, 0)');
  cdCtx.fillStyle = cdGrad;
  cdCtx.fillRect(0, 0, 128, 128);
  const contactDiscTex = new THREE.CanvasTexture(contactDiscCanvas);
  contactDiscTex.colorSpace = THREE.SRGBColorSpace;
  const contactDiscGeo = new THREE.PlaneGeometry(0.95, 0.95);
  disposables.push(contactDiscTex, contactDiscGeo);

  // Orbiting all 4 seat mascots evenly along the golden dashed ellipse.
  // Renders instant procedural toy horses on frame 0, then swaps in the real
  // zodiac GLB/procedural mascots seamlessly once loaded (also warming the cache for gameplay).
  const orbitSeats: SeatIndex[] = [0, 1, 2, 3];
  orbitHorses = orbitSeats.map((seat, idx) => {
    const baseShadowOpacity = 0.52;
    const shadowMat = new THREE.MeshBasicMaterial({
      map: contactDiscTex,
      color: SEAT_THEMES[seat].border,
      transparent: true,
      opacity: baseShadowOpacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const shadowMesh = new THREE.Mesh(contactDiscGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = 0.025;
    orbitGroup.add(shadowMesh);
    disposables.push(shadowMat);

    const handle = createToyHorse(seat, 0, bootMaterials!, bootHorseGeometries!, false);
    handle.group.rotation.order = 'YXZ';
    handle.group.scale.setScalar(0.78);
    orbitGroup.add(handle.group);

    return {
      seat,
      character: DEFAULT_SEAT_CHARACTERS[seat],
      offset: 0.42 + idx * (Math.PI / 2),
      speed: 0.36,
      scale: 0.78,
      bank: 0.16,
      bobPhase: idx * (Math.PI * 0.55),
      popProgress: 1,
      handle,
      shadowMesh,
      shadowMat,
      baseShadowOpacity,
    };
  });

  for (const spec of orbitHorses) {
    void ensureCharacterModelLoaded(spec.character)
      .then(() => {
        if (disposed || !bootMaterials || !bootHorseGeometries) return;
        if (!isCharacterModelReady(spec.character)) return;
        const upgraded = createCharacterPiece(
          spec.character,
          spec.seat,
          0,
          bootMaterials,
          bootHorseGeometries,
          false
        );
        upgraded.group.rotation.order = 'YXZ';
        upgraded.group.position.copy(spec.handle.group.position);
        upgraded.group.rotation.copy(spec.handle.group.rotation);
        const startPop = reducedMotion ? 1 : 0.25;
        upgraded.group.scale.setScalar(spec.scale * startPop);

        const previous = spec.handle;
        orbitGroup.remove(previous.group);
        previous.dispose();

        spec.handle = upgraded;
        spec.popProgress = startPop;
        orbitGroup.add(upgraded.group);
      })
      .catch(() => {
        // Keep the classic fallback horse on boot scene if mascot load fails
      });
  }

  // Cratered Clay Moon orbiting gracefully on the upper-right flank
  const moonCraters: MoonCrater[] = [
    { dir: new THREE.Vector3(0.45, 0.32, 0.83).normalize(), radius: 0.24 },
    { dir: new THREE.Vector3(-0.35, 0.55, 0.75).normalize(), radius: 0.16 },
    { dir: new THREE.Vector3(0.7, -0.25, 0.66).normalize(), radius: 0.18 },
    { dir: new THREE.Vector3(-0.62, -0.28, -0.73).normalize(), radius: 0.22 },
    { dir: new THREE.Vector3(0.15, -0.62, 0.77).normalize(), radius: 0.14 },
  ];
  const moonTextures = createMoonTexture(moonCraters);
  disposables.push(moonTextures.albedo, moonTextures.bump);

  const moonGeo = new THREE.SphereGeometry(0.44, 28, 22);
  const moonMat = new THREE.MeshStandardMaterial({
    map: moonTextures.albedo,
    bumpMap: moonTextures.bump,
    bumpScale: 0.04,
    roughness: 0.88,
    metalness: 0.02,
  });
  const moonMesh = new THREE.Mesh(moonGeo, moonMat);
  moonMesh.position.set(2.9, 1.95, -1.6);
  worldRoot.add(moonMesh);
  disposables.push(moonGeo, moonMat);

  // Extruded clay stars with warm twinkling glow sprites
  const starGlowTexture = createStarGlowTexture();
  disposables.push(starGlowTexture);
  const clayStarGeo = createExtrudedClayStarGeometry(0.18, 0.085, 0.055);
  disposables.push(clayStarGeo);

  const starPalette = ['#fad282', '#fff4d6', '#f6a89e', '#c3e8d6', '#b8d4ff'];
  const starPositions: Array<[number, number, number, number]> = [
    [-3.15, 1.8, -0.4, 1.0],
    [-2.5, -1.65, 1.1, 0.72],
    [2.65, -1.35, 1.25, 0.88],
    [3.55, 0.55, -0.9, 0.78],
    [-3.65, -0.1, -1.1, 0.84],
    [0.85, 2.55, -0.95, 0.68],
    [-1.4, 2.45, -1.25, 0.74],
    [1.85, -2.35, -0.65, 0.62],
    [-0.95, -2.4, -0.8, 0.66],
    [2.1, 2.6, 0.4, 0.6],
  ];

  const clayStars: ClayStarMotion[] = [];
  for (let i = 0; i < starPositions.length; i++) {
    const [sx, sy, sz, sScale] = starPositions[i];
    const color = starPalette[i % starPalette.length];
    const starMat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.25,
      roughness: 0.48,
      metalness: 0.08,
    });
    const mesh = new THREE.Mesh(clayStarGeo, starMat);
    mesh.position.set(sx, sy, sz);
    mesh.scale.setScalar(sScale);
    const baseRotation = rand() * Math.PI * 2;
    mesh.rotation.set(rand() * 0.4 - 0.2, rand() * 0.5 - 0.25, baseRotation);
    worldRoot.add(mesh);

    const glowMat = new THREE.SpriteMaterial({
      map: starGlowTexture,
      color,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glow = new THREE.Sprite(glowMat);
    const baseGlow = 0.68 * sScale;
    glow.scale.set(baseGlow, baseGlow, 1);
    mesh.add(glow);

    disposables.push(starMat, glowMat);
    clayStars.push({
      mesh,
      baseY: sy,
      baseRotation,
      phase: rand() * Math.PI * 2,
      glow,
      baseGlow,
      twinkleSpeed: 1.4 + rand() * 1.4,
    });
  }

  // Responsive framing so globe + orbiting horses stay balanced above the bottom boot panel
  const updateCameraFraming = () => {
    if (!renderer) return;
    const width = Math.max(1, stage.clientWidth);
    const height = Math.max(1, stage.clientHeight);
    const aspect = width / height;
    renderer.setSize(width, height, false);
    camera.aspect = aspect;
    const isPortrait = aspect < 0.85;
    const isShort = height < 560;
    const distance = isPortrait
      ? THREE.MathUtils.clamp(9.4 / Math.max(0.46, aspect * 0.92), 10.2, 15.2)
      : isShort
        ? 10.8
        : 9.6;
    camera.position.set(0, isPortrait ? 0.65 : 0.45, distance);
    worldRoot.position.y = isPortrait ? 0.72 : isShort ? 0.48 : 0.42;
    camera.lookAt(0, isPortrait ? 0.15 : 0.08, 0);
    camera.updateProjectionMatrix();
  };
  updateCameraFraming();

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(updateCameraFraming);
    resizeObserver.observe(stage);
  }
  resizeHandler = updateCameraFraming;
  window.addEventListener('resize', resizeHandler);

  // Reduced motion listener
  const onReducedMotionChange = (e: MediaQueryListEvent) => {
    reducedMotion = e.matches;
  };
  reducedMotionQuery?.addEventListener('change', onReducedMotionChange);

  // Interactive pointer drag with inertia & click suppression
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    dragging = true;
    pointerId = event.pointerId;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    dragDistance = 0;
    suppressNextClick = false;
    stage.style.cursor = 'grabbing';
    try {
      stage.setPointerCapture(event.pointerId);
    } catch {
      // ignore if capture unsupported
    }
    onDragStateChange?.(true);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!dragging || event.pointerId !== pointerId) return;
    const dx = event.clientX - lastPointerX;
    const dy = event.clientY - lastPointerY;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    dragDistance += Math.hypot(dx, dy);
    const spinDelta = dx * 0.0085;
    spin += spinDelta;
    velocity = THREE.MathUtils.clamp(spinDelta * 56, -4.5, 4.5);
    targetTiltX = THREE.MathUtils.clamp(targetTiltX + dy * 0.0045, -0.45, 0.58);
  };

  const endDrag = (event?: PointerEvent) => {
    if (!dragging) return;
    if (event && event.pointerId !== pointerId) return;
    dragging = false;
    if (dragDistance >= 7) {
      suppressNextClick = true;
    }
    stage.style.cursor = 'grab';
    if (event) {
      try {
        stage.releasePointerCapture(event.pointerId);
      } catch {
        // ignore
      }
    }
    pointerId = -1;
    onDragStateChange?.(false);
  };

  stage.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  // WebGL context loss / recovery handling
  const onContextLost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
  };
  const onContextRestored = () => {
    contextLost = false;
    updateCameraFraming();
  };
  canvas.addEventListener('webglcontextlost', onContextLost, false);
  canvas.addEventListener('webglcontextrestored', onContextRestored, false);

  // Animation loop with software WebGL pacing via fenceSync (afterDraw) + hidden-tab pause
  let lastTimeMs = performance.now();
  let elapsed = 0;
  let pageHidden = typeof document !== 'undefined' && document.hidden;

  const afterDraw = (cb: () => void) => {
    if (!renderer || disposed || pageHidden) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      afterDrawTimer = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        afterDrawTimer = window.setTimeout(poll, 6);
      } else {
        if (sync) gl.deleteSync(sync);
        afterDrawTimer = window.setTimeout(cb, 80);
      }
    };
    afterDrawTimer = window.setTimeout(poll, 6);
  };

  const renderTick = (nowMs: number) => {
    if (disposed || pageHidden) return;
    const rawDt = (nowMs - lastTimeMs) / 1000;
    lastTimeMs = nowMs;
    const dt = THREE.MathUtils.clamp(rawDt, 0.001, 0.05);
    const motionScale = reducedMotion ? 0 : 1;
    elapsed += dt * motionScale;

    const autoRotationSpeed = reducedMotion ? 0 : 0.14;
    if (!dragging) {
      spin += (velocity + autoRotationSpeed) * dt;
      velocity *= Math.exp(-3.4 * dt);
      if (Math.abs(velocity) < 0.002) velocity = 0;
    }
    tiltX = THREE.MathUtils.damp(tiltX, targetTiltX, 6.5, dt);

    earthTiltGroup.rotation.x = tiltX;
    earthMesh.rotation.y = spin;
    cloudGroup.rotation.y = spin * 1.12;

    // Update aura pulse
    auraMat.uniforms.uTime.value = elapsed;

    // Gentle instanced cloud bob
    if (!reducedMotion) {
      updateCloudMatrices(elapsed);
    }

    // Orbiting zodiac mascots along the golden dashed ellipse (local tangent space)
    for (const h of orbitHorses) {
      const a = h.offset + elapsed * h.speed;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      const nx = cosA * orbitRx;
      const nz = sinA * orbitRz;

      const phase = elapsed * 4.2 + h.bobPhase;
      const hopWave = reducedMotion ? 0 : Math.abs(Math.sin(phase));
      const gallop = hopWave * 0.2;
      const gallopVel = reducedMotion ? 0 : Math.cos(phase) * (Math.sin(phase) >= 0 ? 1 : -1);

      // Exact ellipse tangent in orbitGroup local space so tilted parent never twists heading
      const tx = -sinA * orbitRx;
      const tz = cosA * orbitRz;
      const yaw = Math.atan2(tx, tz);

      // Stronger inward bank where ellipse curvature is tighter (near ±orbitRx ends)
      const curvatureBoost = 0.78 + 0.48 * cosA * cosA;
      const inwardBank = h.bank * curvatureBoost;
      const gallopPitch = reducedMotion ? 0 : -gallopVel * 0.11;

      if (h.popProgress < 1) {
        h.popProgress = reducedMotion ? 1 : Math.min(1, h.popProgress + dt * 3.8);
      }
      const easeOut = 1 - Math.pow(1 - h.popProgress, 3);
      const popScale = easeOut + (reducedMotion ? 0 : Math.sin(easeOut * Math.PI) * 0.12);
      const stretch = reducedMotion ? 1 : 0.94 + hopWave * 0.1;
      const squashXZ = reducedMotion ? 1 : 1 / Math.sqrt(stretch);
      const s = h.scale * popScale;

      h.handle.group.position.set(nx, 0.06 + gallop, nz);
      h.handle.group.rotation.set(gallopPitch, yaw, inwardBank);
      h.handle.group.scale.set(s * squashXZ, s * stretch, s * squashXZ);
      h.handle.updateExpression(elapsed + h.bobPhase, false, false, false);

      // Tracked seat-tinted glow disc grounded on the orbit ring under each mascot
      h.shadowMesh.position.set(nx, 0.025, nz);
      const discScale = Math.max(0.66, 1 - gallop * 1.15) * popScale;
      h.shadowMesh.scale.set(discScale, discScale, 1);
      h.shadowMat.opacity = h.baseShadowOpacity * Math.max(0.45, 1 - gallop * 1.7) * easeOut;
    }

    // Cratered clay moon slow harmonic orbit
    const moonAngle = elapsed * 0.12;
    moonMesh.position.set(
      2.95 + Math.cos(moonAngle) * 0.25,
      1.92 + Math.sin(moonAngle * 1.3) * 0.16,
      -1.55 + Math.sin(moonAngle) * 0.22
    );
    moonMesh.rotation.y = spin * 0.25 + elapsed * 0.08;

    // Parallax star layers
    starLayers[0].rotation.y = elapsed * 0.012 + spin * 0.08;
    starLayers[1].rotation.y = -elapsed * 0.01 + spin * 0.05;
    starLayers[2].rotation.y = elapsed * 0.008 + spin * 0.03;

    // Twinkling extruded clay stars
    for (const s of clayStars) {
      if (!reducedMotion) {
        s.mesh.position.y = s.baseY + Math.sin(elapsed * 1.15 + s.phase) * 0.09;
        s.mesh.rotation.z = s.baseRotation + Math.sin(elapsed * 0.8 + s.phase) * 0.22;
        const twinkle = 0.72 + 0.28 * Math.sin(elapsed * s.twinkleSpeed + s.phase);
        s.glow.scale.set(s.baseGlow * twinkle, s.baseGlow * twinkle, 1);
      }
    }

    if (!contextLost && renderer) {
      renderer.render(scene, camera);
      if (!readyReported) {
        readyReported = true;
        onReady?.();
      }
    }

    onFrame?.({
      timestampMs: nowMs,
      time: elapsed,
      dt,
      spin,
      velocity,
      dragging,
      tiltX,
      starLayerRotationY: [
        starLayers[0].rotation.y,
        starLayers[1].rotation.y,
        starLayers[2].rotation.y,
      ],
      autoRotationSpeed,
      reducedMotion,
    });

    if (isSoftwareGl) {
      afterDraw(() => renderTick(performance.now()));
    } else {
      animationFrame = window.requestAnimationFrame(renderTick);
    }
  };

  const onVisibilityChange = () => {
    pageHidden = document.hidden;
    if (!pageHidden && !disposed) {
      lastTimeMs = performance.now();
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
      if (afterDrawTimer) window.clearTimeout(afterDrawTimer);
      if (isSoftwareGl) {
        afterDraw(() => renderTick(performance.now()));
      } else {
        animationFrame = window.requestAnimationFrame(renderTick);
      }
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }
  if (!pageHidden) {
    animationFrame = window.requestAnimationFrame(renderTick);
  }

  return {
    isDragging: () => dragging,
    consumeDraggedClick: () => {
      if (suppressNextClick) {
        suppressNextClick = false;
        return true;
      }
      return false;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
      if (afterDrawTimer) window.clearTimeout(afterDrawTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (resizeObserver) resizeObserver.disconnect();
      if (resizeHandler) window.removeEventListener('resize', resizeHandler);
      reducedMotionQuery?.removeEventListener('change', onReducedMotionChange);
      stage.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
      canvas.removeEventListener('webglcontextlost', onContextLost, false);
      canvas.removeEventListener('webglcontextrestored', onContextRestored, false);

      for (const h of orbitHorses) {
        h.handle.dispose();
      }
      orbitHorses = [];
      bootHorseGeometries?.dispose();
      bootHorseGeometries = null;
      bootMaterials?.dispose();
      bootMaterials = null;
      for (const d of disposables) {
        d.dispose();
      }
      pmremTarget?.dispose();
      pmremTarget = null;
      if (renderer) {
        try {
          renderer.forceContextLoss();
        } catch {
          // ignore if context was already lost
        }
        renderer.dispose();
        renderer = null;
      }
      stage.replaceChildren();
    },
  };
}
