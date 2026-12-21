import React, { useEffect, useState } from 'react';
import { SEAT_THEMES, type SeatIndex } from '../game/boardGeometry.ts';
import { DEFAULT_SEAT_CHARACTERS, type CharacterId } from '../game/characters.ts';
import {
  getCachedAvatar3D,
  loadCharacterAvatar3D,
} from '../scene/avatarSnapshotClient.ts';

import { I18N, type Lang } from '../i18n.ts';

interface HorsePieceProps {
  seat: SeatIndex;
  horseId: number;
  character?: CharacterId;
  size?: number | 'fluid';
  selectable?: boolean;
  selected?: boolean;
  justMoved?: boolean;
  facingLeft?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
  lang?: Lang;
}

export const HorsePiece: React.FC<HorsePieceProps> = ({
  seat,
  horseId,
  character,
  size = 40,
  selectable = false,
  selected = false,
  justMoved = false,
  facingLeft = false,
  onClick,
  ariaLabel,
  lang = 'vn',
}) => {
  const theme = SEAT_THEMES[seat];
  const t = I18N[lang];
  const gradId = `horse-grad-${seat}-${horseId}`;
  const shineId = `horse-shine-${seat}-${horseId}`;
  const isFluid = size === 'fluid';
  const resolvedCharacter = character ?? DEFAULT_SEAT_CHARACTERS[seat];
  const [avatar3dUrl, setAvatar3dUrl] = useState<string | null>(() =>
    getCachedAvatar3D(seat, resolvedCharacter)
  );

  useEffect(() => {
    const cached = getCachedAvatar3D(seat, resolvedCharacter);
    if (cached) {
      setAvatar3dUrl(cached);
      return;
    }
    setAvatar3dUrl(null);
    let cancelled = false;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const triggerLoad = () => {
      void loadCharacterAvatar3D(seat, resolvedCharacter)
        .then((url) => {
          if (!cancelled && url) {
            setAvatar3dUrl(url);
          }
        })
        .catch(() => {
          // Keep 2D SVG fallback if snapshot loading fails
        });
    };

    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(triggerLoad, { timeout: 1400 });
      return () => {
        cancelled = true;
        win.cancelIdleCallback?.(idleId);
      };
    }

    const timerId = window.setTimeout(triggerLoad, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [seat, resolvedCharacter]);

  const content = (
    <div
      className={`relative flex items-center justify-center select-none ${
        isFluid ? 'w-full h-full' : ''
      } ${justMoved ? 'animate-horse-hop' : selectable ? 'animate-horse-selectable' : ''}`}
      style={isFluid ? undefined : { width: size, height: size }}
    >
      {selectable && (
        <span
          aria-hidden="true"
          className="animate-soft-ring absolute inset-[-4px] rounded-full border-2"
          style={{
            borderColor: selected ? '#2A1812' : '#FFF7E0',
            backgroundColor: selected ? 'rgba(255, 215, 110, 0.35)' : 'rgba(255, 255, 255, 0.15)',
          }}
        />
      )}

      {selected && (
        <span
          aria-hidden="true"
          className="absolute inset-[-3px] rounded-full border-2 border-[#FFF8E7] shadow-md"
        />
      )}

      {avatar3dUrl ? (
        <img
          src={avatar3dUrl}
          alt={
            ariaLabel ??
            t.pieceAria(t.characterNames[resolvedCharacter], t.seatNames[seat], horseId + 1)
          }
          draggable={false}
          className={`w-full h-full object-contain drop-shadow-[0_3px_4px_rgba(17,23,44,0.3)] transition-transform duration-150 ${
            facingLeft ? '-scale-x-100' : ''
          } ${selectable ? 'hover:scale-110' : ''}`}
        />
      ) : (
        <svg
          viewBox="0 0 64 72"
          width={isFluid ? '100%' : size}
          height={isFluid ? '112%' : size * 1.12}
          className={`drop-shadow-[0_3px_4px_rgba(32,14,8,0.42)] transition-transform duration-150 ${
            facingLeft ? '-scale-x-100' : ''
          } ${selectable ? 'hover:scale-110' : ''}`}
        >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={theme.primary} />
            <stop offset="58%" stopColor={theme.primary} />
            <stop offset="100%" stopColor={theme.dark} />
          </linearGradient>
          <linearGradient id={shineId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Ground shadow */}
        <ellipse cx="32" cy="66" rx="20" ry="4.5" fill="#1F0E08" opacity="0.28" />

        {/* Turned chess pawn pedestal base */}
        <ellipse cx="32" cy="61.5" rx="18.5" ry="5.5" fill={theme.dark} stroke="#FFF7EA" strokeWidth="1.8" />
        <ellipse cx="32" cy="57.5" rx="15.5" ry="4.5" fill={theme.primary} stroke="#FFF7EA" strokeWidth="1.3" />

        {/* Flowing wavy mane */}
        <path
          d="M22 18 C14 19, 13 28, 18 32 C12 34, 13 42, 19 45 C15 48, 17 53, 22 54 L26 22 Z"
          fill={theme.dark}
          stroke="#FFF7EA"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />

        {/* Cute chubby horse body & arched neck */}
        <path
          d="M21 56 C20 42, 21 26, 26 17 C29 12, 37 11, 42 15 C46 18, 49 23, 52 26 C55 28.5, 55 34, 50 36 C46 37.5, 42 36, 40 34.5 C40 41, 43 49, 44 56 Z"
          fill={`url(#${gradId})`}
          stroke="#FFF7EA"
          strokeWidth="2"
          strokeLinejoin="round"
        />

        {/* Glossy lacquer highlight */}
        <path
          d="M28 19 C31 15, 36 15, 40 18 C36 19, 32 24, 30 34 C28 31, 27 24, 28 19 Z"
          fill={`url(#${shineId})`}
        />

        {/* Cute perky ears */}
        <path
          d="M27 15 L25 6 L33 12 Z"
          fill={theme.primary}
          stroke="#FFF7EA"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path
          d="M34 14 L35 5.5 L40 13 Z"
          fill={theme.dark}
          stroke="#FFF7EA"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />

        {/* Braided gold silk collar / bridle */}
        <path
          d="M23 44 Q33 47 42 44"
          fill="none"
          stroke="#F7D57A"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <circle cx="38" cy="46" r="2.6" fill="#FDE6A4" stroke="#A85E08" strokeWidth="1" />

        {/* Big adorable expressive eye */}
        <circle cx="39.5" cy="23.5" r="5" fill="#FFFFFF" stroke="#2A1812" strokeWidth="1.4" />
        <circle cx="40.6" cy="23.5" r="2.7" fill="#2A1812" />
        <circle cx="41.7" cy="22.3" r="1.1" fill="#FFFFFF" />

        {/* Rosy cheek & cute nostril/smile */}
        <ellipse cx="36.5" cy="29.5" rx="2.7" ry="1.6" fill="#FF8C8C" opacity="0.65" />
        <circle cx="49.5" cy="29.5" r="1.3" fill="#2A1812" opacity="0.7" />
        <path
          d="M46 33.5 Q49.5 35.5 52 33"
          fill="none"
          stroke="#2A1812"
          strokeWidth="1.4"
          strokeLinecap="round"
        />

        {/* Subtle horse number badge on pedestal */}
        <circle cx="32" cy="59.5" r="5.5" fill="#FFFDF9" opacity="0.92" />
        <text
          x="32"
          y="62.2"
          textAnchor="middle"
          fontSize="7.5"
          fontWeight="800"
          fill={theme.dark}
          fontFamily="JetBrains Mono, monospace"
        >
          {horseId + 1}
        </text>
        </svg>
      )}
    </div>
  );

  if (!onClick) {
    return content;
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!selectable}
      aria-label={
        ariaLabel ??
        t.pieceAria(t.characterNames[resolvedCharacter], t.seatNames[seat], horseId + 1)
      }
      className={`group relative flex items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2A1812] ${
        selectable ? 'cursor-pointer' : 'cursor-default'
      }`}
    >
      {content}
    </button>
  );
};
