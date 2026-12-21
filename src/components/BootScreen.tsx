import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';
import { I18N, type Lang } from '../i18n.ts';
import { soundFx } from '../utils/sound.ts';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { GameIconPicture } from './GameIconPicture.tsx';
import type { BootSceneHandle } from '../scene/clayEarthBootScene.ts';

interface BootScreenProps {
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  parallaxRef?: React.RefObject<HTMLDivElement | null>;
  onStartLeave?: () => void;
  onComplete: () => void;
}

export const BOOT_ART_AVIF_SRC = `${import.meta.env.BASE_URL}assets/boot-art-1080.avif`;
export const BOOT_ART_WEBP_SRC = `${import.meta.env.BASE_URL}assets/boot-art-1080.webp`;
export const BOOT_ART_SRC = `${import.meta.env.BASE_URL}assets/aistudio/676219257353061.6ad8e40927ef1_58b09215.jpg`;

export const BootArtBackdrop: React.FC<{
  alt: string;
  parallaxRef?: React.RefObject<HTMLDivElement | null>;
  leaving?: boolean;
}> = ({ alt, parallaxRef, leaving = false }) => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div
      className={`absolute inset-0 pointer-events-none overflow-hidden transition-opacity duration-500 ${
        leaving ? 'z-30 opacity-0' : 'z-0 opacity-100'
      }`}
      style={{
        background:
          'radial-gradient(circle at 32% 48%, #21205A 0%, #100C2E 52%, #070514 100%)',
      }}
    >
      <div
        ref={parallaxRef}
        className="w-full h-full transition-transform duration-200 ease-out"
        style={{ transform: 'perspective(1200px) rotateX(0deg) rotateY(0deg)' }}
      >
        {!imgFailed && (
          <picture className="block w-full h-full">
            <source srcSet={BOOT_ART_AVIF_SRC} type="image/avif" />
            <source srcSet={BOOT_ART_WEBP_SRC} type="image/webp" />
            <img
              src={BOOT_ART_SRC}
              alt={alt}
              decoding="async"
              fetchPriority="high"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover object-center animate-boot-drift select-none"
            />
          </picture>
        )}
      </div>
      <div className="absolute inset-0 bg-gradient-to-t from-[#080617]/80 via-[#080617]/10 to-[#080617]/30" />
    </div>
  );
};

