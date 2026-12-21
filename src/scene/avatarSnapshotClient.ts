import type { SeatIndex } from '../game/boardGeometry.ts';
import { DEFAULT_SEAT_CHARACTERS, type CharacterId } from '../game/characters.ts';

const urlCache = new Map<string, string>();
let resetCount = 0;
let snapshotModPromise: Promise<typeof import('./characterAvatarSnapshots.ts')> | null = null;
let unsubscribeRigReset: (() => void) | null = null;

function makeKey(seat: SeatIndex, character: CharacterId): string {
  return `${seat}:${character}`;
}

function loadSnapshotModule() {
  if (!snapshotModPromise) {
    snapshotModPromise = import('./characterAvatarSnapshots.ts')
      .then((mod) => {
        if (!unsubscribeRigReset) {
          unsubscribeRigReset = mod.onAvatarRigReset(() => {
            resetCount += 1;
            urlCache.clear();
          });
        }
        return mod;
      })
      .catch((error: unknown) => {
        snapshotModPromise = null;
        throw error;
      });
  }
  return snapshotModPromise;
}

export function clearAvatarCache(): void {
  resetCount += 1;
  urlCache.clear();
}

export function getCachedAvatar3D(
  seat: SeatIndex,
  character: CharacterId = DEFAULT_SEAT_CHARACTERS[seat]
): string | null {
  return urlCache.get(makeKey(seat, character)) ?? null;
}

export async function loadCharacterAvatar3D(
  seat: SeatIndex,
  character: CharacterId = DEFAULT_SEAT_CHARACTERS[seat]
): Promise<string | null> {
  const key = makeKey(seat, character);
  const existing = urlCache.get(key);
  if (existing) return existing;

  const startReset = resetCount;
  try {
    const mod = await loadSnapshotModule();
    const url = await mod.ensureCharacterAvatar3D(seat, character);
    if (url && startReset === resetCount) {
      urlCache.set(key, url);
      return url;
    }
    return startReset === resetCount ? url : null;
  } catch {
    return null;
  }
}

export async function loadSeatCharacterGallery3D(
  seat: SeatIndex
): Promise<Record<CharacterId, string> | null> {
  const startReset = resetCount;
  try {
    const mod = await loadSnapshotModule();
    const gallery = await mod.ensureSeatCharacterGallery3D(seat);
    if (startReset !== resetCount) return null;
    if (gallery) {
      for (const [charId, url] of Object.entries(gallery)) {
        if (url) {
          urlCache.set(makeKey(seat, charId as CharacterId), url);
        }
      }
    }
    return gallery;
  } catch {
    return null;
  }
}
