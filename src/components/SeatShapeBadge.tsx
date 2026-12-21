import React from 'react';
import { SEAT_THEMES, type SeatIndex } from '../game/boardGeometry.ts';

interface SeatShapeBadgeProps {
  seat: SeatIndex;
  size?: number;
  className?: string;
}

/**
 * Color + shape marker so players are distinguishable without relying on color alone (PRD §5.1):
 * 0 (Red) = Circle, 1 (Green) = Square, 2 (Yellow) = Triangle, 3 (Blue) = Diamond.
 */
export const SeatShapeBadge: React.FC<SeatShapeBadgeProps> = ({
  seat,
  size = 12,
  className = '',
}) => {
  const color = SEAT_THEMES[seat].primary;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {seat === 0 && (
        <circle cx="8" cy="8" r="6" fill={color} stroke="#321E14" strokeWidth="1.5" />
      )}
      {seat === 1 && (
        <rect
          x="2.5"
          y="2.5"
          width="11"
          height="11"
          rx="2"
          fill={color}
          stroke="#321E14"
          strokeWidth="1.5"
        />
      )}
      {seat === 2 && (
        <polygon
          points="8,2 14.5,13.5 1.5,13.5"
          fill={color}
          stroke="#321E14"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      )}
      {seat === 3 && (
        <polygon
          points="8,1.5 14.5,8 8,14.5 1.5,8"
          fill={color}
          stroke="#321E14"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
};
