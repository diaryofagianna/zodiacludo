/**
 * Helper thuần quản lý thời gian chờ, backoff và phân loại lỗi thử lại khi vào/tạo phòng online.
 * Khớp ADR-0029 & docs/30-multiplayer-protocol.md: dừng hẹn giờ tự thử lại sau 60 giây.
 * Sẵn sàng nối vào backend online ở bản v1.1 (hiện ONLINE_ENABLED = false).
 */
export const COLD_START_BUDGET_MS = 60_000;
export const WS_CONNECT_TIMEOUT_MS = 20_000;
export const WS_ENTRY_REPLY_TIMEOUT_MS = 25_000;
export const HTTP_ENTRY_ATTEMPT_TIMEOUT_MS = 25_000;
export const WAKING_NOTICE_DELAY_MS = 3_500;

/** Sau 3,5 s chờ kết nối, hiện thông báo "đang đánh thức máy chủ" (DIA-189). */
export function shouldShowWakingNotice(
  elapsedMs: number,
  delayMs = WAKING_NOTICE_DELAY_MS,
): boolean {
  return Number.isFinite(elapsedMs) && Number.isFinite(delayMs) && elapsedMs >= delayMs;
}

export const RETRY_BACKOFF_SCHEDULE_MS = [1_500, 3_000, 5_000, 8_000] as const;

const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
let fallbackSeq = 0;

/**
 * Tạo request ID chống tạo phòng trùng (idempotency key).
 * Ưu tiên `crypto.randomUUID()`, tiếp theo `crypto.getRandomValues()`, chỉ fallback bộ đếm nếu thiếu Web Crypto.
 */
export function createRoomRequestId(): string {
  const cryptoObj = globalThis.crypto;
  if (typeof cryptoObj?.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  if (typeof cryptoObj?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    return `req_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
  }
  fallbackSeq += 1;
  return `req_${Date.now().toString(36)}_${fallbackSeq.toString(36)}`;
}

/** Giữ bí danh tương thích với tên hàm cũ. */
export const createCreateRoomRequestId = createRoomRequestId;

export interface RetryBackoffOptions {
  /** Tỉ lệ jitter trong [0, 0.5] để tránh nhiều client reconnect đồng loạt. */
  jitterRatio?: number;
  /** Nguồn ngẫu nhiên [0, 1) tùy chọn để kiểm thử tất định khi bật jitter. */
  rng?: () => number;
}

/** Trả độ trễ backoff (ms) theo chỉ số lần thử (0-based), an toàn với NaN, số âm, float và Infinity. */
export function getRetryBackoffMs(
  attemptIndex: number,
  options?: RetryBackoffOptions
): number {
  const lastIndex = RETRY_BACKOFF_SCHEDULE_MS.length - 1;
  const base =
    Number.isNaN(attemptIndex) || attemptIndex <= 0
      ? RETRY_BACKOFF_SCHEDULE_MS[0]
      : attemptIndex === Infinity
        ? RETRY_BACKOFF_SCHEDULE_MS[lastIndex]
        : RETRY_BACKOFF_SCHEDULE_MS[Math.min(Math.floor(attemptIndex), lastIndex)];

  const jitterRatio = options?.jitterRatio ?? 0;
  if (!Number.isFinite(jitterRatio) || jitterRatio <= 0 || !options?.rng) {
    return base;
  }
  const clampedRatio = Math.min(jitterRatio, 0.5);
  const sample = Math.max(0, Math.min(1, options.rng()));
  const factor = 1 + (sample * 2 - 1) * clampedRatio;
  return Math.max(0, Math.round(base * factor));
}

/** Cắt timeout mỗi lần thử theo ngân sách còn lại (số nguyên ms, trả 0 nếu hết ngân sách hoặc NaN). */
export function getAttemptTimeoutMs(
  remainingBudgetMs: number,
  maxAttemptMs = HTTP_ENTRY_ATTEMPT_TIMEOUT_MS
): number {
  if (Number.isNaN(remainingBudgetMs) || remainingBudgetMs <= 0) return 0;
  if (Number.isNaN(maxAttemptMs) || maxAttemptMs <= 0) return 0;
  const capped = Math.min(maxAttemptMs, remainingBudgetMs);
  return Number.isFinite(capped) ? Math.floor(capped) : 0;
}

export function getHttpAttemptTimeoutMs(remainingBudgetMs: number): number {
  return getAttemptTimeoutMs(remainingBudgetMs, HTTP_ENTRY_ATTEMPT_TIMEOUT_MS);
}

export function isRetryableRoomEntryFailure(params: {
  status?: number;
  hasStructuredRoomError?: boolean;
  isNetworkOrTimeoutError: boolean;
}): boolean {
  if (params.isNetworkOrTimeoutError) {
    return true;
  }
  const { status } = params;
  if (typeof status !== 'number' || !Number.isInteger(status)) {
    return false;
  }
  if (RETRYABLE_HTTP_STATUSES.has(status)) {
    return true;
  }
  if (status === 404 && !params.hasStructuredRoomError) {
    return true;
  }
  return false;
}
