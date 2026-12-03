import type { CatalogId } from '@motionplay/shared';
import { GameArtwork } from './GameArtwork';

/** Games with a real in-engine render in /public/shots (captured from the 3D scenes themselves). */
const RENDERED = new Set<CatalogId>(['badminton', 'table-tennis', 'tennis', 'cricket']);

export function hasRender(id: CatalogId): boolean {
  return RENDERED.has(id);
}

/**
 * Real screenshot of the game's 3D scene when we have one, otherwise the illustrated artwork.
 * `thumb` loads the small version for chips and tabs.
 */
export function GameShot({
  gameId,
  className,
  thumb = false,
  priority = false,
  alt,
}: {
  gameId: CatalogId;
  className?: string;
  thumb?: boolean;
  priority?: boolean;
  alt?: string;
}) {
  if (!RENDERED.has(gameId)) return <GameArtwork gameId={gameId} className={className} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static in-engine renders; no optimisation pipeline needed
    <img
      src={`/shots/${gameId}${thumb ? '-thumb' : ''}.jpg`}
      alt={alt ?? ''}
      aria-hidden={alt ? undefined : true}
      className={className}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
    />
  );
}
