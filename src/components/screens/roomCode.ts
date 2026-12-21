/**
 * Màn hình tiền trận mà HomeScreen có thể điều hướng tới.
 * `MODE` là bước chọn chế độ (đấu với máy / chuyền tay), `ONLINE_ENTRY` là cửa vào phòng online.
 */
export type PreGameScreen = 'MODE' | 'ONLINE_ENTRY';

/**
 * Bản scaffold này không kèm Cloudflare Worker + Durable Object nên phòng online luôn tắt.
 * Khi ghép phần server (v1.1), đổi cờ này thành true và truyền trạng thái WS thật vào App.
 */
export const ONLINE_ENABLED = false;
