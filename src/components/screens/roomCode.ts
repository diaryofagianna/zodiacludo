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

/**
 * Tách mã phòng 6 ký tự từ chuỗi người dùng dán vào: link mời (`?room=CODE`),
 * URL đầy đủ, cụm từ ("phòng K7M2QX", "room: K7M2QX"…) hoặc chuỗi alphanum thuần.
 */
export function extractRoomCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const queryMatch = trimmed.match(/[?&]room=([A-Za-z0-9]{4,10})/i);
  if (queryMatch?.[1]) {
    return queryMatch[1].toUpperCase().slice(0, 6);
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const fromParam = parsed.searchParams.get('room');
      if (fromParam) {
        return fromParam.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
      }
    } catch {
      // Fall through to phrase/alphanumeric extraction
    }
  }
  const phraseMatch = trimmed.match(/(?:ph[oò]ng|room|m[aã]|code|комната)[\s:#-]*([A-Z0-9]{4,8})/i);
  if (phraseMatch?.[1]) {
    return phraseMatch[1].toUpperCase().slice(0, 6);
  }
  return trimmed.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
}
