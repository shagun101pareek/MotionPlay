import type { GameId } from '@motionplay/shared';
import type { RuntimeFactory } from '../engine/runtime';

/**
 * Each game's runtime is its own chunk, loaded only when that game is selected —
 * picking badminton can never mount the cricket renderer and vice versa.
 */
export async function loadRuntime(gameId: GameId): Promise<RuntimeFactory> {
  switch (gameId) {
    case 'badminton':
      return (await import('./badminton')).createBadminton;
    case 'tennis':
      return (await import('./tennis')).createTennis;
    case 'table-tennis':
      return (await import('./tableTennis')).createTableTennis;
    case 'cricket':
      return (await import('./cricket')).createCricket;
    default:
      throw new Error(`No runtime registered for "${String(gameId)}"`);
  }
}