export const BootScreen: React.FC<BootScreenProps> = ({
  lang,
  onChangeLang,
  parallaxRef: externalParallaxRef,
  onStartLeave,
  onComplete,
}) => {
  const t = I18N[lang];
  const [leaving, setLeaving] = useState(false);
  const [timedFallbackReady, setTimedFallbackReady] = useState(false);
  const [claySceneReady, setClaySceneReady] = useState(false);
  const [claySceneFailed, setClaySceneFailed] = useState(false);
  const [draggingGlobe, setDraggingGlobe] = useState(false);
  const [iconFailed, setIconFailed] = useState(false);
  const dismissedRef = useRef(false);
  const completeTimerRef = useRef<number | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const bootHandleRef = useRef<BootSceneHandle | null>(null);
  const onStartLeaveRef = useRef(onStartLeave);
  onStartLeaveRef.current = onStartLeave;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const internalParallaxRef = useRef<HTMLDivElement | null>(null);
  const parallaxRef = externalParallaxRef ?? internalParallaxRef;

  const effectiveReady = claySceneReady || timedFallbackReady;

  const dismiss = useCallback(() => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    soundFx.unlock();
    setLeaving(true);
    onStartLeaveRef.current?.();
    completeTimerRef.current = window.setTimeout(() => {
      completeTimerRef.current = null;
      onCompleteRef.current();
    }, 480);
  }, []);

  // Lazy-mount interactive Clay Earth Three.js boot scene on a dedicated stage
  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;
    let cancelled = false;

    void import('../scene/clayEarthBootScene.ts')
      .then(({ mountClayEarthBootScene }) => {
        if (cancelled || !stageRef.current) return;
        const handle = mountClayEarthBootScene(stageRef.current, {
          onReady: () => {
            if (!cancelled) setClaySceneReady(true);
          },
          onError: () => {
            if (!cancelled) setClaySceneFailed(true);
          },
          onDragStateChange: (isDragging) => {
            if (!cancelled) setDraggingGlobe(isDragging);
          },
        });
        bootHandleRef.current = handle;
      })
      .catch(() => {
        if (!cancelled) setClaySceneFailed(true);
      });

    return () => {
      cancelled = true;
      bootHandleRef.current?.dispose();
      bootHandleRef.current = null;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (completeTimerRef.current !== null) {
        window.clearTimeout(completeTimerRef.current);
      }
    };
  }, []);

  // Dwell briefly once 3D scene reports ready (paused while user drags the globe)
  useEffect(() => {
    if (draggingGlobe) return;
    if (claySceneReady) {
      const autoTimer = window.setTimeout(() => {
        dismiss();
      }, 3600);
      return () => window.clearTimeout(autoTimer);
    }

    const fallbackTimer = window.setTimeout(() => {
      setTimedFallbackReady(true);
      dismiss();
    }, 5600);

    return () => {
      window.clearTimeout(fallbackTimer);
    };
  }, [claySceneReady, draggingGlobe, dismiss]);

  // Allow Enter / Space / Escape to enter immediately without hijacking focused controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      const isEditable =
        target !== null &&
        (target.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT');
      const isInteractive =
        target !== null &&
        (tag === 'BUTTON' ||
          tag === 'A' ||
          target.getAttribute('role') === 'button' ||
          target.closest('button, a, [role="button"]') !== null);

      if (e.key === 'Escape') {
        if (isEditable) return;
        e.preventDefault();
        dismiss();
        return;
      }

      if (e.key === 'Enter' || e.key === ' ') {
        if (isEditable || isInteractive) return;
        e.preventDefault();
        dismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dismiss]);

  // Subtle compositor-only 3D tilt parallax on mouse/touch move when showing artwork fallback
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!claySceneFailed) return;
    const el = parallaxRef.current;
    if (!el) return;
    const nx = e.clientX / Math.max(1, window.innerWidth) - 0.5;
    const ny = e.clientY / Math.max(1, window.innerHeight) - 0.5;
    el.style.transform = `perspective(1200px) rotateX(${(-ny * 5).toFixed(2)}deg) rotateY(${(nx * 6).toFixed(2)}deg) translate3d(${(-nx * 14).toFixed(1)}px, ${(-ny * 10).toFixed(1)}px, 0)`;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.brandTitle}
      onPointerMove={handlePointerMove}
      onClick={() => {
        if (bootHandleRef.current?.consumeDraggedClick()) return;
        if (effectiveReady) dismiss();
      }}
      className={`absolute inset-0 z-50 flex flex-col justify-between overflow-hidden text-[#FAF0DC] transition-opacity duration-500 safe-frame ${
        leaving ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Interactive Clay Earth 3D background stage (falls back cleanly to BootArtBackdrop only on WebGL error) */}
      {claySceneFailed ? (
        <BootArtBackdrop
          alt={t.bootImageAlt}
          parallaxRef={parallaxRef}
          leaving={leaving}
        />
      ) : (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-0"
          style={{
            background:
              'radial-gradient(circle at 50% 42%, #242162 0%, #110d32 52%, #070514 100%)',
          }}
        >
          <div ref={stageRef} className="absolute inset-0" />
        </div>
      )}

      {/* Top Header: Cleanly separated from center 3D orbit */}
      <header
        className="relative z-10 flex items-center justify-between gap-2 min-w-0 pointer-events-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pointer-events-auto inline-flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-[#140F34]/88 border border-[#FAF0DC]/25 shadow-lg min-w-0 flex-1 max-w-fit">
          <Sparkles className="w-3.5 h-3.5 text-[#FAD282] shrink-0" />
          <span className="text-[11px] sm:text-xs font-bold tracking-wide text-[#FAF0DC] truncate">
            {t.brandSubtitle}
          </span>
        </div>

        <div className="pointer-events-auto">
          <LanguageSwitcher lang={lang} onChange={onChangeLang} compact />
        </div>
      </header>

      {/* Bottom Dedicated Whimsical Cosmic 3D Loading Panel (leaves center 3D scene open at 375px+) */}
      <div
        className="relative z-10 w-full max-w-md mx-auto rounded-3xl bg-[#FAF0DC]/95 border-2 border-[#321E14] shadow-2xl p-3.5 sm:p-5 [@media(max-height:500px)]:p-3 text-[#321E14] space-y-3 [@media(max-height:500px)]:space-y-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3">
          {!iconFailed && (
            <GameIconPicture
              alt={t.brandTitle}
              onAllFailed={() => setIconFailed(true)}
              className="w-11 h-11 sm:w-14 sm:h-14 [@media(max-height:500px)]:w-10 [@media(max-height:500px)]:h-10 rounded-2xl border-2 border-[#321E14] object-cover shadow-md shrink-0 bg-[#FAF0DC]"
            />
          )}
          <div className="min-w-0">
            <h1 className="font-display text-xl min-[380px]:text-2xl sm:text-3xl [@media(max-height:500px)]:text-lg font-black tracking-tight text-[#321E14] leading-tight truncate">
              {t.brandTitle}
            </h1>
            <p className="text-xs font-bold text-[#5B4435] truncate">
              {draggingGlobe
                ? t.bootAutoDismissPaused
                : effectiveReady
                  ? t.bootReady
                  : t.bootLoading}
            </p>
          </div>
        </div>

        {/* Authentic state-driven progress bar: indeterminate while loading WebGL, full when scene is ready */}
        <div
          role="progressbar"
          aria-busy={!effectiveReady}
          aria-valuetext={effectiveReady ? t.bootReady : t.bootLoading}
          className="relative h-2 w-full rounded-full bg-[#321E14]/15 overflow-hidden"
        >
          {effectiveReady ? (
            <div className="h-full w-full rounded-full bg-gradient-to-r from-[#FAD282] via-[#F15F57] to-[#C3DCCA] transition-all duration-300 ease-out" />
          ) : (
            <div className="h-full w-full rounded-full bg-gradient-to-r from-[#FAD282] via-[#F15F57] to-[#C3DCCA] animate-boot-indeterminate" />
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="text-[11px] font-medium text-[#5B4435] tracking-wide truncate">
            © 2026 diaryofagianna
          </span>

          <button
            type="button"
            onClick={dismiss}
            className="min-h-[44px] px-4 sm:px-5 py-2 rounded-2xl bg-[#F15F57] hover:bg-[#DF4E46] active:scale-[0.98] border border-[#321E14] text-[#FAF0DC] text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 sm:gap-2 shadow-md transition-transform duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#321E14]"
          >
            <span>{t.bootEnter}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
