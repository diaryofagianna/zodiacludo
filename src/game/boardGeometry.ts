export type SeatIndex = 0 | 1 | 2 | 3;

export interface GridCoord {
  row: number; // 0..14
  col: number; // 0..14
}

export interface SeatTheme {
  seat: SeatIndex;
  name: string;
  title: string;
  primary: string;
  dark: string;
  light: string;
  border: string;
  ring: string;
  startTrackIndex: number;
  gateTrackIndex: number;
  yardOrigin: GridCoord;
  stablePads: GridCoord[];
  finishCells: GridCoord[]; // index 0 = slot 1 ... index 5 = slot 6
}

export const BOARD_PALETTE = {
  terracotta: '#AA6048',
  terracottaDark: '#7C3E2B',
  terracottaRim: '#622D1E',
  warmCream: '#F4E5C8',
  ivoryWhite: '#FFF8EC',
  navyInk: '#11172C',
  cosmicMidnight: '#080E24',
  goldAccent: '#F3C75F',
} as const;

/**
 * 52-square clockwise perimeter track on a 15x15 Vietnamese Co Ca Ngua board.
 * Index 0 starts at (6, 0) for Seat 0 (Cam Quyt / Tangerine, Top-Left).
 */
export const OUTER_TRACK_COORDS: GridCoord[] = [
  // Seat 0 side (Top-Left -> Top arm left col)
  { row: 6, col: 0 },
  { row: 6, col: 1 },
  { row: 6, col: 2 },
  { row: 6, col: 3 },
  { row: 6, col: 4 },
  { row: 6, col: 5 },
  { row: 5, col: 6 },
  { row: 4, col: 6 },
  { row: 3, col: 6 },
  { row: 2, col: 6 },
  { row: 1, col: 6 },
  { row: 0, col: 6 },
  // Seat 1 Gate (Top center)
  { row: 0, col: 7 },
  // Seat 1 side (Top-Right -> Right arm top row)
  { row: 0, col: 8 },
  { row: 1, col: 8 },
  { row: 2, col: 8 },
  { row: 3, col: 8 },
  { row: 4, col: 8 },
  { row: 5, col: 8 },
  { row: 6, col: 9 },
  { row: 6, col: 10 },
  { row: 6, col: 11 },
  { row: 6, col: 12 },
  { row: 6, col: 13 },
  { row: 6, col: 14 },
  // Seat 2 Gate (Right center)
  { row: 7, col: 14 },
  // Seat 2 side (Bottom-Right -> Bottom arm right col)
  { row: 8, col: 14 },
  { row: 8, col: 13 },
  { row: 8, col: 12 },
  { row: 8, col: 11 },
  { row: 8, col: 10 },
  { row: 8, col: 9 },
  { row: 9, col: 8 },
  { row: 10, col: 8 },
  { row: 11, col: 8 },
  { row: 12, col: 8 },
  { row: 13, col: 8 },
  { row: 14, col: 8 },
  // Seat 3 Gate (Bottom center)
  { row: 14, col: 7 },
  // Seat 3 side (Bottom-Left -> Left arm bottom row)
  { row: 14, col: 6 },
  { row: 13, col: 6 },
  { row: 12, col: 6 },
  { row: 11, col: 6 },
  { row: 10, col: 6 },
  { row: 9, col: 6 },
  { row: 8, col: 5 },
  { row: 8, col: 4 },
  { row: 8, col: 3 },
  { row: 8, col: 2 },
  { row: 8, col: 1 },
  { row: 8, col: 0 },
  // Seat 0 Gate (Left center)
  { row: 7, col: 0 },
];

