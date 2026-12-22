import { PROTOCOL_VERSION, type ClientToServerMessage } from './protocol.ts';
import type { MoveOption } from './rules.ts';

/**
 * Build the `move` command from a legal `MoveOption`.
 *
 * `MoveOption.horseId` is only the seat-local horse index (0..3); the wire
 * `pieceId` is `seat * 4 + horseId`, which is what `MoveOption.pieceId` carries
 * and what the server compares against (`dieSelectionToMove`). Sending `horseId`
 * made every seat except seat 0 fail with `illegal_move`.
 */
export function buildOnlineMoveMessage(params: {
  move: MoveOption;
  rollId: string | null;
  controllerEpoch: number;
  cmdId: string;
}): Extract<ClientToServerMessage, { type: 'move' }> {
  const { move, rollId, controllerEpoch, cmdId } = params;
  const die = (move.dieIndices.length === 2 ? 'sum' : (move.dieIndices[0] ?? 0) + 1) as
    | 1
    | 2
    | 'sum';
  return {
    v: PROTOCOL_VERSION,
    type: 'move',
    cmdId,
    rollId: rollId ?? '',
    controllerEpoch,
    pieceId: move.pieceId,
    die,
  };
}
