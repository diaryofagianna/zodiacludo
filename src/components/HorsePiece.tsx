import React from 'react';
import { SEAT_THEMES, type SeatIndex } from '../game/boardGeometry.ts';
import { CHARACTER_EMOJI, type CharacterId } from '../game/characters.ts';
import { I18N, type Lang } from '../i18n.ts';

interface HorsePieceProps {
  seat: SeatIndex;
  horseId: number;
  character: CharacterId;
  size?: number;
  lang?: Lang;
}

/**
 * Biểu tượng 2D của một quân cờ: huy hiệu tròn theo màu ghế + emoji con giáp.
 * Dùng cho HUD, bảng chọn linh vật và ảnh dự phòng khi chưa có ảnh render 3D.
 */
export const HorsePiece: React.FC<HorsePieceProps> = ({
  seat,
  horseId,
  character,
  size = 28,
  lang = 'vn',
}) => {
  const theme = SEAT_THEMES[seat];
  const t = I18N[lang];
  const emoji = CHARACTER_EMOJI[character] ?? '🐴';
  return (
    <span
      role="img"
      aria-label={`${t.characterNames[character]} ${horseId + 1}`}
      className="inline-flex items-center justify-center rounded-full border-2 select-none shrink-0"
      style={{
        width: size,
        height: size,
        backgroundColor: theme.light,
        borderColor: theme.primary,
        fontSize: Math.round(size * 0.58),
        lineHeight: 1,
        boxShadow: `inset 0 -2px 0 ${theme.border}`,
      }}
    >
      <span aria-hidden="true" style={{ transform: 'translateY(-0.5px)' }}>
        {emoji}
      </span>
    </span>
  );
};

export default HorsePiece;
