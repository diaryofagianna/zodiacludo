/**
 * Bộ nhận diện "chạm" trên canvas 3D: phân biệt một cú chạm/click với thao tác kéo xoay bàn
 * hoặc pinch hai ngón. Trả `true` khi pointer đi lên là một cú chạm hợp lệ.
 */

export interface TapPoint {
  x: number;
  y: number;
}

export interface TapGestureTracker {
  onPointerDown(pointerId: number, point: TapPoint): void;
  onPointerUp(pointerId: number, point: TapPoint, pointerType?: string): boolean;
  onPointerCancel(pointerId: number): void;
  isActive(): boolean;
}

interface PointerRecord {
  startX: number;
  startY: number;
  startedAt: number;
}

const MOUSE_MAX_DISTANCE = 8;
const TOUCH_MAX_DISTANCE = 14;
const MAX_TAP_DURATION_MS = 650;

export function createTapGestureTracker(): TapGestureTracker {
  const pointers = new Map<number, PointerRecord>();
  let multiTouch = false;

  return {
    onPointerDown(pointerId, point) {
      if (pointers.size > 0) {
        multiTouch = true;
      }
      pointers.set(pointerId, {
        startX: point.x,
        startY: point.y,
        startedAt: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      });
    },

    onPointerUp(pointerId, point, pointerType = 'mouse') {
      const record = pointers.get(pointerId);
      pointers.delete(pointerId);
      if (!record) return false;

      const wasMulti = multiTouch;
      if (pointers.size === 0) multiTouch = false;
      if (wasMulti) return false;

      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - record.startedAt > MAX_TAP_DURATION_MS) return false;

      const dx = point.x - record.startX;
      const dy = point.y - record.startY;
      const limit = pointerType === 'touch' ? TOUCH_MAX_DISTANCE : MOUSE_MAX_DISTANCE;
      return dx * dx + dy * dy <= limit * limit;
    },

    onPointerCancel(pointerId) {
      pointers.delete(pointerId);
      if (pointers.size === 0) multiTouch = false;
    },

    isActive() {
      return pointers.size > 0;
    },
  };
}
