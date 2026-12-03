'use client';

import type { Difficulty, GameId, PlayMode } from '@motionplay/shared';
import { getAdapter } from '@/games/engine/registry';
import { ThreeStage } from './ThreeStage';

/** Every game renders in 3D through its own runtime; the key remounts cleanly on any change. */
export default function GameCanvas({ gameId, difficulty, mode }: { gameId: GameId; difficulty: Difficulty; mode: PlayMode }) {
  const adapter = getAdapter(gameId);
  return <ThreeStage key={`${adapter.key}:${mode}:${difficulty}`} gameId={gameId} difficulty={difficulty} mode={mode} />;
}
