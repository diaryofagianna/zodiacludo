import * as THREE from 'three';
import {
  BOARD_3D_SURFACE_Y,
  SEAT_THEMES,
  getGlobalTrackIndex,
  getHorseBoardCoord,
  getTrackCoord,
  gridToWorld3D,
  type SeatIndex,
} from '../game/boardGeometry.ts';
import type { GameState, HorseZone, MoveOption } from '../game/rules.ts';
import type { CharacterId } from '../game/characters.ts';
import type { Lang } from '../i18n.ts';
import type { QualityTier } from '../perf/qualityGovernor.ts';

export type SceneMode = 'SHOWCASE' | 'PLAYING' | 'VICTORY';

export interface ThreeBoardCanvasProps {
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
  /** Lets the owner swap in a playable 2D surface instead of only covering the board. */
  onUnavailable?: (reason: 'no-webgl' | 'context-lost') => void;
  /** req-cli-006: graphics tier chosen by the player (Settings menu); stored per device. */
  qualityTier?: QualityTier;
  /** Fired when the runtime lowers the tier by itself (first-10 s probe or sustained low fps). */
  onQualityTierChange?: (tier: QualityTier) => void;
}

export interface HorseAnimTrack {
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

export const _pointer = new THREE.Vector2();
export const _raycaster = new THREE.Raycaster();
export const _targetCamPos = new THREE.Vector3();
export const _targetLookAt = new THREE.Vector3();
export const _tmpVec = new THREE.Vector3();

export function detectSoftwareWebGL(): boolean {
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

export function getHorseWorldPos(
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

export function getHorseFacingAngle(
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
