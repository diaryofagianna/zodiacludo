import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BOARD_3D_SURFACE_Y,
  BOARD_PALETTE,
  CLOCKWISE_SEATS,
  SEAT_THEMES,
  getGlobalTrackIndex,
  getHorseBoardCoord,
  getTrackCoord,
  gridToWorld3D,
  type SeatIndex,
} from '../game/boardGeometry.ts';
import type { GameState, HorseZone, MoveOption } from '../game/rules.ts';
import {
  DEFAULT_SEAT_CHARACTERS,
  type CharacterId,
} from '../game/characters.ts';
import { createSceneMaterials } from './materials.ts';
import {
  createHorseSharedGeometries,
  type HorseMeshHandle,
} from './horseModel.ts';
import {
  createCharacterPiece,
  ensureCharactersLoaded,
  isCharacterModelReady,
} from './zodiacModels.ts';
import {
  createSeatInstancer,
  disposeZodiacGlbCache,
  isZodiacGlbReady,
  type SeatInstancer,
} from './zodiacGlbModels.ts';
import { recordPerfFrame } from '../perf/devicePerf.ts';
import { createToyBoard } from './boardModel.ts';
import { create3DDice } from './diceModel.ts';
import { createTapGestureTracker } from './tapGesture.ts';
import { createCosmicVictoryDiorama } from './cosmicVictory.ts';
import { createGoatMascot } from './goatMascotModel.ts';
import { soundFx } from '../utils/sound.ts';
import { I18N, type Lang } from '../i18n.ts';

export type SceneMode = 'SHOWCASE' | 'PLAYING' | 'VICTORY';

interface ThreeBoardCanvasProps {
  lang?: Lang;
  sceneMode: SceneMode;
  gameState: GameState;
  seatCharacters?: Record<SeatIndex, CharacterId>;
  legalMoves: MoveOption[];
  canHumanAct: boolean;
  selectedHorse: { seat: SeatIndex; horseId: number } | null;
  selectedDieFilter: number | null;
  rollSignal: number;
  cameraResetSignal: number;
  cameraLocked?: boolean;
  zoomSignal?: { dir: 'in' | 'out'; seq: number } | null;
  exportImageSignal?: number;
  onRollDice: () => void;
  onSelectHorse: (seat: SeatIndex, horseId: number) => void;
  onExecuteMove: (move: MoveOption) => void;
  onAmbiguousMove?: (moves: MoveOption[]) => void;
  onSceneReady?: () => void;
}

interface HorseAnimTrack {
  lastZone: HorseZone;
  lastProgress: number;
  waypoints: THREE.Vector3[];
  segmentFrom: THREE.Vector3;
  segmentTo: THREE.Vector3;
  segmentT: number;
  segmentDuration: number;
  hopHeight: number;
  isKickReturn: boolean;
  landSquash: number;
  settledPos: THREE.Vector3;
  facingAngle: number;
}

const _pointer = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2');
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

function getHorseWorldPos(
  seat: SeatIndex,
  horseId: number,
  zone: HorseZone,
  progress: number
): THREE.Vector3 {
  const coord = getHorseBoardCoord(seat, horseId, zone, progress);
  const { x, z } = gridToWorld3D(coord.row, coord.col);
  let yBase = BOARD_3D_SURFACE_Y + 0.056;
  if (zone === 'STABLE') {
    yBase = BOARD_3D_SURFACE_Y + 0.067;
  } else if (zone === 'TRACK') {
    yBase =
      progress === 0
        ? BOARD_3D_SURFACE_Y + 0.066
        : BOARD_3D_SURFACE_Y + 0.056;
  } else if (zone === 'FINISH') {
    yBase = BOARD_3D_SURFACE_Y + 0.054;
  }
  return new THREE.Vector3(x, yBase, z);
}

function getHorseFacingAngle(
  seat: SeatIndex,
  zone: HorseZone,
  progress: number
): number {
  if (zone === 'STABLE') {
    // Symmetric squad formation facing straight from the yard center toward the board center lotus
    const origin = SEAT_THEMES[seat].yardOrigin;
    const yardCenter = gridToWorld3D(origin.row + 2.5, origin.col + 2.5);
    return Math.atan2(-yardCenter.x, -yardCenter.z);
  }
  if (zone === 'TRACK') {
    const cur = getTrackCoord(getGlobalTrackIndex(seat, progress));
    const next = getTrackCoord(getGlobalTrackIndex(seat, progress + 1));
    const p1 = gridToWorld3D(cur.row, cur.col);
    const p2 = gridToWorld3D(next.row, next.col);
    return Math.atan2(p2.x - p1.x, p2.z - p1.z);
  }
  // Facing center lotus along finish lane
  const p = getHorseWorldPos(seat, 0, 'FINISH', progress);
  return Math.atan2(-p.x, -p.z);
}

