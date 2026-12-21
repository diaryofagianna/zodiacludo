/**
 * Màn hình tiền trận mà HomeScreen / ModeScreen có thể điều hướng tới.
 * - `MODE`: chọn cách chơi (đấu với AI, chơi nhanh, chuyền tay, online)
 * - `LOCAL_SETUP`: thiết lập ván chuyền tay 2–4 người
 * - `ONLINE_ENTRY`: cửa vào phòng online
 */
export type PreGameScreen = 'MODE' | 'LOCAL_SETUP' | 'ONLINE_ENTRY';

/**
 * Bản scaffold này không kèm Cloudflare Worker + Durable Object nên phòng online luôn tắt.
 * Khi ghép phần server (v1.1), đổi cờ này thành true và truyền trạng thái WS thật vào App.
 */
export const ONLINE_ENABLED = false;
