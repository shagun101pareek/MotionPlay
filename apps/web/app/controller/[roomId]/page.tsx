import type { Metadata } from 'next';
import { ControllerApp } from '@/components/controller/ControllerApp';

export const metadata: Metadata = {
  title: 'Controller',
};

export default async function ControllerPage({
  params,
  searchParams,
}: {
  params: Promise<{ roomId: string }>;
  searchParams: Promise<{ p?: string }>;
}) {
  const { roomId } = await params;
  const query = await searchParams;
  // `?p=2` is Player 2's QR code; anything else is Player 1.
  const slot = query.p === '2' ? 2 : 1;
  return <ControllerApp roomId={roomId} slot={slot} />;
}