export const SEAT_THEMES: Record<SeatIndex, SeatTheme> = {
  0: {
    seat: 0,
    name: 'Đỏ',
    title: 'Chiến Mã Đỏ',
    primary: '#E5484D',
    dark: '#A61D24',
    light: '#FDECEC',
    border: '#F5A5A8',
    ring: 'rgba(229, 72, 77, 0.35)',
    startTrackIndex: 0,
    gateTrackIndex: 51,
    yardOrigin: { row: 0, col: 0 },
    stablePads: [
      { row: 1.15, col: 1.15 },
      { row: 1.15, col: 3.85 },
      { row: 3.85, col: 1.15 },
      { row: 3.85, col: 3.85 },
    ],
    finishCells: [
      { row: 7, col: 1 },
      { row: 7, col: 2 },
      { row: 7, col: 3 },
      { row: 7, col: 4 },
      { row: 7, col: 5 },
      { row: 7, col: 6 },
    ],
  },
  1: {
    seat: 1,
    name: 'Xanh Lá',
    title: 'Chiến Mã Xanh Lá',
    primary: '#2F9E44',
    dark: '#1C6B2D',
    light: '#EBFBEE',
    border: '#8CE99A',
    ring: 'rgba(47, 158, 68, 0.34)',
    startTrackIndex: 13,
    gateTrackIndex: 12,
    yardOrigin: { row: 0, col: 9 },
    stablePads: [
      { row: 1.15, col: 10.15 },
      { row: 1.15, col: 12.85 },
      { row: 3.85, col: 10.15 },
      { row: 3.85, col: 12.85 },
    ],
    finishCells: [
      { row: 1, col: 7 },
      { row: 2, col: 7 },
      { row: 3, col: 7 },
      { row: 4, col: 7 },
      { row: 5, col: 7 },
      { row: 6, col: 7 },
    ],
  },
  2: {
    seat: 2,
    name: 'Vàng',
    title: 'Chiến Mã Vàng',
    primary: '#E6A700',
    dark: '#9E6E00',
    light: '#FFF9DB',
    border: '#FFE066',
    ring: 'rgba(230, 167, 0, 0.36)',
    startTrackIndex: 26,
    gateTrackIndex: 25,
    yardOrigin: { row: 9, col: 9 },
    stablePads: [
      { row: 10.15, col: 10.15 },
      { row: 10.15, col: 12.85 },
      { row: 12.85, col: 10.15 },
      { row: 12.85, col: 12.85 },
    ],
    finishCells: [
      { row: 7, col: 13 },
      { row: 7, col: 12 },
      { row: 7, col: 11 },
      { row: 7, col: 10 },
      { row: 7, col: 9 },
      { row: 7, col: 8 },
    ],
  },
  3: {
    seat: 3,
    name: 'Xanh Dương',
    title: 'Chiến Mã Xanh Dương',
    primary: '#228BE6',
    dark: '#145EA8',
    light: '#E7F5FF',
    border: '#74C0FC',
    ring: 'rgba(34, 139, 230, 0.36)',
    startTrackIndex: 39,
    gateTrackIndex: 38,
    yardOrigin: { row: 9, col: 0 },
    stablePads: [
      { row: 10.15, col: 1.15 },
      { row: 10.15, col: 3.85 },
      { row: 12.85, col: 1.15 },
      { row: 12.85, col: 3.85 },
    ],
    finishCells: [
      { row: 13, col: 7 },
      { row: 12, col: 7 },
      { row: 11, col: 7 },
      { row: 10, col: 7 },
      { row: 9, col: 7 },
      { row: 8, col: 7 },
    ],
  },
};

export const CLOCKWISE_SEATS: SeatIndex[] = [3, 0, 1, 2];

export const CELL_3D_SIZE = 1.0;
export const BOARD_3D_SURFACE_Y = 0.28;

export function gridToWorld3D(row: number, col: number): { x: number; z: number } {
  return {
    x: (col - 7) * CELL_3D_SIZE,
    z: (row - 7) * CELL_3D_SIZE,
  };
}

export function getGlobalTrackIndex(seat: SeatIndex, progress: number): number {
  const start = SEAT_THEMES[seat].startTrackIndex;
  return (start + progress) % 52;
}

export function getTrackCoord(globalIndex: number): GridCoord {
  const normalized = ((globalIndex % 52) + 52) % 52;
  return OUTER_TRACK_COORDS[normalized];
}

export function getHorseBoardCoord(
  seat: SeatIndex,
  horseIndex: number,
  zone: 'STABLE' | 'TRACK' | 'FINISH',
  progress: number
): GridCoord {
  const theme = SEAT_THEMES[seat];
  if (zone === 'STABLE') {
    return theme.stablePads[horseIndex] ?? theme.stablePads[0];
  }
  if (zone === 'TRACK') {
    return getTrackCoord(getGlobalTrackIndex(seat, progress));
  }
  const slotIdx = Math.max(0, Math.min(5, progress - 1));
  return theme.finishCells[slotIdx];
}
