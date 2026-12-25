import React, { useEffect, useRef, useState } from 'react';
import { DEFAULT_SEAT_CHARACTERS } from '../game/characters.ts';
import { I18N } from '../i18n.ts';
import type { ThreeBoardCanvasProps } from './threeBoardCanvasSupport.ts';
import type { QualityChangeSource, QualityTier } from '../perf/qualityGovernor.ts';
import {
  mountThreeBoardScene,
  type ThreeBoardLatestProps,
} from './threeBoardRuntime.ts';

export type { SceneMode } from './threeBoardCanvasSupport.ts';
export type { ThreeBoardCanvasProps } from './threeBoardCanvasSupport.ts';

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
  onUnavailable,
  qualityTier = 'high',
  onQualityTierChange,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);
  const [contextLostUi, setContextLostUi] = useState(false);
  const [qualityNotice, setQualityNotice] = useState<QualityTier | null>(null);
  const onSceneReadyRef = useRef<(() => void) | undefined>(onSceneReady);
  onSceneReadyRef.current = onSceneReady;
  const onUnavailableRef = useRef(onUnavailable);
  onUnavailableRef.current = onUnavailable;
  const onQualityTierChangeRef = useRef(onQualityTierChange);
  onQualityTierChangeRef.current = onQualityTierChange;
  const qualityTierRef = useRef<QualityTier>(qualityTier);
  qualityTierRef.current = qualityTier;
  const qualitySelectFnRef = useRef<((tier: QualityTier) => void) | null>(null);
  // The runtime reports automatic changes (first-10 s probe, sustained low fps); the player is
  // told whenever quality was lowered without asking.
  const qualityEventRef = useRef<(tier: QualityTier, source: QualityChangeSource) => void>(() => {});
  qualityEventRef.current = (tier) => {
    onQualityTierChangeRef.current?.(tier);
    if (tier !== 'high') setQualityNotice(tier);
  };

  // Player's pick in the Settings menu: push it to the live scene. The first run only records
  // the mount value (the runtime already started from the stored tier).
  const qualitySyncedRef = useRef(false);
  useEffect(() => {
    if (!qualitySyncedRef.current) {
      qualitySyncedRef.current = true;
      return;
    }
    qualitySelectFnRef.current?.(qualityTier);
  }, [qualityTier]);

  useEffect(() => {
    if (!qualityNotice) return;
    const timer = window.setTimeout(() => setQualityNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [qualityNotice]);

  useEffect(() => {
    if (webglError) onUnavailableRef.current?.('no-webgl');
  }, [webglError]);

  useEffect(() => {
    if (contextLostUi) onUnavailableRef.current?.('context-lost');
  }, [contextLostUi]);

  // Latest props ref so the Three.js loop stays decoupled from React re-renders
  const latestRef = useRef<ThreeBoardLatestProps>({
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
    return mountThreeBoardScene({
      container,
      latestRef,
      onSceneReadyRef,
      cameraLockedRef,
      diceTriggerRef,
      cameraResetFnRef,
      cameraLockFnRef,
      cameraZoomFnRef,
      exportImageFnRef,
      rebuildTargetsRef,
      qualityTierRef,
      qualitySelectFnRef,
      onQualityChangeRef: qualityEventRef,
      setWebglError,
      setContextLostUi,
    });
  }, []);

  if (webglError) {
    const t = I18N[lang];
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#8F4A36] text-[#FFF8EC] p-6 text-center">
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
      {qualityNotice && (
        <div
          role="status"
          aria-live="polite"
          data-testid="quality-notice"
          className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2 max-w-[calc(100vw-1.5rem)] rounded-2xl border-2 border-[#F3C75F] bg-[#321E14] px-3.5 py-2 text-center text-xs sm:text-sm font-bold text-[#FAF0DC] shadow-xl"
        >
          {t.qualityDegradedNotice}
        </div>
      )}
      {contextLostUi && (
        <div
          role="alert"
          className="absolute inset-0 z-10 flex items-center justify-center bg-[#8F4A36] text-[#FFF8EC] p-6 text-center"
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
