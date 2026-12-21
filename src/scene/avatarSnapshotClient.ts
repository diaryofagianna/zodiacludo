import type { SeatIndex } from '../game/boardGeometry.ts';
import type { CharacterId } from '../game/characters.ts';

const urlCache = new Map<string, string>();
let snapshotModPromise: Promise<typeof import('./horseAvatarSnapshots.ts')> | null = null;

function makeKey(seat: SeatIndex, character: CharacterId): string {
  return `${seat}:${character}`;
}

function loadSnapshotModule() {
  if (!snapshotModPromise) {
    snapshotModPromise = import('./horseAvatarSnapshots.ts');
  }
  return snapshotModPromise;
}

export function getCachedAvatar3D(
  seat: SeatIndex,
  character: CharacterId = 'classic'
): string | null {
  return urlCache.get(makeKey(seat, character)) ?? null;
}

export async function loadCharacterAvatar3D(
  seat: SeatIndex,
  character: CharacterId = 'classic'
): Promise<string | null> {
  const key = makeKey(seat, character);
  const existing = urlCache.get(key);
  if (existing) return existing;

  const mod = await loadSnapshotModule();
  const url = await mod.ensureCharacterAvatar3D(seat, character);
  if (url) {
    urlCache.set(key, url);
  }
  return url;
}

export async function loadSeatCharacterGallery3D(
  seat: SeatIndex
): Promise<Record<CharacterId, string> | null> {
  const mod = await loadSnapshotModule();
  const gallery = await mod.ensureSeatCharacterGallery3D(seat);
  if (gallery) {
    for (const [charId, url] of Object.entries(gallery)) {
      if (url) {
        urlCache.set(makeKey(seat, charId as CharacterId), url);
      }
    }
  }
  return gallery;
}
