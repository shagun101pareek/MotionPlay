import type { GameId } from '@motionplay/shared';
import { GAME_IDS, isGameId } from '@motionplay/shared';

export type GameEngine = 'three';

export interface GameAdapter {
  id: GameId;
  key: string;
  engine: GameEngine;
}

/**
 * Central game registry — metadata only.
 * Every game renders in Three.js through its own lazily loaded runtime (games/runtime),
 * so selecting one game can never mount another's renderer, and Node tests never pull
 * WebGL into the process.
 */
const adapters: Record<GameId, GameAdapter> = {
  badminton: { id: 'badminton', key: 'badminton', engine: 'three' },
  'table-tennis': { id: 'table-tennis', key: 'table-tennis', engine: 'three' },
  tennis: { id: 'tennis', key: 'tennis', engine: 'three' },
  cricket: { id: 'cricket', key: 'cricket', engine: 'three' },
};

export function getAdapter(id: GameId): GameAdapter {
  const adapter = adapters[id];
  if (!adapter) throw new Error(`No game adapter registered for "${id}"`);
  return adapter;
}

export function resolveGameId(value: unknown): GameId | null {
  return isGameId(value) ? value : null;
}

/** True only when `runtimeKey` is the runtime registered for `id`. */
export function adapterOwnsRenderer(id: GameId, runtimeKey: string): boolean {
  const adapter = getAdapter(id);
  return adapter.id === id && adapter.key === runtimeKey;
}

export function registeredGameIds(): readonly GameId[] {
  return GAME_IDS;
}

export function assertIndependentRegistry(): void {
  const keys = new Set<string>();
  for (const id of GAME_IDS) {
    const adapter = getAdapter(id);
    if (adapter.id !== id) throw new Error(`Registry id mismatch for ${id}`);
    if (adapter.key !== id) throw new Error(`Registry key mismatch for ${id}`);
    if (keys.has(adapter.key)) throw new Error(`Duplicate runtime key ${adapter.key}`);
    keys.add(adapter.key);
  }
}
