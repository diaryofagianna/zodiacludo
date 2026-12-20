import React from 'react';

interface DieFaceProps {
  value: number;
  rolling?: boolean;
  used?: boolean;
  active?: boolean;
  compact?: boolean;
  onClick?: () => void;
  label?: string;
}

const PIP_POSITIONS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
  ],
};

export const DieFace: React.FC<DieFaceProps> = ({
  value,
  rolling = false,
  used = false,
  active = false,
  compact = false,
  onClick,
  label,
}) => {
  const safeVal = Math.max(1, Math.min(6, value));
  const pips = PIP_POSITIONS[safeVal] ?? PIP_POSITIONS[1];

  const boxSizeClass = compact
    ? 'w-10 h-10 sm:w-11 sm:h-11 rounded-xl shadow-[0_3px_0_#C9B499]'
    : 'w-14 h-14 rounded-2xl shadow-[0_5px_0_#C9B499]';
  const svgSizeClass = compact ? 'w-8 h-8 sm:w-9 sm:h-9' : 'w-11 h-11';

  const inner = (
    <div
      className={`relative flex items-center justify-center border-2 transition-all duration-150 select-none ${boxSizeClass} ${
        rolling ? 'animate-dice-tumble' : ''
      } ${
        used
          ? 'bg-[#EFE6D7] border-[#D7C7B2] opacity-40 scale-90 shadow-none'
          : active
            ? 'bg-[#FFFDF8] border-[#49BBA4] ring-2 ring-[#49BBA4]/50'
            : 'bg-[#FFFDF8] border-[#D8C5AD]'
      }`}
    >
      <svg viewBox="0 0 100 100" className={svgSizeClass}>
        {pips.map(([cx, cy], idx) => (
          <circle
            key={idx}
            cx={cx}
            cy={cy}
            r={safeVal === 1 ? 12 : 9.5}
            fill={safeVal === 1 || safeVal === 4 ? '#EF5751' : '#11172C'}
          />
        ))}
      </svg>
    </div>
  );

  if (!onClick) return inner;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={used}
      aria-label={label ?? `Xúc xắc ${safeVal}`}
      className={`focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#49BBA4] rounded-2xl ${
        used ? 'cursor-default' : 'cursor-pointer hover:-translate-y-0.5 active:translate-y-0.5'
      }`}
    >
      {inner}
    </button>
  );
};
