import { notFound } from 'next/navigation';
import { isGameId } from '@motionplay/shared';
import { GameSetup } from '@/components/console/GameSetup';

export default async function PlayPage({
  params,
  searchParams,
}: {
  params: Promise<{ gameId: string }>;
  searchParams: Promise<{ mode?: string }>;
}) {
  const { gameId } = await params;
  const { mode } = await searchParams;
  if (!isGameId(gameId)) notFound();
  return <GameSetup gameId={gameId} initialMode={mode === 'versus' ? 'versus' : 'single'} />;
}
