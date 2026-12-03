import type { Metadata } from 'next';
import { isGameId, isPlayMode } from '@motionplay/shared';
import { GameShell } from '@/components/game/GameShell';

export const metadata: Metadata = {
  title: 'Match',
};

export default async function GamePage({
  params,
  searchParams,
}: {
  params: Promise<{ roomId: string }>;
  searchParams: Promise<{ game?: string; mode?: string }>;
}) {
  const { roomId } = await params;
  const query = await searchParams;
  const preferredGameId = isGameId(query.game) ? query.game : null;
  const preferredMode = isPlayMode(query.mode) ? query.mode : null;
  return <GameShell roomId={roomId} preferredGameId={preferredGameId} preferredMode={preferredMode} />;
}