export const ThreeBoardCanvas: React.FC<ThreeBoardCanvasProps> = ({
  lang = 'vn',
  sceneMode,
  gameState,
  seatCharacters = DEFAULT_SEAT_CHARACTERS,
  legalMoves,
  canHumanAct,
  selectedHorse,
  selectedDieFilter,
  rollSignal,
  cameraResetSignal,
  cameraLocked = false,
  zoomSignal = null,
  exportImageSignal = 0,
  onRollDice,
  onSelectHorse,
  onExecuteMove,
  onAmbiguousMove,
  onSceneReady,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);
  const [contextLostUi, setContextLostUi] = useState(false);
  const onSceneReadyRef = useRef(onSceneReady);
  onSceneReadyRef.current = onSceneReady;

  // Latest props ref so the Three.js loop stays decoupled from React re-renders
  const latestRef = useRef({
    sceneMode,
    gameState,
    seatCharacters,
    legalMoves,
    canHumanAct,
    selectedHorse,
    selectedDieFilter,
    onRollDice,
    onSelectHorse,
    onExecuteMove,
    onAmbiguousMove,
  });
  latestRef.current = {
    sceneMode,
    gameState,
    seatCharacters,
    legalMoves,
    canHumanAct,
    selectedHorse,
    selectedDieFilter,
    onRollDice,
    onSelectHorse,
    onExecuteMove,
    onAmbiguousMove,
  };

  const diceTriggerRef = useRef<((vals: number[]) => void) | null>(null);
  const cameraResetFnRef = useRef<(() => void) | null>(null);
  const cameraLockFnRef = useRef<((locked: boolean) => void) | null>(null);
  const cameraZoomFnRef = useRef<((dir: 'in' | 'out') => void) | null>(null);
  const exportImageFnRef = useRef<(() => void) | null>(null);
  const rebuildTargetsRef = useRef<(() => void) | null>(null);
  const cameraLockedRef = useRef(cameraLocked);
  cameraLockedRef.current = cameraLocked;

  // Trigger 3D dice animation whenever rollSignal increments
  useEffect(() => {
    if (rollSignal > 0 && diceTriggerRef.current) {
      diceTriggerRef.current(latestRef.current.gameState.lastDice);
    }
  }, [rollSignal]);

  // Reset camera smoothly on explicit button press
  useEffect(() => {
    if (cameraResetSignal > 0 && cameraResetFnRef.current) {
      cameraResetFnRef.current();
    }
  }, [cameraResetSignal]);

  // Sync static camera rotation lock with OrbitControls
  useEffect(() => {
    cameraLockFnRef.current?.(cameraLocked);
  }, [cameraLocked]);

  // Trigger accessible button-based zoom in/out
  useEffect(() => {
    if (zoomSignal && cameraZoomFnRef.current) {
      cameraZoomFnRef.current(zoomSignal.dir);
    }
  }, [zoomSignal]);

  // Export crisp PNG snapshot of the live 3D board when requested
  useEffect(() => {
    if (exportImageSignal > 0 && exportImageFnRef.current) {
      exportImageFnRef.current();
    }
  }, [exportImageSignal]);

  // Rebuild 3D clickable destination markers & cached selectable horses whenever selection/moves/turn change
  useEffect(() => {
    rebuildTargetsRef.current?.();
  }, [
    selectedHorse,
    selectedDieFilter,
    legalMoves,
    canHumanAct,
    sceneMode,
    gameState.phase,
    gameState.currentSeat,
  ]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const initW = container.clientWidth || window.innerWidth;
    const initH = container.clientHeight || window.innerHeight;
    const isSmallViewport = Math.min(initW, initH) < 520;
    const deviceMemory =
      typeof navigator !== 'undefined'
        ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
        : undefined;
    const cpuCores =
      typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : undefined;
    const isUltraLowMem =
      !isSoftwareGl && typeof deviceMemory === 'number' && deviceMemory <= 2;
    const isLowEndMobile =
      !isSoftwareGl &&
      ((typeof deviceMemory === 'number' && deviceMemory <= 3) ||
        (isSmallViewport && typeof cpuCores === 'number' && cpuCores <= 4));

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl && !isUltraLowMem,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      onSceneReadyRef.current?.();
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    const maxPixelRatio = isSoftwareGl
      ? 1
      : isLowEndMobile
        ? 1.25
        : isSmallViewport
          ? 1.5
          : 2;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = isLowEndMobile
      ? THREE.PCFShadowMap
      : THREE.PCFSoftShadowMap;

    renderer.setSize(initW, initH);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    let contextLost = false;
    let frameId = 0;
    let disposed = false;
    let announcedReady = false;
    let pageHidden = typeof document !== 'undefined' && document.hidden;

    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      setContextLostUi(true);
    };
    const onContextRestored = () => {
      contextLost = false;
      setContextLostUi(false);
      const w = Math.max(1, Math.floor(container.clientWidth || initW));
      const h = Math.max(1, Math.floor(container.clientHeight || initH));
      camera.aspect = w / h;
      camera.fov = w / h < 0.9 ? 50 : h < 500 ? 43 : 38;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (!disposed && !pageHidden) {
        clock.getDelta();
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        tick();
      }
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    const bgTerracotta = new THREE.Color('#9E533B');
    const bgCosmic = new THREE.Color(BOARD_PALETTE.cosmicMidnight);
    const currentBg = bgTerracotta.clone();
    const sceneFog = new THREE.FogExp2(currentBg.getHex(), 0.012);
    scene.background = currentBg;
    scene.fog = sceneFog;

    // Mandatory Studio Environment Reflection on all devices
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const initAspect = initW / Math.max(1, initH);
    const camera = new THREE.PerspectiveCamera(
      initAspect < 0.9 ? 50 : initH < 500 ? 43 : 38,
      initAspect,
      0.2,
      120
    );
    camera.position.set(0, 16.5, 15.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.enableRotate = !cameraLockedRef.current;
    controls.minDistance = 9.5;
    controls.maxDistance = 56;
    controls.minPolarAngle = 0.2;
    controls.maxPolarAngle = Math.PI / 2.25;
    controls.target.set(0, 0, 1.2);
    const reducedMotionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let prefersReducedMotion = Boolean(reducedMotionQuery?.matches);
    const onReducedMotionChange = (e: MediaQueryListEvent) => {
      prefersReducedMotion = e.matches;
    };
    reducedMotionQuery?.addEventListener?.('change', onReducedMotionChange);

    // 3-Point Warm Studio Lighting Rig (calibrated for saturated toy plastics + terracotta)
    const hemiLight = new THREE.HemisphereLight(0xfff1dc, 0x54291b, 0.56);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffe5c2, 1.32);
    keyLight.position.set(7.5, 16, 9.5);
    keyLight.castShadow = !isSoftwareGl;
    if (!isSoftwareGl) {
      const shadowSize = isLowEndMobile ? 512 : 1024;
      keyLight.shadow.mapSize.set(shadowSize, shadowSize);
      keyLight.shadow.camera.near = 2;
      keyLight.shadow.camera.far = 36;
      const d = 10.5;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xd9ecff, 0.45);
    rimLight.position.set(-9, 9, -10);
    scene.add(rimLight);

    // Shared procedural materials, board, 16 horses, 2 dice, and cosmic diorama
    const mats = createSceneMaterials(renderer);
    const horseGeos = createHorseSharedGeometries();
    const boardHandle = createToyBoard(mats, !isSoftwareGl);
    const tabletopGroup = new THREE.Group();
    tabletopGroup.add(boardHandle.group);

    const diceHandle = create3DDice(mats, !isSoftwareGl);
    tabletopGroup.add(diceHandle.group);

    const horsesMap = new Map<string, HorseMeshHandle>();
    const animTracks = new Map<string, HorseAnimTrack>();
    let horseHitMeshes: THREE.Mesh[] = [];
    const activeSeatChars: Record<SeatIndex, CharacterId> = {
      ...DEFAULT_SEAT_CHARACTERS,
    };
    const builtSeatReady: Record<SeatIndex, boolean> = {
      0: false,
      1: false,
      2: false,
      3: false,
    };

    const resolveDesiredCharacters = (): Record<SeatIndex, CharacterId> => {
      const { gameState: gs, seatCharacters: propChars } = latestRef.current;
      return {
        0: gs.players[0]?.character ?? propChars[0] ?? DEFAULT_SEAT_CHARACTERS[0],
        1: gs.players[1]?.character ?? propChars[1] ?? DEFAULT_SEAT_CHARACTERS[1],
        2: gs.players[2]?.character ?? propChars[2] ?? DEFAULT_SEAT_CHARACTERS[2],
        3: gs.players[3]?.character ?? propChars[3] ?? DEFAULT_SEAT_CHARACTERS[3],
      };
    };

    const initialChars = resolveDesiredCharacters();
    CLOCKWISE_SEATS.forEach((seat) => {
      activeSeatChars[seat] = initialChars[seat];
      builtSeatReady[seat] = isCharacterModelReady(initialChars[seat]);
      for (let horseId = 0; horseId < 4; horseId++) {
        const key = `${seat}-${horseId}`;
        const handle = createCharacterPiece(
          activeSeatChars[seat],
          seat,
          horseId,
          mats,
          horseGeos,
          !isSoftwareGl
        );
        const startPos = getHorseWorldPos(seat, horseId, 'STABLE', -1);
        const startAngle = getHorseFacingAngle(seat, 'STABLE', -1);
        handle.group.position.copy(startPos);
        handle.group.rotation.y = startAngle;

        tabletopGroup.add(handle.group);
        horsesMap.set(key, handle);
        horseHitMeshes.push(handle.hitMesh);

        animTracks.set(key, {
          lastZone: 'STABLE',
          lastProgress: -1,
          waypoints: [],
          segmentFrom: startPos.clone(),
          segmentTo: startPos.clone(),
          segmentT: 1,
          segmentDuration: 0.18,
          hopHeight: 0.55,
          isKickReturn: false,
          landSquash: 0,
          settledPos: startPos.clone(),
          facingAngle: startAngle,
        });
      }
    });

    const seatInstancers = new Map<SeatIndex, SeatInstancer>();
    const rebuildSeatInstancer = (seat: SeatIndex) => {
      const existing = seatInstancers.get(seat);
      if (existing) {
        existing.dispose();
        seatInstancers.delete(seat);
      }
      const handles: HorseMeshHandle[] = [];
      for (let horseId = 0; horseId < 4; horseId++) {
        const h = horsesMap.get(`${seat}-${horseId}`);
        if (h) handles.push(h);
      }
      const instancer = createSeatInstancer(activeSeatChars[seat], seat, handles, !isSoftwareGl);
      if (instancer) {
        tabletopGroup.add(instancer.group);
        seatInstancers.set(seat, instancer);
      }
    };

    CLOCKWISE_SEATS.forEach((seat) => rebuildSeatInstancer(seat));

    scene.add(tabletopGroup);

    // Home / Showcase Stage for the Hero Sleepy Goat Mascot
    const showcaseMascotsGroup = new THREE.Group();
    const mascotPadGeo = new THREE.CylinderGeometry(0.52, 0.58, 0.16, 32);
    const spotlightHaloGeo = new THREE.CircleGeometry(0.78, 36);
    const spotlightHaloMat = new THREE.MeshBasicMaterial({
      color: '#FAD282',
      transparent: true,
      opacity: 0.34,
    });
    const sleepyGoat = createGoatMascot('sleepy', mats, horseGeos, !isSoftwareGl);

    const stageBase = new THREE.Mesh(mascotPadGeo, mats.terracottaRim);
    stageBase.position.y = -0.08;
    stageBase.receiveShadow = true;
    sleepyGoat.group.add(stageBase);

    const spotRing = new THREE.Mesh(spotlightHaloGeo, spotlightHaloMat);
    spotRing.rotation.x = -Math.PI / 2;
    spotRing.position.y = -0.155;
    sleepyGoat.group.add(spotRing);

    const stageSpot = new THREE.SpotLight('#FFF2CC', 2.4, 14, Math.PI / 5, 0.55, 1.2);
    stageSpot.position.set(0, 4.2, 1.6);
    stageSpot.target = sleepyGoat.group;
    sleepyGoat.group.add(stageSpot);
    sleepyGoat.group.rotation.y = 0.34;
    const sleepyGoatHitTargets: THREE.Object3D[] = [
      sleepyGoat.hitMesh,
      sleepyGoat.bodyGroup,
      stageBase,
    ];

    showcaseMascotsGroup.add(sleepyGoat.group);

    scene.add(showcaseMascotsGroup);

    const cosmicHandle = createCosmicVictoryDiorama(mats, horseGeos);
    cosmicHandle.setCharacters(initialChars);
    scene.add(cosmicHandle.group);

    const RETRY_DELAYS_MS = [2000, 5000, 10000];
    let charRetryTimer = 0;
    let charLoadInFlight = false;
    const charRetryCounts = new Map<CharacterId, number>();

    const applyCharacterSwaps = (desired: Record<SeatIndex, CharacterId>) => {
      let swappedAny = false;
      CLOCKWISE_SEATS.forEach((seat) => {
        const targetChar = desired[seat];
        const targetReady = isCharacterModelReady(targetChar);
        if (targetReady) {
          charRetryCounts.delete(targetChar);
        }
        if (activeSeatChars[seat] === targetChar && builtSeatReady[seat] === targetReady) {
          return;
        }
        activeSeatChars[seat] = targetChar;
        builtSeatReady[seat] = targetReady;
        swappedAny = true;
        for (let horseId = 0; horseId < 4; horseId++) {
          const key = `${seat}-${horseId}`;
          const oldHandle = horsesMap.get(key);
          const track = animTracks.get(key);
          const freshHandle = createCharacterPiece(
            targetChar,
            seat,
            horseId,
            mats,
            horseGeos,
            !isSoftwareGl
          );
          if (oldHandle) {
            freshHandle.group.position.copy(oldHandle.group.position);
            freshHandle.group.rotation.copy(oldHandle.group.rotation);
            freshHandle.group.visible = oldHandle.group.visible;
            tabletopGroup.remove(oldHandle.group);
            oldHandle.dispose();
          } else if (track) {
            freshHandle.group.position.copy(track.settledPos);
            freshHandle.group.rotation.y = track.facingAngle;
          }
          tabletopGroup.add(freshHandle.group);
          horsesMap.set(key, freshHandle);
        }
        rebuildSeatInstancer(seat);
      });

      if (swappedAny) {
        // Rebuild the raycast list from scratch so swapped-out hit meshes are dropped.
        horseHitMeshes = [];
        CLOCKWISE_SEATS.forEach((seat) => {
          for (let horseId = 0; horseId < 4; horseId++) {
            const h = horsesMap.get(`${seat}-${horseId}`);
            if (h) horseHitMeshes.push(h.hitMesh);
          }
        });
        cosmicHandle.setCharacters(desired);
      }
    };

    const scheduleMissingRetry = (missingChars: CharacterId[]) => {
      if (disposed || charRetryTimer !== 0) return;
      const retryable = missingChars.filter(
        (ch) => (charRetryCounts.get(ch) ?? 0) < RETRY_DELAYS_MS.length
      );
      if (retryable.length === 0) return;
      const maxAttempts = Math.max(...retryable.map((ch) => charRetryCounts.get(ch) ?? 0));
      const delay = RETRY_DELAYS_MS[Math.min(maxAttempts, RETRY_DELAYS_MS.length - 1)];
      charRetryTimer = window.setTimeout(() => {
        charRetryTimer = 0;
        if (!disposed) syncCharacters();
      }, delay);
    };

    const requestMissingCharacters = (missingChars: CharacterId[]) => {
      if (charLoadInFlight || missingChars.length === 0) return;
      const unique = Array.from(new Set(missingChars));
      charLoadInFlight = true;
      void ensureCharactersLoaded(unique)
        .catch((error: unknown) => {
          console.warn('[zodiac] không nạp được linh vật cho bàn cờ', error);
        })
        .finally(() => {
          charLoadInFlight = false;
          if (disposed) return;
          const desiredNow = resolveDesiredCharacters();
          applyCharacterSwaps(desiredNow);
          const stillMissing = CLOCKWISE_SEATS.map((s) => desiredNow[s]).filter(
            (ch) => !isCharacterModelReady(ch)
          );
          for (const ch of stillMissing) {
            if (unique.includes(ch)) {
              charRetryCounts.set(ch, (charRetryCounts.get(ch) ?? 0) + 1);
            }
          }
          if (stillMissing.length > 0) {
            scheduleMissingRetry(stillMissing);
          }
        });
    };

    const syncCharacters = () => {
      const desired = resolveDesiredCharacters();
      applyCharacterSwaps(desired);
      const missingChars = CLOCKWISE_SEATS.map((s) => desired[s]).filter(
        (ch) => !isCharacterModelReady(ch)
      );
      if (missingChars.length > 0) {
        requestMissingCharacters(missingChars);
      }
    };

    // Load only the character models used by the active four seats.
    syncCharacters();

    // Characters can change while the board stays mounted (home picker, SetupScreen, a new
    // match). The React effect only fires on prop changes, so the frame loop also re-checks
    // when the seatCharacters map or the players record is replaced; syncCharacters is a
    // cheap no-op when nothing changed.
    let lastSeatCharacters = latestRef.current.seatCharacters;
    let lastPlayersRef = latestRef.current.gameState.players;

    // Kick impact VFX pool (shockwave ring + bursting sparkle particles)
    const kickVfxGroup = new THREE.Group();
    tabletopGroup.add(kickVfxGroup);

    const shockwaveGeo = new THREE.RingGeometry(0.28, 0.44, 32);
    const shockwaveMat = new THREE.MeshBasicMaterial({
      color: '#FAD282',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const shockwaveMesh = new THREE.Mesh(shockwaveGeo, shockwaveMat);
    shockwaveMesh.rotation.x = -Math.PI / 2;
    shockwaveMesh.visible = false;
    kickVfxGroup.add(shockwaveMesh);

    const sparkCount = 16;
    const sparkGeo = new THREE.OctahedronGeometry(0.11, 0);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const sparkInstanced = new THREE.InstancedMesh(sparkGeo, sparkMat, sparkCount);
    sparkInstanced.visible = false;
    sparkInstanced.frustumCulled = false;
    kickVfxGroup.add(sparkInstanced);

    const sparkPalette = [
      new THREE.Color('#FAD282'),
      new THREE.Color('#F15F57'),
      new THREE.Color('#FFF8EC'),
      new THREE.Color('#49BBA4'),
    ];
    for (let i = 0; i < sparkCount; i++) {
      sparkInstanced.setColorAt(i, sparkPalette[i % sparkPalette.length]);
    }
    if (sparkInstanced.instanceColor) {
      sparkInstanced.instanceColor.needsUpdate = true;
    }

    const sparkVels = Array.from({ length: sparkCount }, (_, i) => {
      const a = (i / sparkCount) * Math.PI * 2 + (i % 2) * 0.18;
      const spd = 2.4 + (i % 4) * 0.65;
      return {
        vx: Math.cos(a) * spd,
        vy: 3.1 + (i % 3) * 0.85,
        vz: Math.sin(a) * spd,
      };
    });

    const _vfxDummy = new THREE.Object3D();
    let kickVfxAge = -1;
    const kickVfxDuration = 0.62;
    const kickVfxOrigin = new THREE.Vector3();

    const triggerKickVfx = (pos: THREE.Vector3, accentHex: string) => {
      kickVfxOrigin.copy(pos);
      kickVfxAge = 0;
      shockwaveMat.color.set(accentHex);
      shockwaveMesh.position.set(pos.x, BOARD_3D_SURFACE_Y + 0.06, pos.z);
      shockwaveMesh.visible = true;
      sparkInstanced.visible = true;
    };

    // Target destination 3D discs (created on demand when a horse is selected)
    const targetDiscGeo = new THREE.CylinderGeometry(0.46, 0.48, 0.09, 24);
    const targetDiscMat = new THREE.MeshStandardMaterial({
      color: '#FFF6C8',
      emissive: '#F3C75F',
      emissiveIntensity: 0.55,
      roughness: 0.25,
    });
    const targetKickMat = new THREE.MeshStandardMaterial({
      color: '#EF5751',
      emissive: '#EF5751',
      emissiveIntensity: 0.55,
      roughness: 0.25,
    });
    // Invisible, slightly larger colliders make destination cells easier to tap on phones.
    const targetHitGeo = new THREE.CylinderGeometry(0.54, 0.56, 0.16, 24);
    const targetHitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      colorWrite: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    let targetHitMeshes: THREE.Mesh[] = [];
    let cachedSelectableHorseIds = new Set<number>();

    const syncSelectableHorseIds = () => {
      const {
        sceneMode: mode,
        gameState: gs,
        legalMoves: moves,
        canHumanAct: canAct,
        selectedDieFilter: dieFilter,
      } = latestRef.current;

      const nextSet = new Set<number>();
      if (mode === 'PLAYING' && canAct && gs.phase === 'MOVE') {
        const filtered =
          dieFilter === null
            ? moves
            : moves.filter((m) => m.dieIndices.length === 1 && m.dieIndices[0] === dieFilter);
        for (let i = 0; i < filtered.length; i++) {
          nextSet.add(filtered[i].horseId);
        }
      }
      cachedSelectableHorseIds = nextSet;
    };

    const rebuildTargets = () => {
      syncSelectableHorseIds();

      while (boardHandle.targetGroup.children.length > 0) {
        boardHandle.targetGroup.remove(boardHandle.targetGroup.children[0]);
      }
      targetHitMeshes = [];

      const {
        sceneMode: mode,
        gameState: gs,
        legalMoves: moves,
        canHumanAct: canAct,
        selectedHorse: selHorse,
        selectedDieFilter: dieFilter,
      } = latestRef.current;

      if (mode !== 'PLAYING' || !canAct || !selHorse || selHorse.seat !== gs.currentSeat) {
        return;
      }

      const filtered =
        dieFilter === null
          ? moves
          : moves.filter((m) => m.dieIndices.length === 1 && m.dieIndices[0] === dieFilter);

      // Group all legal MoveOptions sharing the same destination so distinct die choices are preserved
      const destGroups = new Map<string, MoveOption[]>();
      filtered.forEach((move) => {
        if (move.horseId !== selHorse.horseId) return;
        const destKey = `${move.toZone}:${move.toProgress}`;
        const existing = destGroups.get(destKey);
        if (existing) {
          existing.push(move);
        } else {
          destGroups.set(destKey, [move]);
        }
      });

      destGroups.forEach((groupMoves) => {
        const primaryMove = groupMoves[0];
        const hasKick = groupMoves.some((m) => m.kicks);
        const pos = getHorseWorldPos(
          primaryMove.seat,
          primaryMove.horseId,
          primaryMove.toZone,
          primaryMove.toProgress
        );
        const disc = new THREE.Mesh(
          targetDiscGeo,
          hasKick ? targetKickMat : targetDiscMat
        );
        disc.position.set(pos.x, pos.y + 0.03, pos.z);
        disc.userData = { kind: 'target', move: primaryMove, moves: groupMoves };
        boardHandle.targetGroup.add(disc);

        const hitArea = new THREE.Mesh(targetHitGeo, targetHitMat);
        hitArea.position.set(pos.x, pos.y + 0.05, pos.z);
        hitArea.userData = { kind: 'target', move: primaryMove, moves: groupMoves };
        hitArea.frustumCulled = false;
        boardHandle.targetGroup.add(hitArea);
        targetHitMeshes.push(hitArea);
      });
    };
    rebuildTargetsRef.current = rebuildTargets;
    // Build immediately so markers and selectable highlights are ready if already mounted in PLAYING
    rebuildTargets();

    // Camera transition control
    let camTransitionActive = false;
    let prevMode: SceneMode | null = null;

    const triggerCameraReset = () => {
      camTransitionActive = true;
    };
    cameraResetFnRef.current = triggerCameraReset;

    cameraLockFnRef.current = (locked: boolean) => {
      controls.enableRotate = !locked;
    };

    cameraZoomFnRef.current = (dir: 'in' | 'out') => {
      camTransitionActive = false;
      const offset = _tmpVec.copy(camera.position).sub(controls.target);
      const currentDist = offset.length();
      if (currentDist <= 0.001) return;
      const factor = dir === 'in' ? 0.82 : 1.22;
      const nextDist = THREE.MathUtils.clamp(
        currentDist * factor,
        controls.minDistance,
        controls.maxDistance
      );
      offset.normalize().multiplyScalar(nextDist);
      camera.position.copy(controls.target).add(offset);
      controls.update();
    };

    exportImageFnRef.current = () => {
      if (contextLost || renderer.getContext().isContextLost()) return;
      try {
        controls.update();
        renderer.render(scene, camera);
        const now = new Date();
        const pad = (n: number) => String(n).padStart(2, '0');
        const filename = `zodiac-ludo-board-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.png`;
        const triggerDownload = (href: string, revoke?: () => void) => {
          const link = document.createElement('a');
          link.href = href;
          link.download = filename;
          link.rel = 'noopener';
          document.body.appendChild(link);
          link.click();
          link.remove();
          if (revoke) window.setTimeout(revoke, 1000);
        };
        const canvas = renderer.domElement;
        if (typeof canvas.toBlob === 'function') {
          canvas.toBlob((blob) => {
            if (!blob) {
              triggerDownload(canvas.toDataURL('image/png'));
              return;
            }
            const url = URL.createObjectURL(blob);
            triggerDownload(url, () => URL.revokeObjectURL(url));
          }, 'image/png');
        } else {
          triggerDownload(canvas.toDataURL('image/png'));
        }
      } catch (err) {
        console.warn('Could not export board image:', err);
      }
    };

    const onControlsStart = () => {
      camTransitionActive = false;
    };
    controls.addEventListener('start', onControlsStart);

    diceTriggerRef.current = (vals: number[]) => {
      diceHandle.triggerRoll(vals);
    };

    // Raycasting for 3D dice roll, horse hover/selection, & target disc clicks
    const tapTracker = createTapGestureTracker();
    let lastHoverTime = 0;
    let diceHovered = false;
    let hoveredHorseKey: string | null = null;
    const diceHitTargets = [diceHandle.hitMesh, ...diceHandle.diceMeshes];

    const updatePointerNdc = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      tapTracker.onPointerDown(e.pointerId, { x: e.clientX, y: e.clientY });
    };

    const onPointerCancel = (e: PointerEvent) => {
      tapTracker.onPointerCancel(e.pointerId);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!tapTracker.onPointerUp(
        e.pointerId,
        { x: e.clientX, y: e.clientY },
        e.pointerType
      )) return; // Ignore orbit drags, pinch zooms, and cancelled gestures
      const {
        sceneMode: mode,
        gameState: gs,
        canHumanAct: canAct,
        onRollDice: rollCb,
        onSelectHorse: selectCb,
        onExecuteMove: moveCb,
        onAmbiguousMove: ambiguousCb,
      } = latestRef.current;

      updatePointerNdc(e.clientX, e.clientY);
      _raycaster.setFromCamera(_pointer, camera);

      // Interactive mascots on Home (Sleepy Goat) & Victory (Nervous Goat)
      if (mode === 'SHOWCASE') {
        const goatHits = _raycaster.intersectObjects(sleepyGoatHitTargets, true);
        if (goatHits.length > 0) {
          sleepyGoat.triggerInteraction();
          soundFx.playMascotChime();
          return;
        }
      } else if (mode === 'VICTORY') {
        const nervousHitMesh = cosmicHandle.getNervousGoatHitMesh();
        const goatHits = nervousHitMesh
          ? _raycaster.intersectObject(nervousHitMesh, false)
          : [];
        if (goatHits.length > 0) {
          cosmicHandle.triggerNervousGoatInteraction();
          soundFx.playMascotChime();
          return;
        }
      }

      if (mode !== 'PLAYING' || !canAct) return;

      // Direct click on 3D Dice rolls automatically when in ROLL phase
      if (gs.phase === 'ROLL') {
        const diceHits = _raycaster.intersectObjects(diceHitTargets, false);
        if (diceHits.length > 0) {
          rollCb();
          return;
        }
      }

      if (gs.phase !== 'MOVE') return;

      // Priority 1: Target destination discs
      if (targetHitMeshes.length > 0) {
        const targetHits = _raycaster.intersectObjects(targetHitMeshes, false);
        if (targetHits.length > 0) {
          const rawMoves = targetHits[0].object.userData.moves as MoveOption[] | undefined;
          const fallbackMove = targetHits[0].object.userData.move as MoveOption | undefined;
          const hitMoves =
            rawMoves && rawMoves.length > 0
              ? rawMoves
              : fallbackMove
                ? [fallbackMove]
                : [];
          if (hitMoves.length > 1 && ambiguousCb) {
            ambiguousCb(hitMoves);
            return;
          }
          if (hitMoves.length > 0) {
            moveCb(hitMoves[0]);
            return;
          }
        }
      }

      // Priority 2: Clickable horses
      const horseHits = _raycaster.intersectObjects(horseHitMeshes, false);
      if (horseHits.length > 0) {
        const { seat, horseId } = horseHits[0].object.userData as {
          seat: SeatIndex;
          horseId: number;
        };
        selectCb(seat, horseId);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTime < 40) return;
      lastHoverTime = now;

      const {
        sceneMode: mode,
        canHumanAct: canAct,
        gameState: gs,
      } = latestRef.current;

      if (mode !== 'PLAYING') {
        diceHovered = false;
        hoveredHorseKey = null;
        updatePointerNdc(e.clientX, e.clientY);
        _raycaster.setFromCamera(_pointer, camera);
        if (mode === 'SHOWCASE') {
          const hit = _raycaster.intersectObjects(sleepyGoatHitTargets, true).length > 0;
          sleepyGoat.setHovered(hit);
          cosmicHandle.setNervousGoatHovered(false);
          renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
        } else {
          const nervousHitMesh = cosmicHandle.getNervousGoatHitMesh();
          const hit = nervousHitMesh
            ? _raycaster.intersectObject(nervousHitMesh, false).length > 0
            : false;
          cosmicHandle.setNervousGoatHovered(hit);
          sleepyGoat.setHovered(false);
          renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';
        }
        return;
      }
      sleepyGoat.setHovered(false);
      cosmicHandle.setNervousGoatHovered(false);

      updatePointerNdc(e.clientX, e.clientY);
      _raycaster.setFromCamera(_pointer, camera);

      if (canAct && gs.phase === 'ROLL') {
        const diceHits = _raycaster.intersectObjects(diceHitTargets, false);
        diceHovered = diceHits.length > 0;
        if (diceHovered) {
          hoveredHorseKey = null;
          renderer.domElement.style.cursor = 'pointer';
          return;
        }
      } else {
        diceHovered = false;
      }

      if (canAct && gs.phase === 'MOVE' && targetHitMeshes.length > 0) {
        const targetHits = _raycaster.intersectObjects(targetHitMeshes, false);
        if (targetHits.length > 0) {
          hoveredHorseKey = null;
          renderer.domElement.style.cursor = 'pointer';
          return;
        }
      }

      const horseHits = _raycaster.intersectObjects(horseHitMeshes, false);
      if (horseHits.length > 0) {
        const { seat, horseId } = horseHits[0].object.userData as {
          seat: SeatIndex;
          horseId: number;
        };
        hoveredHorseKey = `${seat}-${horseId}`;
        const movable =
          canAct &&
          gs.phase === 'MOVE' &&
          seat === gs.currentSeat &&
          cachedSelectableHorseIds.has(horseId);
        renderer.domElement.style.cursor = movable ? 'pointer' : 'grab';
      } else {
        hoveredHorseKey = null;
        renderer.domElement.style.cursor = 'grab';
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', onPointerCancel);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    // ResizeObserver for crisp responsive viewport (re-frames when orientation or aspect shifts meaningfully)
    let lastIsPortrait = initAspect < 0.9;
    let lastAspect = initAspect;
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(1, Math.floor(entry.contentRect.width));
      const h = Math.max(1, Math.floor(entry.contentRect.height));
      const aspect = w / h;
      const isPortrait = aspect < 0.9;
      camera.aspect = aspect;
      camera.fov = isPortrait ? 50 : h < 500 ? 43 : 38;
      camera.updateProjectionMatrix();
      if (!contextLost) {
        renderer.setSize(w, h);
      }
      if (isPortrait !== lastIsPortrait || Math.abs(aspect - lastAspect) > 0.14) {
        lastIsPortrait = isPortrait;
        lastAspect = aspect;
        camTransitionActive = true;
      }
    });
    resizeObserver.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Animation Loop (with mandatory software-WebGL afterDraw pacing + hidden-tab pause)
    const clock = new THREE.Clock();

    const onVisibilityChange = () => {
      pageHidden = document.hidden;
      if (!pageHidden && !disposed && !contextLost) {
        clock.getDelta();
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        tick();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    function afterDraw(cb: () => void) {
      if (disposed || contextLost) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || gl.isContextLost() || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed || contextLost || gl.isContextLost()) {
          if (sync && !gl.isContextLost()) gl.deleteSync(sync);
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function syncHorseWaypoints(gs: GameState) {
      CLOCKWISE_SEATS.forEach((seat) => {
        const active = gs.players[seat].control !== 'off';
        gs.horses[seat].forEach((horse) => {
          const key = `${seat}-${horse.id}`;
          const handle = horsesMap.get(key);
          const track = animTracks.get(key);
          if (!handle || !track) return;

          handle.group.visible = active;
          if (!active) return;

          if (
            track.lastZone !== horse.zone ||
            track.lastProgress !== horse.progress
          ) {
            const stepsQueue: THREE.Vector3[] = [];
            let isKickReturn = false;

            if (track.lastZone === 'TRACK' && horse.zone === 'STABLE') {
              // Kicked back to stable! Trigger collision shockwave & sparkles at track cell
              isKickReturn = true;
              triggerKickVfx(handle.group.position, SEAT_THEMES[seat].primary);
              stepsQueue.push(
                getHorseWorldPos(seat, horse.id, 'STABLE', -1)
              );
            } else if (
              track.lastZone === 'TRACK' &&
              horse.zone === 'TRACK' &&
              horse.progress > track.lastProgress
            ) {
              // Step cell-by-cell along the track
              for (let p = track.lastProgress + 1; p <= horse.progress; p++) {
                stepsQueue.push(getHorseWorldPos(seat, horse.id, 'TRACK', p));
              }
            } else if (
              track.lastZone === 'TRACK' &&
              horse.zone === 'FINISH'
            ) {
              for (let slot = 1; slot <= horse.progress; slot++) {
                stepsQueue.push(getHorseWorldPos(seat, horse.id, 'FINISH', slot));
              }
            } else if (
              track.lastZone === 'FINISH' &&
              horse.zone === 'FINISH' &&
              horse.progress > track.lastProgress
            ) {
              // Step slot-by-slot along the finish lane
              for (let slot = track.lastProgress + 1; slot <= horse.progress; slot++) {
                stepsQueue.push(getHorseWorldPos(seat, horse.id, 'FINISH', slot));
              }
            } else {
              stepsQueue.push(
                getHorseWorldPos(seat, horse.id, horse.zone, horse.progress)
              );
            }

            track.waypoints = stepsQueue;
            track.isKickReturn = isKickReturn;
            if (track.segmentT >= 1 && track.waypoints.length > 0) {
              const nextWp = track.waypoints.shift()!;
              track.segmentFrom.copy(handle.group.position);
              track.segmentTo.copy(nextWp);
              track.segmentT = 0;
              track.segmentDuration = isKickReturn ? 0.56 : 0.14;
              track.hopHeight = isKickReturn ? 2.65 : 0.52;
            }

            track.lastZone = horse.zone;
            track.lastProgress = horse.progress;
            track.settledPos.copy(
              getHorseWorldPos(seat, horse.id, horse.zone, horse.progress)
            );
            track.facingAngle = getHorseFacingAngle(seat, horse.zone, horse.progress);
          }
        });
      });
    }

    function tick() {
      if (disposed || pageHidden || contextLost) return;
      const rawDt = clock.getDelta();
      const dt = Math.min(rawDt, 0.05);
      const elapsed = clock.elapsedTime;

      const {
        sceneMode: mode,
        gameState: gs,
        canHumanAct: canAct,
        selectedHorse: selHorse,
      } = latestRef.current;

      if (prevMode !== mode) {
        camTransitionActive = true;
        prevMode = mode;
      }

      // Characters can change while the board is mounted (home picker, SetupScreen, a new
      // match). The React effect only runs on prop changes, so also re-check here when the
      // player list object changes; syncCharacters itself is a cheap no-op when unchanged.
      if (
        latestRef.current.seatCharacters !== lastSeatCharacters ||
        gs.players !== lastPlayersRef
      ) {
        lastSeatCharacters = latestRef.current.seatCharacters;
        lastPlayersRef = gs.players;
        syncCharacters();
      }

      // Toggle tabletop vs showcase vs cosmic victory diorama visibility
      const isVictory = mode === 'VICTORY';
      const isShowcase = mode === 'SHOWCASE';
      tabletopGroup.visible = !isVictory;
      showcaseMascotsGroup.visible = isShowcase;
      cosmicHandle.group.visible = isVictory;

      // Position the Hero Sleepy Goat mascot in the Home showcase
      if (isShowcase) {
        const aspect = camera.aspect || 1;
        const isPortrait = aspect < 0.9;
        sleepyGoat.group.position.set(isPortrait ? 0 : -9.1, 0.16, isPortrait ? 9.0 : 6.4);
        const mScale = isPortrait ? 1.5 : 1.78;
        sleepyGoat.group.scale.setScalar(mScale);
        spotlightHaloMat.opacity = 0.28 + Math.sin(elapsed * 2.2) * 0.08;
        sleepyGoat.update(elapsed, dt);

      }

      // Smooth sky/fog transition
      scene.background = currentBg;
      scene.fog = sceneFog;
      renderer.setClearColor(currentBg, 1);
      const desiredBg = isVictory ? bgCosmic : bgTerracotta;
      currentBg.lerp(desiredBg, 1 - Math.exp(-5 * dt));
      sceneFog.color.copy(currentBg);
      sceneFog.density = isVictory ? 0.008 : 0.014;

      const aspect = camera.aspect || 1;
      const isPortrait = aspect < 0.9;
      const portraitScale = isPortrait
        ? Math.min(1.42, 0.88 / Math.max(0.42, aspect))
        : 1;

      if (isVictory) {
        cosmicHandle.update(elapsed, dt, gs.winner);
        if (camTransitionActive) {
          _targetCamPos.set(0, isPortrait ? 2.5 : 2.2, 11.2 * portraitScale);
          _targetLookAt.set(0, isPortrait ? -0.65 : 0.2, 0);
          camera.position.lerp(_targetCamPos, 1 - Math.exp(-4.5 * dt));
          controls.target.lerp(_targetLookAt, 1 - Math.exp(-4.5 * dt));
          if (camera.position.distanceTo(_targetCamPos) < 0.08) {
            camTransitionActive = false;
          }
        }
      } else {
        // Gentle turntable spin in showcase (Home/Mode/Lobby), disabled for reduced motion
        if (mode === 'SHOWCASE' && !prefersReducedMotion) {
          tabletopGroup.rotation.y += dt * 0.14;
        } else {
          tabletopGroup.rotation.y = THREE.MathUtils.damp(
            tabletopGroup.rotation.y,
            0,
            prefersReducedMotion ? 40 : 8,
            dt
          );
        }

        if (camTransitionActive) {
          if (mode === 'SHOWCASE') {
            _targetCamPos.set(
              0,
              isPortrait ? 27.0 * portraitScale : 16.6,
              isPortrait ? 21.0 * portraitScale : 19.2
            );
            _targetLookAt.set(0, -0.15, isPortrait ? 2.6 : 1.4);
          } else {
            _targetCamPos.set(
              0,
              isPortrait ? 26.0 * portraitScale : 19.2,
              isPortrait ? 18.5 * portraitScale : 14.6
            );
            _targetLookAt.set(0, 0.0, 0.45);
          }
          const camAlpha =
            isSoftwareGl || prefersReducedMotion ? 1 : 1 - Math.exp(-6 * dt);
          camera.position.lerp(_targetCamPos, camAlpha);
          controls.target.lerp(_targetLookAt, camAlpha);
          if (camera.position.distanceTo(_targetCamPos) < 0.08) {
            camTransitionActive = false;
          }
        }

        // Sync horse waypoints & highlight states
        syncHorseWaypoints(gs);

        const canSelectCurrentSeat =
          mode === 'PLAYING' && canAct && gs.phase === 'MOVE';

        CLOCKWISE_SEATS.forEach((seat) => {
          for (let horseId = 0; horseId < 4; horseId++) {
            const key = `${seat}-${horseId}`;
            const handle = horsesMap.get(key);
            const track = animTracks.get(key);
            if (!handle || !track || !handle.group.visible) continue;

            // Advance hop segment
            if (track.segmentT < 1) {
              track.segmentT = Math.min(1, track.segmentT + dt / track.segmentDuration);
              const t = track.segmentT;
              _tmpVec.lerpVectors(track.segmentFrom, track.segmentTo, t);
              const arcY = Math.sin(t * Math.PI) * track.hopHeight;
              handle.group.position.set(_tmpVec.x, _tmpVec.y + arcY, _tmpVec.z);

              // Dramatic kick spin & shrink vs forward facing
              if (track.isKickReturn) {
                handle.bodyGroup.rotation.y += dt * 15.0;
                const shrink = 1 - Math.sin(t * Math.PI) * 0.46;
                handle.bodyGroup.scale.setScalar(shrink);
              } else {
                const dx = track.segmentTo.x - track.segmentFrom.x;
                const dz = track.segmentTo.z - track.segmentFrom.z;
                if (dx * dx + dz * dz > 0.0001) {
                  const moveAngle = Math.atan2(dx, dz);
                  handle.group.rotation.y = moveAngle;
                }
                const stretch = Math.sin(t * Math.PI) * 0.12;
                handle.bodyGroup.scale.set(1 - stretch * 0.45, 1 + stretch, 1 - stretch * 0.45);
              }

              if (track.segmentT >= 1) {
                if (track.waypoints.length > 0) {
                  const nextWp = track.waypoints.shift()!;
                  track.segmentFrom.copy(track.segmentTo);
                  track.segmentTo.copy(nextWp);
                  track.segmentT = 0;
                  track.segmentDuration = 0.13;
                  track.hopHeight = 0.48;
                } else {
                  track.isKickReturn = false;
                  track.landSquash = 1.0;
                  handle.bodyGroup.rotation.y = 0;
                }
              }
            } else {
              handle.group.position.copy(track.settledPos);
              handle.bodyGroup.rotation.y = THREE.MathUtils.damp(
                handle.bodyGroup.rotation.y,
                0,
                14,
                dt
              );
              handle.group.rotation.y = THREE.MathUtils.damp(
                handle.group.rotation.y,
                track.facingAngle,
                10,
                dt
              );
              if (track.landSquash > 0.005) {
                track.landSquash = THREE.MathUtils.damp(track.landSquash, 0, 12, dt);
                const sq = Math.sin(track.landSquash * Math.PI) * 0.18;
                handle.bodyGroup.scale.set(1 + sq * 0.7, 1 - sq, 1 + sq * 0.7);
              } else {
                handle.bodyGroup.scale.set(1, 1, 1);
              }
            }

            // Highlight & expressive idle animation (blinks, eye glances, personality, hover/select)
            const isSelectable =
              canSelectCurrentSeat &&
              seat === gs.currentSeat &&
              cachedSelectableHorseIds.has(horseId);
            const isSelected =
              selHorse?.seat === seat && selHorse?.horseId === horseId;
            const isHovered = hoveredHorseKey === key;

            handle.setHighlighted(isSelectable, isSelected, isHovered);
            handle.updateExpression(elapsed, isSelectable, isSelected, isHovered);

            const idleBob = Math.sin(elapsed * 2.4 + seat * 1.1 + horseId * 0.7) * 0.02;
            const selectLift = isSelected
              ? 0.24
              : isSelectable
                ? 0.09 + Math.abs(Math.sin(elapsed * 4.6 + horseId)) * 0.11
                : isHovered
                  ? 0.08
                  : 0;
            handle.bodyGroup.position.y = THREE.MathUtils.damp(
              handle.bodyGroup.position.y,
              idleBob + selectLift,
              14,
              dt
            );
          }
        });

        // Update target disc gentle bob
        boardHandle.targetGroup.children.forEach((child, idx) => {
          child.position.y =
            BOARD_3D_SURFACE_Y + 0.09 + Math.sin(elapsed * 4.5 + idx) * 0.03;
        });

        // Update kick impact VFX (shockwave ring + sparkle burst)
        if (kickVfxAge >= 0) {
          kickVfxAge += dt;
          const vt = Math.min(1, kickVfxAge / kickVfxDuration);
          const easeOut = 1 - Math.pow(1 - vt, 3);
          shockwaveMesh.scale.setScalar(0.6 + easeOut * 3.4);
          shockwaveMat.opacity = (1 - vt) * 0.9;

          sparkMat.opacity = 1 - vt;
          sparkVels.forEach((sv, idx) => {
            const sx = kickVfxOrigin.x + sv.vx * kickVfxAge;
            const sy =
              kickVfxOrigin.y +
              0.35 +
              sv.vy * kickVfxAge -
              4.6 * kickVfxAge * kickVfxAge;
            const sz = kickVfxOrigin.z + sv.vz * kickVfxAge;
            _vfxDummy.position.set(sx, Math.max(BOARD_3D_SURFACE_Y + 0.05, sy), sz);
            _vfxDummy.rotation.set(elapsed * 8 + idx, elapsed * 6, idx);
            _vfxDummy.scale.setScalar(Math.max(0.05, 1 - vt * 0.85));
            _vfxDummy.updateMatrix();
            sparkInstanced.setMatrixAt(idx, _vfxDummy.matrix);
          });
          sparkInstanced.instanceMatrix.needsUpdate = true;

          if (vt >= 1) {
            kickVfxAge = -1;
            shockwaveMesh.visible = false;
            sparkInstanced.visible = false;
          }
        }

        // Update 3D dice animation + inviting click-to-roll pulse
        const canRollNow = mode === 'PLAYING' && canAct && gs.phase === 'ROLL';
        diceHandle.update(
          dt,
          gs.diceMode === 'one' ? 1 : 2,
          canRollNow,
          diceHovered,
          elapsed,
          () => soundFx.playDiceLand()
        );
      }

      controls.update();
      seatInstancers.forEach((instancer) => instancer.sync());
      if (renderer.getContext().isContextLost()) {
        contextLost = true;
        setContextLostUi(true);
        return;
      }
      renderer.render(scene, camera);
      // On-device perf harness (exempt-002): inert unless `?perf=1` is present.
      let glbReadyPieces = 0;
      for (const seat of [0, 1, 2, 3] as SeatIndex[]) {
        if (isZodiacGlbReady(activeSeatChars[seat])) glbReadyPieces += 1;
      }
      recordPerfFrame(renderer, {
        playing: mode === 'PLAYING',
        seats: 4,
        glbReadyPieces,
      });
      if (!announcedReady) {
        announcedReady = true;
        onSceneReadyRef.current?.();
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      clearTimeout(charRetryTimer);
      charRetryTimer = 0;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      reducedMotionQuery?.removeEventListener?.('change', onReducedMotionChange);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerCancel);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }

      seatInstancers.forEach((instancer) => instancer.dispose());
      seatInstancers.clear();
      horsesMap.forEach((h) => h.dispose());
      sleepyGoat.dispose();
      mascotPadGeo.dispose();
      spotlightHaloGeo.dispose();
      spotlightHaloMat.dispose();
      stageSpot.dispose();
      horseGeos.dispose();
      boardHandle.dispose();
      diceHandle.dispose();
      cosmicHandle.dispose();
      mats.dispose();
      targetDiscGeo.dispose();
      targetDiscMat.dispose();
      targetKickMat.dispose();
      targetHitGeo.dispose();
      targetHitMat.dispose();
      shockwaveGeo.dispose();
      shockwaveMat.dispose();
      sparkInstanced.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
      envTex.dispose();
      disposeZodiacGlbCache();
      try {
        renderer.forceContextLoss();
      } catch {
        // ignore if context was already lost
      }
      renderer.dispose();
    };
  }, []);

  if (webglError) {
    const t = I18N[lang];
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#AA6048] text-[#FFF8EC] p-6 text-center">
        <div className="max-w-sm rounded-3xl bg-[#7C3E2B] border border-[#F3C75F] p-6">
          <h2 className="font-display text-xl font-bold">
            {t.webglErrorTitle}
          </h2>
          <p className="mt-2 text-sm opacity-90">
            {t.webglErrorDesc}
          </p>
        </div>
      </div>
    );
  }

  const t = I18N[lang];
  return (
    <div className="relative w-full h-full">
      <div
        ref={mountRef}
        data-testid="three-board-canvas"
        className="w-full h-full touch-none select-none"
      />
      {contextLostUi && (
        <div
          role="alert"
          className="absolute inset-0 z-10 flex items-center justify-center bg-[#AA6048] text-[#FFF8EC] p-6 text-center"
        >
          <div className="max-w-sm rounded-3xl bg-[#7C3E2B] border border-[#F3C75F] p-6">
            <h2 className="font-display text-xl font-bold">
              {t.webglErrorTitle}
            </h2>
            <p className="mt-2 text-sm opacity-90">
              {t.webglErrorDesc}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default ThreeBoardCanvas;
