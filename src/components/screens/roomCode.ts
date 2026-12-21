/**
 * Màn hình tiền trận mà HomeScreen / ModeScreen có thể điều hướng tới.
 * - `HOME`: màn hình chính
 * - `MODE`: chọn cách chơi (đấu với AI, chơi nhanh, chuyền tay, online)
 * - `LOCAL_SETUP`: thiết lập ván chuyền tay 2–4 người
 * - `ONLINE_ENTRY`: cửa vào phòng online
 * - `LOBBY`: phòng chờ trực tuyến (chỉ có khi online bật)
 */
export type PreGameScreen = 'HOME' | 'MODE' | 'LOCAL_SETUP' | 'ONLINE_ENTRY' | 'LOBBY';

/**
 * Bản scaffold này không kèm Cloudflare Worker + Durable Object nên phòng online luôn tắt.
 * Khi ghép phần server (v1.1), đổi cờ này thành true và truyền trạng thái WS thật vào App.
 */
export const ONLINE_ENABLED = false;

export const ROOM_CODE_REGEX = /^[A-Z0-9]{6}$/;

/** Kiểm tra nghiêm ngặt mã phòng đúng 6 ký tự chữ/số in hoa (ADR-0024). */
export function isValidRoomCode(value: string): boolean {
  return typeof value === 'string' && ROOM_CODE_REGEX.test(value.trim().toUpperCase());
}

/**
 * Tách mã phòng 6 ký tự từ chuỗi người dùng dán vào: link mời (`?room=CODE`),
 * URL đầy đủ, cụm từ ("phòng K7M2QX", "room: K7M2QX"…) hoặc một từ chữ/số thuần.
 * Chuỗi nhiều từ không có từ khoá mời sẽ bị từ chối thay vì bị cắt thành mã giả.
 * Lưu ý: luồng gọi mạng/vào phòng luôn phải kiểm lại bằng `isValidRoomCode()`.
 */
export function extractRoomCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const queryMatch = trimmed.match(/[?&]room=([A-Za-z0-9]{6})(?![A-Za-z0-9])/i);
  if (queryMatch?.[1]) {
    return queryMatch[1].toUpperCase();
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const fromParam = parsed.searchParams.get('room');
      if (fromParam) {
        const cleaned = fromParam.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
        return isValidRoomCode(cleaned) ? cleaned : '';
      }
    } catch {
      // Fall through to phrase/token extraction
    }
    return '';
  }
  const phraseMatch = trimmed.match(
    /(?:ph[oò]ng|room|m[aã]|code|комната)[\s:#-]*([A-Za-z0-9]{6})(?![A-Za-z0-9])/i
  );
  if (phraseMatch?.[1]) {
    return phraseMatch[1].toUpperCase();
  }
  // Reject arbitrary multi-word prose so random text cannot become a fake room code.
  if (/\s/.test(trimmed)) {
    return '';
  }
  return trimmed.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
}
